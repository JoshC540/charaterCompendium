/* Session screen (DM only): everything for the night in one place. The party's live sheets, the encounters
   planned for tonight, atlas entries waiting to be revealed, loot to hand out, notes, and a backup of everything.
   The plan is kept in Supabase (dm_store, one row per campaign, readable only by the DM). */
window.HandbookSession = function (H) {
  'use strict';
  const { el, go, render, Notes } = H;
  const B = H.B;   // bestiary internals: data(), rowView(), krText(), encounter(), mathsFor(), useEncounter(), startFight()

  const sb = () => Notes && Notes.client && Notes.client();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const CAMP_KEY = 'hb-session-camp';
  const lsGet = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* this visit only */ } };

  let camps = null, campErr = '', campId = lsGet(CAMP_KEY);
  let chars = null;                 // characters in the chosen campaign
  let plan = null, planFor = '', planErr = '', planBusy = false;
  let saveT = null, saveState = '';  // '', 'saving', 'saved', or an error
  let open = new Set();             // party tiles opened into full sheets
  let msg = '', busy = false, encName = '', lootText = '', lootCoin = '', revealPick = '', levelTo = '';
  let backupState = '';
  // quick rolls (rolls.js): names, loot by KR, taverns and shops
  const Rolls = window.HandbookRolls ? window.HandbookRolls({ el, Notes, render }) : null;

  /* ---------- money, as the party money tab writes it ---------- */
  const fmt = cp => {
    const n = Math.abs(Number(cp) || 0);
    const out = [[Math.floor(n / 1000000), 'pp'], [Math.floor(n % 1000000 / 10000), 'gp'], [Math.floor(n % 10000 / 100), 'sp'], [n % 100, 'cp']]
      .filter(([v]) => v).map(([v, k]) => `${v.toLocaleString('en-GB')} ${k}`);
    return out.join(' ') || '0 cp';
  };
  // "12 gp 5 sp", "40" (gold), "3pp" → copper; null if it doesn't read as money
  function parseCoin(s) {
    const t = String(s || '').toLowerCase().replace(/,/g, '').trim();
    if (!t) return 0;
    const RATE = { pp: 1000000, gp: 10000, sp: 100, cp: 1 };
    let cp = 0, rest = t;
    rest = rest.replace(/(\d+(?:\.\d+)?)\s*(pp|gp|sp|cp)\b/g, (m, n, k) => { cp += Math.round(Number(n) * RATE[k]); return ' '; });
    if (/^\s*\d+(\.\d+)?\s*$/.test(rest)) { cp += Math.round(Number(rest) * RATE.gp); rest = ''; }
    return rest.trim() ? null : cp;
  }
  const uid = () => Math.random().toString(36).slice(2, 10);

  /* ---------- loading and saving ---------- */
  async function loadCamps() {
    const r = await sb().from('campaigns').select('*').order('name', { ascending: true });
    if (r.error) { campErr = friendly(r.error); camps = []; render(); return; }
    camps = r.data || [];
    if (!camps.some(c => c.id === campId)) campId = camps[0] ? camps[0].id : '';
    render();
  }
  let charsLoading = '', asks = [];
  async function loadChars() {
    const id = campId;
    if (charsLoading === id) return;
    charsLoading = id;
    const r = await sb().from('characters').select('id, name, owner_id, campaign_id, data').eq('campaign_id', id).order('name', { ascending: true });
    charsLoading = '';
    if (id !== campId) { render(); return; }
    chars = (r.data || []).map(x => ({ id: x.id, name: x.name || 'Unnamed', level: (x.data && x.data.level) | 0, max: H.charHp ? H.charHp(x.data) : 0, pin: H.pinOf ? H.pinOf(x.data) : null }));
    if (H.Play) H.Play.load(chars.map(c => c.id));
    // custom spells and feats the players have asked for
    asks = [];
    if (chars.length) {
      const q = await sb().from('custom_requests').select('id, character_id, kind, data').eq('status', 'pending').in('character_id', chars.map(c => c.id));
      if (id === campId && !q.error) asks = q.data || [];
    }
    render();
  }
  async function loadPlan() {
    const id = campId;
    planBusy = true;
    const r = await sb().from('dm_store').select('key, data').eq('key', 'session:' + id).maybeSingle();
    planBusy = false;
    if (id !== campId) { render(); return; }   // the DM switched campaign while this was loading
    if (r.error) { planErr = /dm_store|does not exist|schema cache/i.test(String(r.error.message || r.error)) ? 'missing' : friendly(r.error); plan = null; render(); return; }
    const d = (r.data && r.data.data) || {};
    plan = { encounters: Array.isArray(d.encounters) ? d.encounters : [], reveal: Array.isArray(d.reveal) ? d.reveal : [], loot: Array.isArray(d.loot) ? d.loot : [], notes: typeof d.notes === 'string' ? d.notes : '',
      log: Array.isArray(d.log) ? d.log : [], recap: typeof d.recap === 'string' ? d.recap : '',
      // when tonight started (the last recap, or the first thing logged), and the combat tracker's running totals
      since: typeof d.since === 'string' ? d.since : (Array.isArray(d.log) && d.log[0] && d.log[0].at) || new Date(Date.now() - 6 * 3600000).toISOString(),
      // the prep checklist (scenes, secrets and clues, likely fights): ticked ones go into the recap
      prep: Array.isArray(d.prep) ? d.prep.filter(x => x && typeof x.text === 'string') : [],
      tally: d.tally && typeof d.tally === 'object' ? { dealt: Number(d.tally.dealt) || 0, downed: Array.isArray(d.tally.downed) ? d.tally.downed.slice(0, 100) : [] } : { dealt: 0, downed: [] } };
    planFor = id; planErr = '';
    render();
  }
  function changed(now) {
    saveState = 'saving';
    clearTimeout(saveT);
    const id = planFor, data = JSON.parse(JSON.stringify(plan));
    saveT = setTimeout(async () => {
      const r = await sb().from('dm_store').upsert({ key: 'session:' + id, data });
      saveState = r.error ? 'Couldn’t save: ' + friendly(r.error) : 'saved';
      const s = document.querySelector('.ss-saved');
      if (s) s.textContent = saveLabel(); else render();
    }, now ? 0 : 700);
  }
  // what happened tonight, for the recap
  function logEvent(kind, text) { plan.log.push({ at: new Date().toISOString(), kind, text: String(text).slice(0, 300) }); if (plan.log.length > 200) plan.log = plan.log.slice(-200); }
  const saveLabel = () => saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : saveState;
  function pickCamp(id) {
    campId = id; lsSet(CAMP_KEY, id);
    chars = null; plan = null; planFor = ''; planErr = ''; open = new Set(); msg = ''; levelTo = '';
    render();
  }

  /* ---------- the party ---------- */
  function partyCard() {
    if (!chars) return card('The party', el('p', { class: 'bs-fine' }, 'Opening the party…'));
    if (!chars.length) return card('The party', el('p', { class: 'd-note' }, 'No characters in this campaign yet. Players add theirs from Party money.'));
    if (H.Play) H.Play.watch(chars.map(c => c.id));
    const STAT = ((H.statuses && H.statuses()) || {}).statuses || [];
    const sName = id => { const s = STAT.find(x => x.id === id); return s ? s.name : id; };
    const tiles = chars.map(c => {
      const live = (H.Play && H.Play.get(c.id)) || {};
      const max = live.max || c.max || 0, hp = live.hp == null ? max : live.hp, temp = live.temp | 0;
      const pctHp = max ? Math.max(0, Math.min(100, Math.round(hp / max * 100))) : 0;
      const sts = Object.entries(live.statuses || {}).filter(([, n]) => n > 0);
      const owed = (live.levelTo | 0) > c.level ? live.levelTo | 0 : 0;
      const isOpen = open.has(c.id);
      return el('div', { class: 'ss-pc' + (hp <= 0 && max ? ' down' : '') + (isOpen ? ' open' : '') },
        el('button', { type: 'button', class: 'ss-pch', 'aria-expanded': String(isOpen), onclick: () => { isOpen ? open.delete(c.id) : open.add(c.id); render(); } },
          (() => { const pin = c.pin && H.classPin ? H.classPin(c.pin, 'sm') : null; return H.Portraits ? H.Portraits.badged(c.id, c.name, 'sm', c.pin && H.classPin ? H.classPin(c.pin, 'xs') : null, pin) : pin; })(),
          el('span', { class: 'nm' }, c.name),
          el('span', { class: 'lv' }, `Lv ${c.level}`, owed ? el('span', { class: 'ss-owed', title: 'Hasn’t taken the level you gave yet' }, ` → ${owed}`) : null),
          el('span', { class: 'hp' }, max ? `${hp} / ${max}${temp ? ` +${temp}` : ''}` : '–'),
          el('span', { class: 'ft-bar pc ss-bar', 'aria-hidden': 'true' }, el('span', { style: `width:${pctHp}%` })),
          sts.length ? el('span', { class: 'ss-sts' }, ...sts.map(([id, n]) => el('span', { class: 'chip' }, n > 1 ? `${sName(id)} ×${n}` : sName(id)))) : null,
          hp <= 0 && max ? el('span', { class: 'ss-down' }, 'Down') : null),
        isOpen && H.Play ? el('div', { class: 'ss-sheet' },
          H.Play.sheet({ id: c.id, name: c.name, maxHp: c.max, canEdit: true, compact: true }),
          el('button', { type: 'button', class: 'linkbtn', onclick: () => go({ tab: 'chars', char: c.id }, true) }, 'Open the full character')) : null);
    });
    const top = Math.max(0, ...chars.map(c => c.level));
    const want = levelTo === '' ? top + 1 : Number(levelTo);
    const raise = async () => {
      const n = Math.floor(Number(levelTo === '' ? top + 1 : levelTo));
      if (!(n >= 1 && n <= 200)) { msg = 'Pick a level from 1 to 200.'; render(); return; }
      busy = true; msg = ''; render();
      try { for (const c of chars) if (c.level < n) await H.Play.change(c.id, 0, { levelTo: n }); msg = `Done. Everyone below level ${n} now sees “Level up” on their sheet.`; logEvent('level', `The party reached level ${n}`); changed(true); }
      catch (e) { msg = friendly(e); }
      busy = false; render();
    };
    return card('The party', el('div', { class: 'ss-party' }, ...tiles),
      el('p', { class: 'bs-fine' }, 'Live from each player’s sheet. Tap someone to change their HP, statuses or uses.'),
      asks.length ? el('div', { class: 'ss-asks' }, el('h3', { class: 'ss-asks-h' }, 'Waiting for you'),
        ...asks.map(a => { const ch = chars.find(c => c.id === a.character_id) || {}; return el('p', { class: 'ss-ask' },
          el('span', {}, `${ch.name || 'A character'} asks for a custom ${a.kind}: `, el('strong', {}, (a.data && a.data.name) || 'unnamed')),
          el('button', { type: 'button', class: 'btn small', onclick: () => go({ tab: 'chars', char: a.character_id }, true) }, 'Answer it')); })) : null,
      el('div', { class: 'ss-level' },
        el('label', {}, 'Raise the party to level ', el('input', { type: 'number', class: 'ss-num', min: '1', max: '200', value: String(want), 'aria-label': 'Level to raise the party to', oninput: e => { levelTo = e.target.value; } })),
        el('button', { type: 'button', class: 'btn small', disabled: busy || !H.Play, onclick: raise }, 'Raise them'),
        el('span', { class: 'bs-fine' }, 'Each player then takes the level on their own sheet, making their choices.')));
  }

  function rulesCard() {
    // how players in this campaign roll stats (the character builder reads this)
    const camp = camps.find(x => x.id === campId) || {};
    const st = (camp.settings && camp.settings.stats) || {};
    const method = st.method === 'order' ? 'order' : 'assign', rerolls = Number.isFinite(+st.rerolls) ? +st.rerolls : 0;
    const setRule = async patch => {
      const settings = { ...(camp.settings || {}), stats: { method, rerolls, ...patch } };
      const r = await sb().from('campaigns').update({ settings }).eq('id', campId);
      if (r.error) { msg = /settings/.test(String(r.error.message)) ? 'Run the latest supabase/setup.sql to set stat rolling per campaign.' : friendly(r.error); render(); return; }
      camp.settings = settings; msg = 'Saved. New stat rolls in this campaign follow it.'; render();
    };
    return card('Character rules', el('div', { class: 'ss-rules' },
      el('span', {}, 'Stat rolling:'),
      el('select', { class: 'select', 'aria-label': 'How players roll stats', onchange: e => setRule({ method: e.target.value }) },
        el('option', { value: 'assign', selected: method === 'assign' }, 'Roll a set, then assign'),
        el('option', { value: 'order', selected: method === 'order' }, 'Roll each stat in order')),
      el('select', { class: 'select', 'aria-label': 'Rerolls allowed', onchange: e => setRule({ rerolls: +e.target.value }) },
        ...[[0, 'No rerolls'], [1, 'One reroll'], [2, 'Two rerolls'], [99, 'Rerolls as they like']].map(([v, t]) => el('option', { value: String(v), selected: rerolls === v }, t))),
      el('span', { class: 'bs-fine' }, 'For new characters in this campaign. Each sheet keeps a record of its rolls.')));
  }

  /* ---------- Discord: the campaign's rolls posted to a channel (campaign_discord; the database posts them) ---------- */
  const DC = { for: '', row: null, busy: false, draft: '', msg: '' };
  async function loadDiscord() {
    if (DC.busy || !campId) return;
    DC.busy = true; const c = campId;
    const r = await sb().from('campaign_discord').select('webhook, rolls').eq('campaign_id', c).maybeSingle();
    DC.busy = false; if (c !== campId) return;
    DC.for = c; DC.row = r.error ? { err: /campaign_discord|does not exist|schema cache/i.test(String(r.error.message)) ? 'Run the latest supabase/setup.sql to link Discord.' : friendly(r.error) } : r.data || {};
    render();
  }
  function discordCard() {
    if (DC.for !== campId) { DC.row = null; DC.msg = ''; loadDiscord(); return card('Discord', el('p', { class: 'bs-fine' }, 'Opening…')); }
    const R = DC.row || {};
    if (R.err) return card('Discord', el('p', { class: 'bs-fine' }, R.err));
    const save = async patch => {
      const r = await sb().from('campaign_discord').upsert({ campaign_id: campId, webhook: R.webhook || null, rolls: R.rolls !== false, ...patch, updated_at: new Date().toISOString() });
      if (r.error) { DC.msg = /check constraint|violates/i.test(String(r.error.message)) ? 'That doesn’t look like a Discord webhook link. In Discord: channel settings → Integrations → Webhooks → Copy Webhook URL.' : friendly(r.error); render(); return false; }
      Object.assign(R, patch); DC.msg = 'Saved.'; render(); return true;
    };
    const hook = R.webhook || '';
    return card('Discord',
      hook ? el('p', {}, 'Linked to a channel ', el('span', { class: 'bs-fine' }, `(…${hook.slice(-6)})`), '.') : el('p', { class: 'bs-fine' }, 'Post this campaign’s rolls to a Discord channel. In Discord: channel settings → Integrations → Webhooks → New Webhook → Copy Webhook URL, then paste it here.'),
      el('div', { class: 'ss-rules' },
        el('input', { type: 'url', class: 'ss-hook', placeholder: hook ? 'Paste a new link to change it' : 'https://discord.com/api/webhooks/…', value: DC.draft, 'aria-label': 'Discord webhook link', oninput: e => { DC.draft = e.target.value.trim(); } }),
        el('button', { type: 'button', class: 'btn small', onclick: async () => { if (!DC.draft) { DC.msg = 'Paste the webhook link first.'; render(); return; } if (await save({ webhook: DC.draft })) DC.draft = ''; } }, hook ? 'Change' : 'Link')),
      hook ? el('div', { class: 'ss-rules' },
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: R.rolls !== false, onchange: e => save({ rolls: e.target.checked }) }), 'Post rolls (not secret ones)'),
        el('button', { type: 'button', class: 'mini', onclick: async () => { const r = await sb().rpc('discord_test', { c: campId }); DC.msg = r.error ? friendly(r.error) : r.data ? 'Sent a test message. Check the channel.' : 'Couldn’t send: the database can’t reach the internet (turn on the pg_net extension in Supabase).'; render(); } }, 'Send a test'),
        el('button', { type: 'button', class: 'mini danger', onclick: () => save({ webhook: null }) }, 'Unlink')) : null,
      DC.msg ? el('p', { class: 'bs-fine', role: 'status' }, DC.msg) : null);
  }

  /* ---------- encounters ---------- */
  const describe = enc => enc.rows.map(r => { const v = B.rowView(r); return v ? `${r.n > 1 ? r.n + ' × ' : ''}${v.name}` : null; }).filter(Boolean).join(', ');
  /* ---------- the prep checklist: scenes, secrets and clues, likely fights ----------
     Written before the night, ticked off as it happens. Ticked lines go into the recap draft; when the recap is
     posted they clear, and the rest carry over to the next session. Tonight's planned encounters show as likely
     fights by themselves and tick when they're started. */
  const PREP = [['scene', 'Scenes', 'A scene (the ambush at the ford, meeting the abbess…)'], ['secret', 'Secrets and clues', 'A secret or clue they could find'], ['fight', 'Likely fights', 'A fight that might happen']];
  let prepText = '', prepKind = 'scene';
  // v81: a scene line can start a soundboard scene (sound.js)
  function sceneSound(x) {
    const SND = H.more && H.more() && H.more().sounds ? H.more().sounds() : null;
    const scs = SND && SND.scenes ? SND.scenes(campId) : null;
    if (!scs || (!scs.length && !x.sound)) return null;
    const z = scs.find(y => y.id === x.sound);
    return el('span', { class: 'scn-pick' },
      z ? el('button', { type: 'button', class: 'mini', title: `Play the scene ${z.name} at the table`, onclick: async () => { msg = await SND.playScene(campId, z.id); render(); } }, `Play ${z.name}`) : null,
      el('select', { class: 'select scn-sel', 'aria-label': `Sound for ${x.text}`, onchange: e => { x.sound = e.target.value || undefined; changed(); render(); } },
        el('option', { value: '' }, z ? 'No sound' : 'Sound…'), ...scs.map(y => el('option', { value: y.id, selected: y.id === x.sound }, y.name))));
  }
  function prepCard() {
    if (!plan) return null;
    plan.prep = plan.prep || [];
    const add = () => {
      const t = prepText.trim();
      if (!t) return;
      plan.prep.push({ id: uid(), kind: prepKind, text: t.slice(0, 300), done: false });
      prepText = ''; changed(); render();
      const i = document.querySelector('.prp-in'); if (i) i.focus();
    };
    const tick = x => { x.done = !x.done; x.at = x.done ? new Date().toISOString() : undefined; changed(); render(); };
    const groups = PREP.map(([k, label]) => {
      const mine = plan.prep.filter(x => x.kind === k);
      const fights = k === 'fight' ? plan.encounters : [];
      if (!mine.length && !fights.length) return null;
      return el('div', { class: 'prp-grp' },
        el('h3', { class: 'prp-h' }, label),
        el('ul', { class: 'prp-list' },
          ...fights.map(x => el('li', { class: 'prp-row' + (x.fought ? ' done' : '') },
            el('span', { class: 'prp-auto', 'aria-hidden': 'true' }, x.fought ? '✓' : ''),
            el('span', { class: 'prp-t' }, x.name, el('span', { class: 'bs-fine' }, x.fought ? ' · started' : ' · from Encounters for tonight')))),
          ...mine.map(x => el('li', { class: 'prp-row' + (x.done ? ' done' : '') },
            el('label', { class: 'prp-chk' }, el('input', { type: 'checkbox', checked: !!x.done, onchange: () => tick(x) }), el('span', { class: 'prp-t' }, x.text)),
            k === 'scene' ? sceneSound(x) : null,
            el('button', { type: 'button', class: 'mini', 'aria-label': `Remove ${x.text}`, onclick: () => { plan.prep = plan.prep.filter(y => y !== x); changed(); render(); } }, '×')))));
    }).filter(Boolean);
    const all = plan.prep.length + plan.encounters.length, done = plan.prep.filter(x => x.done).length + plan.encounters.filter(x => x.fought).length;
    const ph = (PREP.find(p => p[0] === prepKind) || PREP[0])[2];
    return card('Prep for tonight',
      groups.length ? el('div', { class: 'prp' }, ...groups)
        : el('p', { class: 'd-note' }, 'Jot down the scenes you expect, the secrets and clues they could find, and the fights that might happen. Tick them off as they happen at the table.'),
      el('div', { class: 'ss-add prp-add' },
        el('select', { class: 'select', 'aria-label': 'Kind of prep', onchange: e => { prepKind = e.target.value; render(); } }, ...PREP.map(([k, label]) => el('option', { value: k, selected: prepKind === k }, label.replace(/s$/, '').replace('Secrets and clue', 'Secret or clue')))),
        el('input', { type: 'text', class: 'ss-in prp-in', placeholder: ph, value: prepText, maxlength: 300, 'aria-label': 'What to add to the prep', oninput: e => { prepText = e.target.value; }, onkeydown: e => { if (e.key === 'Enter') add(); } }),
        el('button', { type: 'button', class: 'btn small', onclick: add }, 'Add')),
      all ? el('p', { class: 'bs-fine' }, `${done} of ${all} done. What you tick goes into the recap; when you post it, ticked lines clear and the rest carry over to next time.`) : null);
  }

  function encountersCard() {
    if (!B.data()) return card('Encounters for tonight', el('p', { class: 'bs-fine' }, 'Opening the bestiary…'));
    const party = (chars || []).map(c => c.level);
    const cur = B.encounter();
    const add = () => {
      if (!cur.rows.length) return;
      plan.encounters.push({ id: uid(), name: encName.trim() || `Encounter ${plan.encounters.length + 1}`, enc: { party: cur.party.slice(), rows: JSON.parse(JSON.stringify(cur.rows)) }, fought: false });
      encName = ''; changed(); render();
    };
    const VERD = { easy: 'Easy', fair: 'Fair', deadly: 'Deadly' };
    const list = plan.encounters.map((x, i) => {
      const M = B.mathsFor({ party: party.length ? party : x.enc.party, rows: x.enc.rows });
      return el('li', { class: 'ss-enc' + (x.fought ? ' done' : '') },
        el('div', { class: 'ss-ench' },
          el('strong', {}, x.name),
          el('span', { class: 'bs-fine' }, `KR ${B.krText(M.total)}${M.verdict ? ` · ${VERD[M.verdict]} for ${party.length ? 'this party' : 'its party'}` : ''}${x.fought ? ' · fought' : ''}`)),
        el('div', { class: 'ss-encd' }, describe(x.enc) || 'No creatures'),
        el('div', { class: 'ss-btns' },
          el('button', { type: 'button', class: 'btn small primary', disabled: !chars || !chars.length && !x.enc.party.length, onclick: () => { x.fought = true; logEvent('fight', `${x.name}${describe(x.enc) ? ` (${describe(x.enc)})` : ''}`); changed(true); B.startFight(x.enc, chars || [], campId, true); window.scrollTo({ top: 0, behavior: 'smooth' }); } }, 'Start the fight'),
          el('button', { type: 'button', class: 'mini', onclick: () => { B.useEncounter(x.enc); go({ tab: 'encounter', mon: '', rs: '' }, true); } }, 'Open in Encounters'),
          i > 0 ? el('button', { type: 'button', class: 'mini', 'aria-label': `Move ${x.name} up`, onclick: () => { plan.encounters.splice(i - 1, 0, plan.encounters.splice(i, 1)[0]); changed(); render(); } }, '↑') : null,
          el('button', { type: 'button', class: 'mini', onclick: () => { plan.encounters.splice(i, 1); changed(); render(); } }, 'Remove')));
    });
    return card('Encounters for tonight',
      list.length ? el('ol', { class: 'ss-list' }, ...list) : el('p', { class: 'd-note' }, 'None planned yet. Build one in Encounters, then add it here.'),
      el('div', { class: 'ss-add' },
        cur.rows.length
          ? [el('input', { type: 'text', class: 'ss-in', placeholder: `Name it (Encounter ${plan.encounters.length + 1})`, value: encName, maxlength: 80, 'aria-label': 'Name for the encounter', oninput: e => { encName = e.target.value; }, onkeydown: e => { if (e.key === 'Enter') add(); } }),
            el('button', { type: 'button', class: 'btn small', onclick: add }, 'Add the one in Encounters'),
            el('span', { class: 'bs-fine' }, describe(cur))]
          : el('span', { class: 'bs-fine' }, 'The encounter builder is empty. '),
        el('button', { type: 'button', class: 'linkbtn', onclick: () => go({ tab: 'encounter', mon: '', rs: '' }, true) }, 'Go to Encounters')),
      el('p', { class: 'bs-fine' }, 'Start the fight puts the party’s saved characters (linked to their live sheets) and the creatures into a fight at the top of this screen (and the combat tracker), and lets the table screen and the players follow it.'));
  }

  /* ---------- the atlas reveal queue ---------- */
  function revealCard() {
    const A = H.Atlas && H.Atlas.api;
    if (!A) return null;
    const rows = A.rows();
    if (!rows) { A.load(); return card('To reveal', el('p', { class: 'bs-fine' }, 'Opening the atlas…')); }
    const by = id => rows.find(r => r.id === id);
    plan.reveal = plan.reveal.filter(id => by(id));
    const K = H.Atlas.KIND;
    const candidates = rows.filter(r => !r.revealed && !plan.reveal.includes(r.id));
    const items = plan.reveal.map(id => {
      const r = by(id);
      return el('li', { class: 'ss-rev' + (r.revealed ? ' done' : '') },
        el('button', { type: 'button', class: 'bs-elink', onclick: () => go({ tab: 'atlas', ent: r.id }, true) }, r.name),
        el('span', { class: 'bs-fine' }, `${(K[r.kind] || K.lore).one}${r.region ? ' · ' + r.region : ''}`),
        el('span', { class: 'ss-btns' },
          r.revealed
            ? [el('span', { class: 'ss-ok' }, 'Revealed'), el('button', { type: 'button', class: 'mini', disabled: busy, onclick: async () => { busy = true; render(); msg = await A.reveal(r.id, false); busy = false; render(); } }, 'Hide again')]
            : el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: async () => { busy = true; render(); msg = await A.reveal(r.id, true); busy = false; if (/^Revealed/.test(msg)) { logEvent('reveal', r.name); changed(); } render(); } }, 'Reveal'),
          el('button', { type: 'button', class: 'mini', 'aria-label': `Take ${r.name} off the list`, onclick: () => { plan.reveal = plan.reveal.filter(x => x !== id); changed(); render(); } }, '×')));
    });
    return card('To reveal',
      items.length ? el('ul', { class: 'ss-list' }, ...items) : el('p', { class: 'd-note' }, rows.length ? 'Queue the hidden atlas entries the party might uncover tonight, then reveal each with one tap.' : 'The atlas is empty. Write entries in the Atlas tab first.'),
      candidates.length ? el('div', { class: 'ss-add' },
        el('select', { class: 'select ss-in', 'aria-label': 'Hidden entry to queue', onchange: e => { revealPick = e.target.value; } },
          el('option', { value: '' }, 'A hidden entry…'), ...candidates.map(r => el('option', { value: r.id, selected: revealPick === r.id }, `${r.name} (${(K[r.kind] || K.lore).one})`))),
        el('button', { type: 'button', class: 'btn small', onclick: () => { if (!revealPick) return; plan.reveal.push(revealPick); revealPick = ''; changed(); render(); } }, 'Queue it')) : null);
  }

  /* ---------- loot ---------- */
  function lootCard() {
    const add = () => {
      const cp = parseCoin(lootCoin);
      if (cp === null) { msg = 'Write coin like 12 gp 5 sp, or a number for gold.'; render(); return; }
      if (!lootText.trim() && !cp) return;
      plan.loot.push({ id: uid(), text: lootText.trim().slice(0, 200), cp: cp || 0, done: false });
      lootText = ''; lootCoin = ''; msg = ''; changed(); render();
    };
    const pay = async x => {
      busy = true; msg = ''; render();
      const r = await sb().rpc('money_adjust', { c: campId, ch: null, amount: x.cp, reason: (x.text || 'Loot').slice(0, 200) });
      busy = false;
      if (r.error) { msg = friendly(r.error); render(); return; }
      x.done = true; x.paid = new Date().toISOString(); msg = `${fmt(x.cp)} paid into the party account.`; logEvent('coin', `${x.text || 'Coin'}: ${fmt(x.cp)} into the party account`); changed(true); render();
    };
    const stashIt = async x => {
      busy = true; msg = ''; render();
      const r = await sb().rpc('stash_add', { c: campId, item: (x.text || 'Loot').slice(0, 120), qty: 1, notes: null, reason: 'Loot' });
      busy = false;
      if (r.error) { msg = /stash_add|function/i.test(String(r.error.message)) && /find|exist/i.test(String(r.error.message)) ? 'Run the latest supabase/setup.sql to switch on the party stash.' : friendly(r.error); render(); return; }
      x.done = true; x.stashed = true; msg = `${x.text} is in the party stash.`; logEvent('item', `${x.text} (into the party stash)`); changed(true); render();
    };
    const items = plan.loot.map(x => el('li', { class: 'ss-loot' + (x.done ? ' done' : '') },
      x.cp ? null : el('input', { type: 'checkbox', checked: !!x.done, 'aria-label': `Handed out: ${x.text}`, onchange: e => { x.done = e.target.checked; if (x.done) logEvent('item', x.text); changed(); render(); } }),
      el('span', { class: 'what' }, x.text || 'Coin', x.cp ? el('span', { class: 'coin' }, ` ${fmt(x.cp)}`) : null),
      el('span', { class: 'ss-btns' },
        x.cp ? (x.done ? el('span', { class: 'ss-ok' }, 'In the party account') : el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => pay(x) }, 'Pay into the party account'))
          : x.stashed ? el('span', { class: 'ss-ok' }, 'In the party stash')
          : !x.done ? el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: () => stashIt(x) }, 'Put in the party stash') : null,
        el('button', { type: 'button', class: 'mini', 'aria-label': `Remove ${x.text || 'coin'}`, onclick: () => { plan.loot = plan.loot.filter(y => y !== x); changed(); render(); } }, '×'))));
    const done = plan.loot.filter(x => x.done).length;
    return card('Loot',
      items.length ? el('ul', { class: 'ss-list' }, ...items) : el('p', { class: 'd-note' }, 'What the party could find tonight. Coin goes straight into the party account; tick items off as you hand them out.'),
      el('div', { class: 'ss-add ss-lootadd' },
        el('input', { type: 'text', class: 'ss-in', placeholder: 'What (a silver ring, the bandit chest…)', value: lootText, maxlength: 200, 'aria-label': 'Loot', oninput: e => { lootText = e.target.value; }, onkeydown: e => { if (e.key === 'Enter') add(); } }),
        el('input', { type: 'text', class: 'ss-in ss-coin', placeholder: 'Coin, e.g. 40 gp', value: lootCoin, 'aria-label': 'Coin', oninput: e => { lootCoin = e.target.value; }, onkeydown: e => { if (e.key === 'Enter') add(); } }),
        el('button', { type: 'button', class: 'btn small', onclick: add }, 'Add')),
      done ? el('button', { type: 'button', class: 'mini', onclick: () => { plan.loot = plan.loot.filter(x => !x.done); changed(); render(); } }, `Clear the ${done} handed out`) : null);
  }

  function rollsCard() {
    if (!Rolls) return null;
    const party = (chars || []).map(c => c.level);
    const krs = plan && campId ? plan.encounters.filter(x => !x.fought).map(x => {
      try { return [x.name, B.mathsFor({ party: party.length ? party : x.enc.party, rows: x.enc.rows }).total]; } catch (e) { return null; }
    }).filter(x => x && x[1] > 0) : [];
    const A = H.Atlas && H.Atlas.api;
    return card('Quick rolls', Rolls.card({
      krs,
      party: party.filter(n => n > 0),
      // the roster: people in the Atlas, newest first
      people: A ? () => { const rows = A.rows(); if (!rows) { A.load(); return null; } return rows.filter(r => r.kind === 'person').sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))); } : null,
      openAtlas: id => go({ tab: 'atlas', ent: id }, true),
      addLoot: plan && campId ? rows => { for (const r of rows) plan.loot.push({ id: uid(), text: String(r.text || 'Loot').slice(0, 200), cp: Math.max(0, Math.round(r.cp || 0)), done: false }); changed(); render(); } : null,
      onAtlas: async () => { if (H.Atlas && H.Atlas.api && H.Atlas.api.load) { await H.Atlas.api.load(true); render(); } },
    }));
  }

  // tonight's dice from the campaign's dice log (story.js), with the awards that go into the recap
  function diceCard() {
    if (!H.Story || !plan || !campId) return null;
    const t = plan.tally || {};
    return card('Tonight’s dice', H.Story.tonightCard(campId, plan.since),
      t.dealt || (t.downed || []).length ? el('p', { class: 'bs-fine' }, [t.dealt ? `${t.dealt} damage dealt to monsters` : '', (t.downed || []).length ? `${t.downed.length} downed` : ''].filter(Boolean).join(' · ')) : null);
  }
  // other pages add to the prep list (the Atlas's travel puts what happens on the road under Likely fights)
  window.addEventListener('hb-prep', async e => {
    const d = e.detail;
    if (!d || !d.campaign || !sb() || !((Array.isArray(d.items) && d.items.length) || (Array.isArray(d.encounters) && d.encounters.length))) return;
    const items = (d.items || []).slice(0, 40).map(x => ({ id: uid(), kind: ['scene', 'secret', 'fight'].includes(x.kind) ? x.kind : 'scene', text: String(x.text || '').slice(0, 300), done: false, ...(x.sound ? { sound: String(x.sound).slice(0, 60) } : {}) })).filter(x => x.text);
    // v81: whole encounters too (the dungeon generator's fights), for Encounters for tonight
    const encs = (d.encounters || []).slice(0, 30).filter(x => x && x.enc && Array.isArray(x.enc.rows) && x.enc.rows.length)
      .map(x => ({ id: uid(), name: String(x.name || 'Encounter').slice(0, 80), enc: { party: Array.isArray(x.enc.party) ? x.enc.party.slice(0, 12) : [1, 1, 1, 1], rows: x.enc.rows.slice(0, 20) }, fought: false }));
    const into = P => { P.prep = [...(Array.isArray(P.prep) ? P.prep : []), ...items]; P.encounters = [...(Array.isArray(P.encounters) ? P.encounters : []), ...encs]; };
    if (plan && planFor === d.campaign) { into(plan); changed(true); render(); return; }
    const r = await sb().from('dm_store').select('data').eq('key', 'session:' + d.campaign).maybeSingle();
    if (r.error) return;
    if (plan && planFor === d.campaign) { into(plan); changed(true); render(); return; }
    const data = (r.data && r.data.data) || {};
    into(data);
    await sb().from('dm_store').upsert({ key: 'session:' + d.campaign, data });
  });
  // the combat tracker reports damage dealt and creatures downed (bestiary.js)
  window.addEventListener('hb-tally', e => {
    if (!plan || !e.detail) return;
    plan.tally = plan.tally || { dealt: 0, downed: [] };
    if (e.detail.dealt > 0) plan.tally.dealt += Math.round(e.detail.dealt);
    if (e.detail.downed) plan.tally.downed.push(String(e.detail.downed).slice(0, 60));
    changed();
  });

  function notesCard() {
    return card('Notes for tonight',
      el('textarea', { class: 'ss-notes', rows: 7, maxlength: 50000, placeholder: 'Names to remember, what they’re after, what happens if they go left…', 'aria-label': 'Notes for tonight',
        oninput: e => { plan.notes = e.target.value; changed(); } }, plan.notes),
      el('p', { class: 'bs-fine' }, 'Only you see these. For notes the players share, use the Notes tab.'));
  }

  /* ---------- end of the session: a recap for the players, posted to Notes ---------- */
  let sessions = null, sessionsFor = '', recapTarget = 'new', posting = false;
  async function loadSessions() {
    const id = campId; sessionsFor = id;
    const r = await sb().from('sessions').select('id, number, title, played_on').eq('campaign_id', id).order('number', { ascending: false });
    if (id !== campId) return;
    sessions = r.error ? [] : r.data || [];
    render();
  }
  function draftRecap() {
    const by = k => plan.log.filter(x => x.kind === k).map(x => x.text);
    const lines = [];
    const list = (label, xs) => { if (xs.length) lines.push(`**${label}:** ${xs.join('; ')}`); };
    const prepDone = k => (plan.prep || []).filter(x => x.done && x.kind === k).map(x => x.text);
    list('Scenes', prepDone('scene'));
    list('Fights', [...by('fight'), ...prepDone('fight').filter(t => !by('fight').some(f => f.startsWith(t)))]);
    list('Uncovered', prepDone('secret'));
    list('Discovered', by('reveal'));
    list('Coin', by('coin'));
    list('Handed out', by('item'));
    for (const t of by('level')) lines.push(`**Levels:** ${t}.`);
    const T = H.Story && plan.since ? H.Story.tonight(campId, plan.since) : null;
    if (T && T.awards.length) lines.push(H.Story.awardsMd(T.awards));
    const mo = H.moment && H.moment() ? H.moment().recapMd(campId) : '';   // the moment of the night (moment.js)
    if (mo) lines.push(mo);
    const mk = H.more && H.more() && plan.since ? H.more().recapMd(campId, plan.since) : '';   // Marks awarded tonight (marks.js)
    if (mk) lines.push(mk);
    return `### What happened\n\n${lines.join('\n\n') || 'Write what happened tonight.'}\n`;
  }
  function recapCard() {
    if (sessionsFor !== campId) { sessions = null; loadSessions(); }
    const n = plan.log.length;
    const next = sessions && sessions.length ? sessions[0].number + 1 : 1;
    const post = async () => {
      const body = (plan.recap || '').trim();
      if (!body) { msg = 'Write the recap first.'; render(); return; }
      posting = true; render();
      try {
        let sid = recapTarget;
        if (recapTarget === 'new') {
          const r = await sb().from('sessions').insert({ campaign_id: campId, number: next, played_on: new Date().toISOString().slice(0, 10) }).select('id').single();
          if (r.error) throw r.error; sid = r.data.id;
        }
        const r2 = await sb().from('notes').insert({ session_id: sid, body: body.slice(0, 20000) });
        if (r2.error) throw r2.error;
        // the session's story for the timeline: what happened, tonight's dice and awards, quests finished, the date
        if (H.Story) {
          try {
            const st = await H.Story.storyFor(campId, plan);
            const old = recapTarget !== 'new' ? await sb().from('sessions').select('story').eq('id', sid).maybeSingle() : null;
            const prev = old && old.data && old.data.story && old.data.story.events ? old.data.story : null;
            if (prev) { st.events = [...prev.events, ...st.events].slice(-120); st.quests = [...(prev.quests || []), ...st.quests]; }
            const mo = H.moment && H.moment() ? await H.moment().posted(campId, sid) : null;
            if (mo) st.moment = mo; else if (prev && prev.moment) st.moment = prev.moment;
            await sb().from('sessions').update({ story: st }).eq('id', sid);
          } catch (e) { /* the recap is posted; the timeline just won't have the extras */ }
        }
        plan.log = []; plan.recap = ''; sessions = null; sessionsFor = '';
        plan.prep = (plan.prep || []).filter(x => !x.done);   // what didn't happen carries over to next time
        plan.since = new Date().toISOString(); plan.tally = { dealt: 0, downed: [] };
        try { if (H.more && H.more() && H.more().posted) H.more().posted(campId); } catch (e) { /* the recap is posted either way */ }
        msg = 'Posted to Notes. The players can read it there.'; changed(true);
      } catch (e) { msg = friendly(e); }
      posting = false; render();
    };
    return card('End of the session',
      n ? el('ul', { class: 'ss-list ss-events' }, ...plan.log.slice(-12).map(x => el('li', {}, el('span', { class: 'bs-fine' }, new Date(x.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) + ' '), x.text)))
        : el('p', { class: 'd-note' }, 'Fights you start, entries you reveal, coin you pay out, items you hand out and levels you give are noted here as you go.'),
      plan.recap
        ? [el('textarea', { class: 'ss-notes', rows: 9, maxlength: 20000, 'aria-label': 'The recap', oninput: e => { plan.recap = e.target.value; changed(); } }, plan.recap),
          el('div', { class: 'ss-add' },
            el('label', { class: 'bs-fine' }, 'Post it to ', el('select', { class: 'select', 'aria-label': 'Which session', onchange: e => { recapTarget = e.target.value; } },
              el('option', { value: 'new', selected: recapTarget === 'new' }, `A new session (${next}, today)`),
              ...(sessions || []).slice(0, 8).map(x => el('option', { value: x.id, selected: recapTarget === x.id }, `Session ${x.number}${x.title ? ': ' + x.title : ''}`)))),
            el('button', { type: 'button', class: 'btn small primary', disabled: posting, onclick: post }, posting ? 'Posting…' : 'Post to Notes'),
            el('button', { type: 'button', class: 'mini', onclick: () => { plan.recap = ''; changed(); render(); } }, 'Not yet'))]
        : el('div', { class: 'ss-add' }, el('button', { type: 'button', class: 'btn small', onclick: () => { plan.recap = draftRecap(); changed(); render(); } }, 'Write the recap'),
          el('span', { class: 'bs-fine' }, 'A draft from tonight that you can edit, then post to the campaign’s Notes for the players.')));
  }

  /* ---------- backup ---------- */
  const TABLES = ['profiles', 'campaigns', 'campaign_members', 'sessions', 'notes', 'characters', 'character_play', 'money_tx', 'money_requests', 'money_votes', 'atlas', 'atlas_dm', 'atlas_pins', 'dm_store',
    'character_grants', 'stash', 'stash_log', 'stash_requests', 'stash_votes', 'rolls', 'shops', 'shop_stock', 'market_towns', 'shop_haggle', 'item_enchants', 'holdings', 'holding_log', 'holding_asks', 'character_recipes', 'ember_cards', 'ember_decks', 'ember_legends', 'ember_npcs', 'ember_games', 'ember_moves', 'ember_log', 'card_games', 'character_history', 'monster_journal', 'monster_journal_refs', 'monster_journal_notes', 'campaign_safety', 'safety_agree', 'safety_asks', 'x_cards', 'moment_polls', 'moment_votes', 'mark_awards', 'roll_tables', 'rumours', 'letters', 'rival_parties', 'oneshot_packs', 'oneshot_runs', 'shop_log', 'shop_offers', 'contracts', 'handouts', 'next_session', 'next_session_votes',
    'portraits', 'custom_requests', 'battle_maps', 'battle_tokens', 'battle_state', 'table_screen', 'site_settings', 'final_access',
    'fight_view', 'companions', 'campaign_calendar', 'calendar_events', 'atlas_scale', 'made_monsters', 'quests', 'quest_secrets', 'heroes', 'sounds', 'campaign_discord', 'push_subs', 'app_config', 'content_edits',
    'faction_standing', 'standing_log', 'guild_members', 'downtime_breaks', 'downtime_plans', 'legend_sets', 'legend_items'];
  // when the last backup was made (dm_store "backup"): the free Supabase plan keeps no backups, so the page nudges
  // when it's been more than two weeks
  let lastBackup, lastBackupAuto = false, lastBackupBusy = false;
  async function loadLastBackup() {
    if (lastBackupBusy || lastBackup !== undefined || !sb()) return;
    lastBackupBusy = true;
    const r = await sb().from('dm_store').select('data').eq('key', 'backup').maybeSingle();
    lastBackupBusy = false;
    lastBackup = r.error ? null : (r.data && r.data.data && r.data.data.at) || '';
    lastBackupAuto = !!(r.data && r.data.data && r.data.data.auto);   // the weekly backup to Google Drive writes this
    render();
  }
  function backupNudge() {
    if (lastBackup === undefined) { loadLastBackup(); return null; }
    if (lastBackup === null) return null;
    const days = lastBackup ? Math.floor((Date.now() - Date.parse(lastBackup)) / 86400000) : Infinity;
    if (days < 14) return null;
    return el('div', { class: 'notice ss-nudge', role: 'status' },
      el('span', {}, lastBackup ? `Your last backup was ${days} days ago. ` : 'There’s no backup of the database yet. ', lastBackupAuto ? 'The weekly backup to Google Drive may have stopped: check the repo’s Actions tab. ' : '', 'The free Supabase plan doesn’t keep backups for you, so download one now and then.'),
      el('button', { type: 'button', class: 'btn small primary', disabled: backupState === 'Gathering…', onclick: backup }, 'Download everything now'));
  }
  async function backup() {
    backupState = 'Gathering…'; render();
    const out = { made: new Date().toISOString(), note: 'Everything in the handbook’s database except the bestiary (which is in bestiary-data).', tables: {}, problems: {} };
    for (const t of TABLES) {
      const rows = [];
      for (let from = 0; ; from += 1000) {
        const r = await sb().from(t).select('*').range(from, from + 999);
        if (r.error) { out.problems[t] = friendly(r.error); break; }
        rows.push(...(r.data || []));
        if (!r.data || r.data.length < 1000) break;
      }
      out.tables[t] = rows;
    }
    const n = Object.values(out.tables).reduce((a, r) => a + r.length, 0);
    const blob = new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `handbook-backup-${out.made.slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    const probs = Object.keys(out.problems);
    backupState = `Downloaded ${n.toLocaleString('en-GB')} rows from ${TABLES.length - probs.length} tables.${probs.length ? ` Couldn’t read: ${probs.join(', ')}.` : ''}`;
    const w = await sb().from('dm_store').upsert({ key: 'backup', data: { at: out.made, rows: n } });
    if (!w.error) { lastBackup = out.made; lastBackupAuto = false; }
    render();
  }
  function backupCard() {
    if (lastBackup === undefined) loadLastBackup();
    return card('Backup',
      el('p', { class: 'd-note' }, 'Downloads everything in the database as one file: campaigns, sessions and notes, characters and their live sheets, party money, the atlas with your notes, and this plan. Keep a copy somewhere safe now and then.'),
      lastBackup ? el('p', { class: 'bs-fine' }, `Last backup: ${new Date(lastBackup).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}${lastBackupAuto ? ', the weekly one to Google Drive' : ', downloaded here'}.`) : null,
      el('div', { class: 'ss-add' }, el('button', { type: 'button', class: 'btn small', disabled: backupState === 'Gathering…', onclick: backup }, 'Download everything'), backupState ? el('span', { class: 'bs-fine', role: 'status' }, backupState) : null));
  }

  const card = (title, ...kids) => el('section', { class: 'lab-card ss-card' }, el('h2', { class: 'section-head' }, title), ...kids);

  /* ---------- the fight (bestiary.js's tracker, run from here) ----------
     While a fight is running in this browser, its turn order sits at the top of the screen: Next turn, damage and
     healing, statuses, and whether the table screen and the players follow it. Every step goes through the tracker's
     own code, so the full tracker, the table screen and the players' live sheets stay in step. */
  const amt = new Map();   // combatant → the number typed in its box
  let stPick = '';
  function fightCard() {
    const F = H.fight && H.fight();
    const S = F ? F.state() : null;
    if (!S) return null;
    const STAT = ((H.statuses && H.statuses()) || {}).statuses || [];
    const sName = id => { const x = STAT.find(y => y.id === id); return x ? x.name : id; };
    const campName = id => ((camps || []).find(c => c.id === id) || {}).name || 'another campaign';
    const act = async p => { await p; render(); };
    const rows = S.list.map(x => {
      const pct = x.max ? Math.max(0, Math.min(100, Math.round((x.hp || 0) / x.max * 100))) : 0;
      const sts = Object.entries(x.statuses || {}).filter(([, n]) => n > 0);
      const n = () => Math.abs(parseInt(amt.get(x.id), 10) || 0);
      return el('li', { class: 'fgt-row' + (x.now ? ' now' : '') + (x.down ? ' down' : ''), 'aria-current': x.now ? 'true' : null },
        el('div', { class: 'fgt-top' },
          el('strong', { class: 'fgt-nm' }, x.name),
          el('span', { class: 'bs-fine' }, x.kind === 'monster' ? 'Creature' : x.kind === 'comp' ? 'Companion' : 'Character'),
          x.now ? el('span', { class: 'fgt-turn' }, 'Their turn') : null,
          x.down ? el('span', { class: 'ss-down' }, 'Down') : null,
          x.hp != null && x.max ? el('span', { class: 'fgt-hp' }, `${x.hp} / ${x.max}${x.temp ? ` +${x.temp}` : ''}`) : null),
        x.hp != null && x.max ? el('span', { class: 'ft-bar ss-bar' + (x.kind === 'monster' ? '' : ' pc'), 'aria-hidden': 'true' }, el('span', { style: `width:${pct}%` })) : null,
        el('div', { class: 'fgt-acts' },
          x.hurtable ? el('span', { class: 'fgt-hurt' },
            el('input', { type: 'number', min: '0', max: '9999', inputmode: 'numeric', class: 'fgt-n', 'aria-label': `Amount for ${x.name}`, value: amt.get(x.id) || '', oninput: e => amt.set(x.id, e.target.value) }),
            el('button', { type: 'button', class: 'mini', onclick: () => { if (n()) { const v = n(); amt.delete(x.id); act(F.hurt(x.id, v)); } } }, 'Hurt'),
            el('button', { type: 'button', class: 'mini', onclick: () => { if (n()) { const v = n(); amt.delete(x.id); act(F.hurt(x.id, -v)); } } }, 'Heal')) : null,
          ...sts.map(([id, k]) => el('span', { class: 'chip fgt-st' }, k > 1 ? `${sName(id)} ×${k}` : sName(id),
            el('button', { type: 'button', class: 'fgt-x', 'aria-label': `Take one ${sName(id)} off ${x.name}`, onclick: () => { F.status(x.id, id, -1); render(); } }, '−'))),
          x.statusable && STAT.length ? el('select', { class: 'select fgt-add', 'aria-label': `Add a status to ${x.name}`, onchange: e => { const v = e.target.value; e.target.value = ''; if (v) { F.status(x.id, v, 1); render(); } } },
            el('option', { value: '' }, 'Add a status…'), ...STAT.map(t => el('option', { value: t.id }, t.name))) : null));
    });
    return el('section', { class: 'lab-card ss-card fgt', 'aria-label': 'The fight' },
      el('div', { class: 'fgt-head' },
        el('h2', { class: 'section-head' }, S.started ? `The fight · Round ${S.round}` : 'The fight · not started'),
        el('p', { class: 'fgt-who' }, S.cur ? `Now: ${S.cur.name}` : 'Roll initiative, then start', S.next && S.started ? ` · Next: ${S.next.name}` : ''),
        el('button', { type: 'button', class: 'btn small primary', onclick: () => act(F.next()) }, S.started ? 'Next turn' : 'Start the fight')),
      el('ol', { class: 'fgt-list' }, ...rows),
      el('div', { class: 'fgt-foot' },
        S.share ? el('span', { class: 'bs-fine' }, S.share === campId ? 'The table screen and the players follow this fight.' : `The players of ${campName(S.share)} follow this fight.`)
          : el('span', { class: 'bs-fine' }, 'Only you see this fight.'),
        S.share !== campId ? el('button', { type: 'button', class: 'mini', onclick: () => F.share(campId) }, 'Show it at the table') : el('button', { type: 'button', class: 'mini', onclick: () => F.share('') }, 'Hide it from the table'),
        el('button', { type: 'button', class: 'linkbtn', onclick: () => go({ tab: 'fight', mon: '' }, true) }, 'Open the full tracker')));
  }

  function renderList(box) {
    document.title = 'Session · Player’s Handbook';
    if (!sb()) { box.replaceChildren(el('div', { class: 'empty' }, 'Sign in first.')); return; }
    if (!camps) { loadCamps(); box.replaceChildren(el('div', { class: 'empty' }, 'Opening your campaigns…')); return; }
    const head = el('div', { class: 'lab-head ss-head' },
      el('h1', { class: 'lab-title' }, 'Session screen'),
      camps.length ? el('label', { class: 'ss-camp' }, el('span', { class: 'k' }, 'Campaign'),
        el('select', { class: 'select', onchange: e => pickCamp(e.target.value) }, ...camps.map(c => el('option', { value: c.id, selected: c.id === campId }, c.name)))) : null,
      plan ? el('span', { class: 'bs-fine ss-saved', role: 'status' }, saveLabel()) : null);
    if (campErr) { box.replaceChildren(head, el('div', { class: 'empty' }, campErr)); return; }
    if (!camps.length) { box.replaceChildren(head, el('div', { class: 'empty' }, el('strong', {}, 'No campaigns yet'), 'Create one on the Notes tab, then come back.'), backupCard()); return; }
    if (!chars) loadChars();
    if (planFor !== campId && !planBusy && !planErr) loadPlan();
    if (planErr) {
      box.replaceChildren(head, el('div', { class: 'empty' }, el('strong', {}, planErr === 'missing' ? 'The session screen isn’t set up yet' : 'Couldn’t open the plan'),
        planErr === 'missing' ? 'Run the latest supabase/setup.sql in the Supabase SQL editor, then reload.' : planErr,
        el('div', {}, el('button', { class: 'mini', onclick: () => { planErr = ''; render(); } }, 'Try again'))));
      return;
    }
    if (!plan) { box.replaceChildren(head, el('div', { class: 'empty' }, 'Opening tonight’s plan…')); return; }
    // handouts, the next session's dates and contracts (table.js); what they do goes into tonight's recap
    const T = H.Table ? H.Table.dmCards(campId, (kind, text) => { if (plan) { logEvent(kind, text); changed(); } }) : null;
    box.replaceChildren(el('div', { class: 'lab ss' }, head,
      el('p', { class: 'd-note ss-intro' }, 'Only you see this page. Everything on it saves as you go.'),
      backupNudge(),
      fightCard(),
      msg ? el('p', { class: 'notes-msg' + (/^(Done|Revealed|Hidden|Saved|Posted|\d|.*paid into|.*in the party stash)/.test(msg) ? ' ok' : ''), role: 'status' }, msg) : null,
      el('div', { class: 'lab-cols' },
        el('div', { class: 'lab-col' }, partyCard(), prepCard(), H.Comp ? H.Comp.dmQueue() : null, T ? T.downtime : null, encountersCard(), T ? T.contracts : null, recapCard(), H.moment && H.moment() ? card('Moment of the night', H.moment().dmCard(campId, plan)) : null, ...(H.more && H.more() ? H.more().sessionCards(campId, plan, 1, card) : []), T ? T.next : null, rulesCard(), discordCard()),
        el('div', { class: 'lab-col' }, H.Dice ? card('Table dice', H.Dice.panel({ campaign: campId, dm: true, key: 'dm|' + campId, title: '' })) : null, T ? T.handouts : null, ...(H.more && H.more() ? H.more().sessionCards(campId, plan, 2, card) : []), revealCard(), lootCard(), rollsCard(), diceCard(), notesCard(), backupCard()))));
  }

  return { renderList, parseCoin };
};
