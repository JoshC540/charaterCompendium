/* Standing (Party → Standing): where the party stands with the world.
   - Factions: the party's standing with each Atlas faction, from −5 to +5, with a nudge up or down for one character.
     Every change is logged with its reason and the in-world day. Players see factions revealed in the Atlas that the
     DM hasn't hidden. A faction's shops charge 5% less a step above 0 and 5% more a step below, and won't trade at −4
     or below; a faction's contract can need a minimum standing before it shows on the board (both checked in the
     database: shop_buy, contract_shown).
   - The Adventurers' Guild: each character's tier (5 Novice up to 1 Legend, from the Charter), the party leader, and
     the contracts each character is credited with, by colour, against what the next tier asks.
   - Renown: from level (1 + level ÷ 10), with its title. The rules' Renown doesn't change here.
   Only the DM changes standing (standing_set), sets guild tiers (guild_set) and names the steps (site_settings
   'standing'). */
window.HandbookStanding = function (H) {
  'use strict';
  const { el, go, render, Notes, Calendar, Atlas, DB } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missing = e => /faction_standing|guild_members|standing_log|does not exist|schema cache|could not find the function/i.test(String((e && e.message) || e || ''));
  const SETUP = 'Run the latest supabase/setup.sql to switch on standing and guild tiers.';

  /* ---------- the scale ---------- */
  const NAMES = ['Nemesis', 'Hostile', 'Unfriendly', 'Distrusted', 'Wary', 'Neutral', 'Friendly', 'Trusted', 'Honoured', 'Revered', 'Exalted'];
  const STEP = 5, REFUSE = -4;   // % a step at a faction's shops; at this standing or below they won't trade
  let named = null, namedAt = 0;
  async function loadNames() {
    if (!sb() || (namedAt && Date.now() - namedAt < 300000)) return;
    namedAt = Date.now();
    const r = await sb().from('site_settings').select('value').eq('key', 'standing').maybeSingle();
    if (!r.error && r.data && r.data.value && Array.isArray(r.data.value.names) && r.data.value.names.length === 11) { named = r.data.value.names.map(x => String(x || '').slice(0, 30) || '?'); render(); }
  }
  const names = () => { loadNames(); return named || NAMES; };
  const clamp = n => Math.max(-5, Math.min(5, Math.round(Number(n) || 0)));
  const nameOf = n => names()[clamp(n) + 5];
  const signed = n => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
  const label = n => `${nameOf(n)} (${signed(clamp(n))})`;
  const shopLine = n => { n = clamp(n); return n <= REFUSE ? 'Its shops won’t trade' : n ? `Its shops: ${Math.abs(n * STEP)}% ${n > 0 ? 'cheaper' : 'dearer'}` : 'Its shops: the usual prices'; };

  /* ---------- the Adventurers' Guild (the Charter & Tier Handbook) ---------- */
  const TIERS = {
    5: { title: 'Basic Member (Novice)', colour: 'Green', token: 'Paper slip-tag', next: { need: [['5', 10]], led: null, extra: 'Or 6 Green and 1 sponsored Blue. Then the Greenhand Trial and 15 gp dues.' } },
    4: { title: 'Junior Member (Apprentice)', colour: 'Blue', token: 'Tin tag', next: { need: [['4', 20]], led: ['4', 5], extra: 'Two kinds of job or more, a written endorsement from a Tier 3, then the Blue Board and 60 gp dues.' } },
    3: { title: 'Full Member (Journeyman)', colour: 'Red', token: 'Bronze seal-ring', next: { need: [['3', 15], ['2', 1]], led: ['3', 8], extra: 'The Black job is a sponsored one. A nomination, then the Red Hearing and 200 gp dues.' } },
    2: { title: 'Senior Member (Veteran)', colour: 'Black', token: 'Silver seal-ring', next: { need: [], led: null, extra: 'Tier 1 can’t be counted towards: the Grand Council raises a Senior Member after a deed that saved a city, a realm or the Guild.' } },
    1: { title: 'Elite Member (Legend)', colour: 'Gold', token: 'Gold seal-ring', next: null },
  };
  const COLOUR = { 1: 'Gold', 2: 'Black', 3: 'Red', 4: 'Blue', 5: 'Green' };
  // a contract's guild tier: 1 to 5 are the Charter's colours; anything else is just a number
  const tierText = t => t == null ? '' : COLOUR[t] ? `${COLOUR[t]} (Tier ${t})` : `Tier ${t}`;
  const tierClass = t => COLOUR[t] ? 'gt-' + COLOUR[t].toLowerCase() : '';
  // can a party led by a member of tier L take a job of tier T? 'yes', 'sponsor' (one tier above, with a sponsor) or 'no'
  const canTake = (L, T) => !L || !COLOUR[T] ? 'yes' : L <= T ? 'yes' : L === T + 1 ? 'sponsor' : 'no';

  /* ---------- Renown (from level; the rules' own table gives the titles) ---------- */
  const TITLES = [[1, 'Starting adventurer'], [2, 'Local hero'], [3, 'District hero'], [4, 'National hero'], [6, 'International hero'], [8, 'Dimensional hero'], [11, 'Interdimensional hero']];
  let titleCache = null;
  function renownTitle(R) {
    if (!titleCache) {
      titleCache = TITLES;
      try {
        const e = ((DB && DB.docs && DB.docs.adv) || []).find(x => x.name === 'Renown');
        const rows = String((e && e.body) || '').split('\n').map(l => l.match(/^\|\s*\*\*[\d–+\s-]+\*\*\s*\|\s*([\d–-]+)\+?\s*\|\s*(.+?)\s*\|\s*$/)).filter(Boolean);
        if (rows.length >= 4) titleCache = rows.map(m => [parseInt(m[1], 10), m[2]]);
      } catch (e) { /* the built-in list */ }
    }
    let t = titleCache[0][1];
    for (const [from, name] of titleCache) if (R >= from) t = name;
    return t;
  }
  const renownAt = lvl => 1 + Math.floor(Math.max(0, Number(lvl) || 0) / 10);

  /* ---------- loading ---------- */
  const C = {};   // campaign id → { rows, log, guild, chars, done, at, busy, missing, err }
  async function load(id, force) {
    if (!id || !sb() || !user()) return;
    const c = C[id] || (C[id] = {});
    if (c.busy || (c.at && !force && Date.now() - c.at < 20000)) return;
    c.busy = true;
    const ch = await sb().rpc('campaign_characters', { c: id });
    c.chars = ch.error ? [] : (ch.data || []).map(x => ({ id: x.id, name: x.name || 'Unnamed', owner: x.owner_id, card: x.card || null, pin: x.pin || null }));
    const ids = c.chars.map(x => x.id);
    const [s, l, g, k] = await Promise.all([
      sb().from('faction_standing').select('*').eq('campaign_id', id),
      sb().from('standing_log').select('*').eq('campaign_id', id).order('id', { ascending: false }).limit(40),
      ids.length ? sb().from('guild_members').select('*').in('character_id', ids) : Promise.resolve({ data: [] }),
      sb().from('contracts').select('id, title, tier, status, credited, led_by, faction_id, closed_at').eq('campaign_id', id).eq('status', 'done'),
    ]);
    c.missing = !!(s.error && missing(s.error));
    c.err = s.error && !c.missing ? friendly(s.error) : '';
    c.rows = s.error ? [] : s.data || [];
    c.log = l.error ? [] : l.data || [];
    c.guild = new Map(((g && !g.error && g.data) || []).map(x => [x.character_id, x]));
    c.done = k.error ? [] : k.data || [];
    c.at = Date.now(); c.busy = false;
    if (Atlas && Atlas.api && Atlas.api.rows() === null) Atlas.api.load();
    render();
  }
  const rowOf = (c, f) => (c.rows || []).find(x => x.faction_id === f) || null;
  // a character's standing with a faction, as far as this person can see it (null: not shown to them)
  function of(id, f, ch) {
    const c = C[id];
    if (!c || !c.at) { load(id); return null; }
    const r = rowOf(c, f);
    if (!r) return admin() ? 0 : null;
    return clamp(r.standing + (ch ? Number((r.tweaks || {})[ch]) || 0 : 0));
  }
  const atlasRows = () => { if (!Atlas || !Atlas.api) return []; const r = Atlas.api.rows(); if (r === null) Atlas.api.load(); return r || []; };
  const factions = () => atlasRows().filter(x => x.kind === 'faction');
  const factionName = f => (atlasRows().find(x => x.id === f) || {}).name || 'A faction';

  /* ---------- actions ---------- */
  let msg = '', msgOk = false, busy = false, why = '', addPick = '', namesEdit = null, guildEdit = null, lastShown = 0;
  const say = (t, ok) => { msg = t; msgOk = !!ok; };
  async function call(fn, okText, id) {
    if (busy) return null;
    busy = true; say(''); render();
    let r;
    try { r = await fn(); } catch (e) { r = { error: e }; }
    busy = false;
    if (r && r.error) { say(missing(r.error) ? SETUP : friendly(r.error)); render(); return null; }
    if (okText) say(okText, true);
    if (id) await load(id, true); else render();
    return r || {};
  }
  const setStanding = (id, f, val, ch) => call(() => sb().rpc('standing_set', { c: id, f, val, ch: ch || null, why: why.trim() || null, gday: Calendar ? Calendar.today(id) : null }), null, id);

  /* ---------- the page ---------- */
  const VIEWS = [['factions', 'Factions'], ['guild', 'Adventurers’ Guild'], ['renown', 'Renown']];
  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Standing · Player’s Handbook';
    if (!ctx.gate(box, 'Standing', 'Where your party stands with the factions of the world, your Adventurers’ Guild tiers and your Renown. Sign in to see it.')) return;
    const id = ctx.campId();
    const back = Date.now() - lastShown > 3000;
    lastShown = Date.now();
    if (!C[id] || !C[id].at) { load(id); box.replaceChildren(el('div', { class: 'empty' }, 'Opening the party’s standing…')); return; }
    load(id, back);
    if (Calendar) Calendar.load(id);
    const c = C[id];
    const view = VIEWS.some(([k]) => k === H.state.pick) ? H.state.pick : 'factions';
    const body = c.missing ? el('p', { class: 'notes-msg' }, admin() ? SETUP : 'Your DM hasn’t switched this on yet.')
      : view === 'guild' ? guildView(id, c) : view === 'renown' ? renownView(id, c) : factionsView(id, c);
    box.replaceChildren(el('div', { class: 'tb-list sd' },
      el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'Standing'), ctx.campSel()),
      el('div', { class: 'st-views', role: 'group', 'aria-label': 'What to show' }, ...VIEWS.map(([k, t]) =>
        el('button', { type: 'button', class: 'chip', 'aria-pressed': String(view === k), onclick: () => { msg = ''; go({ pick: k }, false); } }, t))),
      c.err ? el('p', { class: 'notes-msg' }, c.err) : null,
      msg ? el('p', { class: 'notes-msg' + (msgOk ? ' ok' : ''), role: 'status' }, msg) : null,
      body,
      view === 'factions' && H.clocks && H.clocks() ? H.clocks().shownBlock(id) : null));
  }

  // −5 … +5 as a row of pips with the standing marked
  function meter(n, small) {
    n = clamp(n);
    return el('span', { class: 'sd-meter' + (small ? ' sm' : ''), role: 'img', 'aria-label': label(n) },
      ...Array.from({ length: 11 }, (_, i) => { const v = i - 5; return el('span', { class: 'sd-pip' + (v === 0 ? ' mid' : '') + (v === n ? ' on' : '') + ((n > 0 && v > 0 && v <= n) || (n < 0 && v < 0 && v >= n) ? (n > 0 ? ' up' : ' down') : '') }); }));
  }

  function factionsView(id, c) {
    const dm = admin(), F = factions();
    if (!dm && !(c.rows || []).length) return el('div', { class: 'empty' }, el('strong', {}, 'No factions yet'), 'As your party meets the powers of the world, your DM adds them to the Atlas and your standing with them shows here.');
    // the DM: every faction the party has a standing with, and one just picked to add; players: the ones they may see
    // (a faction the DM hid, or hasn't added, isn't sent to them at all)
    const shown = F.filter(f => rowOf(c, f.id) || (dm && addPick === f.id));
    shown.sort((a, b) => Math.abs((rowOf(c, b.id) || {}).standing || 0) - Math.abs((rowOf(c, a.id) || {}).standing || 0) || a.name.localeCompare(b.name));
    const cards = shown.map(f => factionCard(id, c, f));
    const notYet = dm ? F.filter(f => !rowOf(c, f.id) && addPick !== f.id) : [];
    return el('div', {},
      el('p', { class: 'd-note' }, dm ? 'The party’s standing with each faction, −5 to +5, and a nudge for one character. Players see factions revealed in the Atlas, unless you hide one. A faction’s shops charge 5% less a step above 0 and 5% more a step below, and won’t trade at −4 or below; its contracts can need a standing.'
        : 'Where your party stands with the powers you know of. A faction’s shops charge 5% less for each step above Neutral and 5% more for each step below, and won’t trade with you at all once you’re Hostile.'),
      dm ? el('label', { class: 'tb-f sd-why' }, el('span', { class: 'k' }, 'Why (for the history, optional)'), el('input', { type: 'text', maxlength: '200', value: why, placeholder: 'e.g. Cleared the bandits from the river road', oninput: e => { why = e.target.value; } })) : null,
      cards.length ? el('div', { class: 'sd-list' }, ...cards) : el('p', { class: 'pl-none' }, dm ? 'No standing set yet. Add a faction below.' : 'Nothing to show yet.'),
      dm && notYet.length ? el('div', { class: 'sd-add' }, el('select', { class: 'select', 'aria-label': 'Add a faction', onchange: e => { addPick = e.target.value; render(); } },
        el('option', { value: '' }, '+ A faction from the Atlas…'), ...notYet.map(f => el('option', { value: f.id }, f.name + (f.revealed ? '' : ' (hidden in the Atlas)'))))) : null,
      dm ? newFaction(F) : null,
      logView(id, c),
      dm ? namesBox() : null);
  }

  /* ---------- adding factions (DM): one at a time, or a starter set of the usual powers ---------- */
  // the generic factions most towns and realms have; added to the Atlas hidden, so the DM reveals them in play
  const GENERIC = [
    ['The Crown', 'The ruler of the realm and the court around them: titles, laws and taxes come from here.'],
    ['The City Watch', 'Guards, gaolers and magistrates who keep order in the towns, for better or worse.'],
    ['The Merchants\u2019 Guild', 'Traders, bankers and caravan masters. They set prices, licences and who may sell where.'],
    ['The Thieves\u2019 Guild', 'Pickpockets, fences, smugglers and the black market, with rules of their own.'],
    ['The Temple', 'The priests and faithful of the land\u2019s great faith: healing, blessings and judgement.'],
    ['The Mages\u2019 Circle', 'A college of wizards who license, teach and watch over the use of magic.'],
    ['The Adventurers\u2019 Guild', 'The guild that posts contracts and ranks its members by deeds.'],
    ['The Nobility', 'The great houses and their retainers, each with land, pride and old grudges.'],
    ['The Common Folk', 'Farmers, labourers and townsfolk: the people who notice who helps them.'],
    ['The Smiths\u2019 and Crafters\u2019 Guilds', 'Smiths, carpenters, weavers and the rest, who guard their trades and their prices.'],
    ['The Assassins', 'A hidden order of killers for hire. Few admit to knowing them.'],
    ['The Rangers', 'Wardens of the wild roads and forests, wary of towns and their ways.'],
    ['The Cult', 'A secret faith that worships something better left alone.'],
    ['The Mercenary Companies', 'Soldiers who fight for coin, loyal to the purse and each other.'],
  ];
  const nf = { name: '', summary: '', reveal: false, open: false };
  async function addFaction(name, summary, revealed) {
    const r = await sb().from('atlas').insert({ kind: 'faction', name: name.slice(0, 120), summary: (summary || '').slice(0, 20000), revealed: !!revealed, revealed_at: revealed ? new Date().toISOString() : null }).select('id').single();
    return r;
  }
  function newFaction(F) {
    const have = new Set(F.map(f => f.name.trim().toLowerCase()));
    const missingGeneric = GENERIC.filter(([n]) => !have.has(n.toLowerCase()));
    return el('div', { class: 'sd-new' },
      el('h3', { class: 'cf-h' }, 'Add a faction'),
      el('div', { class: 'sd-newrow' },
        el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Name'), el('input', { type: 'text', maxlength: '120', value: nf.name, placeholder: 'e.g. The Ashen Court', oninput: e => { nf.name = e.target.value; } })),
        el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Who they are (optional)'), el('input', { type: 'text', maxlength: '400', value: nf.summary, placeholder: 'One line for the Atlas', oninput: e => { nf.summary = e.target.value; } }))),
      el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: nf.reveal, onchange: e => { nf.reveal = e.target.checked; } }), ' Players can see it in the Atlas now'),
      el('div', { class: 'sd-newrow' },
        el('button', { class: 'btn small primary', disabled: busy, onclick: async () => {
          const n = nf.name.trim();
          if (!n) { say('Name the faction.'); render(); return; }
          if (have.has(n.toLowerCase())) { say(`${n} is already in the Atlas.`); render(); return; }
          const r = await call(() => addFaction(n, nf.summary.trim(), nf.reveal), `Added ${n} to the Atlas${nf.reveal ? '' : ' (hidden)'}. Set the party\u2019s standing on its card.`);
          if (r && r.data) { addPick = r.data.id; nf.name = ''; nf.summary = ''; nf.reveal = false; if (Atlas && Atlas.api) await Atlas.api.load(true); render(); }
        } }, 'Add the faction'),
        missingGeneric.length ? el('button', { class: 'btn small', disabled: busy, title: missingGeneric.map(([n]) => n).join(', '), onclick: async () => {
          if (!confirm(`Add ${missingGeneric.length} generic factions to the Atlas, hidden from players? ${missingGeneric.map(([n]) => n).join(', ')}.`)) return;
          const r = await call(() => sb().from('atlas').insert(missingGeneric.map(([name, summary]) => ({ kind: 'faction', name, summary, revealed: false }))), `Added ${missingGeneric.length} generic factions to the Atlas, hidden. Rename them to suit your world, and reveal them as the party meets them.`);
          if (r && Atlas && Atlas.api) { await Atlas.api.load(true); render(); }
        } }, `Add ${missingGeneric.length} generic factions`) : null),
      el('p', { class: 'bs-fine' }, 'Factions live in the Atlas, where you can rename them, write more and reveal them. Generic ones are added hidden.'));
  }

  function factionCard(id, c, f) {
    const dm = admin(), r = rowOf(c, f.id) || { standing: 0, tweaks: {}, hidden: false };
    const n = clamp(r.standing);
    const nudges = c.chars.map(ch => ({ ch, t: Number((r.tweaks || {})[ch.id]) || 0 })).filter(x => x.t || dm);
    return el('article', { class: 'sd-card' + (r.hidden ? ' hid' : '') + (f.revealed ? '' : ' unrevealed') },
      el('div', { class: 'sd-top' },
        el('a', { class: 'sd-name', href: `#tab=atlas&ent=${encodeURIComponent(f.id)}` }, f.name),
        el('span', { class: 'sd-step ' + (n > 0 ? 'up' : n < 0 ? 'down' : '') }, label(n))),
      meter(n),
      el('p', { class: 'sd-fx' }, shopLine(n)),
      dm ? el('div', { class: 'sd-ctl' },
        el('button', { class: 'btn small', disabled: busy || n <= -5, 'aria-label': `Lower the party's standing with ${f.name}`, onclick: () => setStanding(id, f.id, n - 1) }, '−1'),
        el('button', { class: 'btn small', disabled: busy || n >= 5, 'aria-label': `Raise the party's standing with ${f.name}`, onclick: () => setStanding(id, f.id, n + 1) }, '+1'),
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: !!r.hidden, disabled: busy, onchange: e => call(() => sb().from('faction_standing').upsert({ campaign_id: id, faction_id: f.id, hidden: e.target.checked, standing: n, tweaks: r.tweaks || {} }), e.target.checked ? 'Hidden from players.' : 'Shown to players.', id) }), 'Hide from players'),
        !f.revealed ? el('span', { class: 'bs-fine' }, 'Hidden in the Atlas, so players don’t see it anyway.') : null) : null,
      nudges.length ? el('ul', { class: 'sd-nudges' }, ...nudges.map(({ ch, t }) => el('li', {},
        el('span', { class: 'nm' }, ch.name),
        el('span', { class: 'v' }, t ? `${signed(t)} → ${label(n + t)}` : 'no nudge'),
        dm ? el('span', { class: 'sd-nb' },
          el('button', { class: 'mini', disabled: busy, 'aria-label': `Nudge ${ch.name} down with ${f.name}`, onclick: () => setStanding(id, f.id, t - 1, ch.id) }, '−'),
          el('button', { class: 'mini', disabled: busy, 'aria-label': `Nudge ${ch.name} up with ${f.name}`, onclick: () => setStanding(id, f.id, t + 1, ch.id) }, '+')) : null))) : null);
  }

  function logView(id, c) {
    if (!(c.log || []).length) return null;
    const cal = Calendar;
    const who = ch => (c.chars.find(x => x.id === ch) || {}).name || 'A character';
    return el('section', { class: 'sd-log' }, el('h2', { class: 'section-head' }, 'What changed'),
      el('ul', { class: 'cal-list' }, ...c.log.slice(0, 20).map(x => el('li', {},
        el('span', { class: 'k' }, x.game_day != null && cal ? cal.short(x.game_day) : new Date(x.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })),
        el('span', {}, el('strong', {}, factionName(x.faction_id)), ` ${signed(x.delta)}${x.character_id ? ` for ${who(x.character_id)}` : ''} → ${label(x.after)}`, x.reason ? el('span', { class: 'bs-fine' }, ` · ${x.reason}`) : null)))));
  }

  function namesBox() {
    const E = namesEdit || names().slice();
    return el('details', { class: 'cal-settings sd-names', ontoggle: e => { if (e.target.open && !namesEdit) { namesEdit = names().slice(); } } },
      el('summary', {}, 'Names of the steps (only you)'),
      el('div', { class: 'sd-namegrid' }, ...E.map((nm, i) => el('label', { class: 'cp-f' }, el('span', { class: 'k' }, signed(i - 5)),
        el('input', { type: 'text', maxlength: '30', value: nm, oninput: e => { if (!namesEdit) namesEdit = names().slice(); namesEdit[i] = e.target.value; } })))),
      el('div', { class: 'cal-btns' },
        el('button', { class: 'btn small primary', disabled: busy, onclick: async () => {
          const value = { names: (namesEdit || E).map(x => String(x || '').trim().slice(0, 30) || '?') };
          const r = await call(() => sb().from('site_settings').upsert({ key: 'standing', value, updated_at: new Date().toISOString() }), 'Saved the names.');
          if (r) { named = value.names; namesEdit = null; render(); }
        } }, 'Save the names'),
        el('button', { class: 'mini', onclick: () => { namesEdit = NAMES.slice(); render(); } }, 'Back to the usual names')));
  }

  /* ---------- the Adventurers' Guild ---------- */
  // contracts each character is credited with, by tier, and how many they led
  function counts(c, chId) {
    const g = c.guild.get(chId), ext = (g && g.extra) || {};
    const by = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, led = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const k of c.done || []) {
      if (!COLOUR[k.tier]) continue;
      if ((k.credited || []).includes(chId)) by[k.tier]++;
      if (k.led_by === chId) led[k.tier]++;
    }
    for (const t of [1, 2, 3, 4, 5]) { by[t] += Number(ext[String(t)]) || 0; led[t] += Number(ext['led' + t]) || 0; }
    return { by, led };
  }
  function guildView(id, c) {
    const dm = admin();
    if (!c.chars.length) return el('div', { class: 'empty' }, 'No characters in this campaign yet.');
    const leader = c.chars.find(ch => (c.guild.get(ch.id) || {}).leader);
    const L = leader ? c.guild.get(leader.id).tier : null;
    const reach = L ? [5, 4, 3, 2, 1].filter(t => canTake(L, t) === 'yes').map(t => COLOUR[t]) : [];
    const spons = L ? [5, 4, 3, 2, 1].filter(t => canTake(L, t) === 'sponsor').map(t => COLOUR[t]) : [];
    return el('div', {},
      el('p', { class: 'd-note' }, 'Tiers from the Guild’s Charter: 5 (Novice) up to 1 (Legend). The party can take jobs up to its leader’s colour, or one colour higher with a sponsor. Contracts your DM marks done count for each character credited with them.'),
      el('p', { class: 'sd-reach' }, leader ? [el('strong', {}, leader.name), ` leads the party (Tier ${L}): ${reach.join(', ')} jobs${spons.length ? `, and ${spons.join(', ')} with a sponsor` : ''}.`] : 'No party leader set yet.'),
      el('div', { class: 'sd-guild' }, ...c.chars.map(ch => guildCard(id, c, ch))));
  }
  function guildCard(id, c, ch) {
    const dm = admin(), g = c.guild.get(ch.id) || null;
    const T = g ? g.tier : null, info = T ? TIERS[T] : null;
    const { by, led } = counts(c, ch.id);
    const editing = dm && guildEdit && guildEdit.ch === ch.id;
    const progress = info && info.next ? [
      ...info.next.need.map(([t, n]) => el('li', { class: by[t] >= n ? 'met' : '' }, `${COLOUR[t]} done: ${by[t]} of ${n}`)),
      info.next.led ? el('li', { class: led[info.next.led[0]] >= info.next.led[1] ? 'met' : '' }, `${COLOUR[info.next.led[0]]} led: ${led[info.next.led[0]]} of ${info.next.led[1]}`) : null,
    ].filter(Boolean) : [];
    const card = el('article', { class: 'sd-gcard ' + (T ? tierClass(T) : 'none') },
      el('div', { class: 'sd-gtop' },
        el('span', { class: 'sd-tag', 'aria-hidden': 'true' }, T ? String(T) : '–'),
        el('div', {}, el('h3', { class: 'sd-gname' }, ch.name, g && g.leader ? el('span', { class: 'cc-tag' }, 'Party leader') : null),
          el('p', { class: 'sd-gtitle' }, info ? `Tier ${T} · ${info.title} · ${info.colour} jobs · ${info.token}` : 'Not in the Guild (as far as the site knows)'))),
      el('p', { class: 'sd-counts' }, ...[5, 4, 3, 2, 1].filter(t => by[t] || led[t]).map(t => el('span', { class: 'sd-cnt ' + tierClass(t) }, `${COLOUR[t]} ${by[t]}${led[t] ? ` (${led[t]} led)` : ''}`)),
        ![1, 2, 3, 4, 5].some(t => by[t]) ? el('span', { class: 'bs-fine' }, 'No contracts counted yet.') : null),
      info && info.next ? el('div', { class: 'sd-next' }, el('span', { class: 'k' }, T > 2 ? `Towards Tier ${T - 1}` : 'Tier 1'),
        progress.length ? el('ul', {}, ...progress) : null, el('p', { class: 'bs-fine' }, info.next.extra)) : null,
      g && g.note ? el('p', { class: 'bs-fine' }, g.note) : null,
      dm && !editing ? el('div', { class: 'tb-actions' }, el('button', { class: 'mini', onclick: () => { guildEdit = { ch: ch.id, tier: String(T || 5), leader: !!(g && g.leader), extra: { ...((g && g.extra) || {}) }, note: (g && g.note) || '' }; render(); } }, g ? 'Change' : 'Add to the Guild'),
        g ? el('button', { class: 'mini danger', disabled: busy, onclick: () => { if (confirm(`Take ${ch.name} out of the Guild on the site?`)) call(() => sb().rpc('guild_remove', { ch: ch.id }), 'Taken out.', id); } }, 'Not a member') : null) : null);
    if (!editing) return card;
    const E = guildEdit;
    card.append(el('div', { class: 'dt-form sd-gedit' },
      el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Tier'), el('select', { class: 'select', onchange: e => { E.tier = e.target.value; } }, ...[5, 4, 3, 2, 1].map(t => el('option', { value: String(t), selected: String(t) === E.tier }, `${t}: ${TIERS[t].title}`)))),
      el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: E.leader, onchange: e => { E.leader = e.target.checked; } }), 'The party’s leader'),
      el('div', { class: 'tb-f wide' }, el('span', { class: 'k' }, 'Contracts done before the site counted them'),
        el('div', { class: 'sd-extra' }, ...[5, 4, 3, 2].map(t => el('label', {}, el('span', {}, COLOUR[t]),
          el('input', { type: 'number', class: 'num', min: '0', max: '999', value: String(Number(E.extra[String(t)]) || 0), oninput: e => { E.extra[String(t)] = Math.max(0, parseInt(e.target.value, 10) || 0); } }),
          el('span', { class: 'bs-fine' }, 'led'), el('input', { type: 'number', class: 'num', min: '0', max: '999', value: String(Number(E.extra['led' + t]) || 0), 'aria-label': `${COLOUR[t]} led`, oninput: e => { E.extra['led' + t] = Math.max(0, parseInt(e.target.value, 10) || 0); } }))))),
      el('label', { class: 'tb-f wide' }, el('span', { class: 'k' }, 'Note (players see it)'), el('input', { type: 'text', maxlength: '300', value: E.note, placeholder: 'e.g. Passed the Greenhand Trial on 3 Samaril', oninput: e => { E.note = e.target.value; } })),
      el('div', { class: 'tb-actions' },
        el('button', { class: 'btn small primary', disabled: busy, onclick: () => call(() => sb().rpc('guild_set', { ch: ch.id, t: Number(E.tier), lead: E.leader, ext: E.extra, nt: E.note.trim() || null }), 'Saved.', id).then(r => { if (r) { guildEdit = null; render(); } }) }, 'Save'),
        el('button', { class: 'mini', onclick: () => { guildEdit = null; render(); } }, 'Never mind'))));
    return card;
  }

  /* ---------- Renown ---------- */
  function renownView(id, c) {
    if (!c.chars.length) return el('div', { class: 'empty' }, 'No characters in this campaign yet.');
    return el('div', {},
      el('p', { class: 'd-note' }, 'Renown is your standing as a hero: 1 + your level ÷ 10, rounded down. It opens feat tiers and soft skill ranks, and many abilities grow with it.'),
      el('div', { class: 'sd-renown' }, ...c.chars.map(ch => {
        const lvl = ch.card && ch.card.level != null ? Number(ch.card.level) : null;
        const R = lvl == null ? null : renownAt(lvl);
        return el('div', { class: 'sd-ren' },
          el('span', { class: 'sd-rnum' }, R == null ? '–' : String(R)),
          el('div', {}, el('strong', {}, ch.name), el('p', { class: 'bs-fine' }, R == null ? 'Their summary shows once the character is next saved.' : `${renownTitle(R)} · level ${lvl} · Renown ${R + 1} at level ${(R) * 10}`)));
      })));
  }

  /* ---------- for the Atlas: a faction entry shows the party's standing ---------- */
  function atlasBlock(entry, campId) {
    if (!entry || entry.kind !== 'faction' || !campId || !user()) return null;
    const c = C[campId];
    if (!c || !c.at) { load(campId); return null; }
    if (c.missing) return null;
    const r = rowOf(c, entry.id);
    if (!admin() && !r) return null;
    const n = clamp(r ? r.standing : 0);
    return el('section', { class: 'd-section sd-at' }, el('h2', {}, 'Your party’s standing'),
      el('p', {}, el('strong', {}, label(n)), ' ', meter(n, true)), el('p', { class: 'bs-fine' }, shopLine(n)),
      el('a', { class: 'mini', href: '#tab=stand' }, 'All your standing →'));
  }

  if (Notes && Notes.onAuth) Notes.onAuth(() => { for (const k of Object.keys(C)) delete C[k]; msg = ''; guildEdit = null; });

  return { page, load, of, label, nameOf, names, clamp, signed, shopLine, meter, STEP, REFUSE, tierText, tierClass, COLOUR, TIERS, canTake, factions, factionName, atlasBlock, guildOf: (id, ch) => { const c = C[id]; return c && c.guild ? c.guild.get(ch) || null : null; }, leaderTier: id => { const c = C[id]; if (!c || !c.at) { load(id); return null; } const l = (c.chars || []).find(ch => (c.guild.get(ch.id) || {}).leader); return l ? c.guild.get(l.id).tier : null; }, chars: id => (C[id] && C[id].chars) || [] };
};
