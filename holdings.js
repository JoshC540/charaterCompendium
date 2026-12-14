/* Holdings (Party → Holdings): a keep, ship, shop, temple or guildhall the party owns.
   - The catalogue is content/holdings.json: each kind's price, base income and upgrades (cost, what it does, any
     income), staff roles with weekly wages, and a d20 event table. It's marked Draft until Josh signs it off.
   - The DM grants a holding or sells it to the party (holding_make: the price comes out of the party purse), sets the
     staff, builds upgrades (holding_build: paid from the party purse), rolls an event and hides or deletes a holding.
   - Every Cemesday the income less wages goes into the party purse, settled from the DM's browser when this page
     opens or the calendar moves (holding_money, like the market's restocks); a purse that can't cover a loss is logged.
   - Players see the campaign's holdings the DM hasn't hidden, with the log, and ask for an upgrade (holding_ask).
   Tables: holdings, holding_log, holding_asks (setup.sql). */
window.HandbookHoldings = function (H) {
  'use strict';
  const { el, go, render, Notes, Calendar, Atlas, Standing } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missing = e => /holdings|holding_log|holding_asks|does not exist|schema cache|could not find the function/i.test(String((e && e.message) || e || ''));
  const SETUP = 'Run the latest supabase/setup.sql to switch on holdings.';
  const GP = 10000;   // cp in a gp
  const fmt = cp => {
    const n = Math.abs(Math.round(Number(cp) || 0));
    const out = [[Math.floor(n / 1000000), 'pp'], [Math.floor(n % 1000000 / 10000), 'gp'], [Math.floor(n % 10000 / 100), 'sp'], [n % 100, 'cp']]
      .filter(([v]) => v).map(([v, k]) => `${v.toLocaleString()} ${k}`);
    return (cp < 0 ? '−' : '') + (out.join(' ') || '0 gp');
  };
  // catalogue numbers stay in gp (as content/holdings.json writes them), with sp for any fraction
  const gp = n => { n = Number(n) || 0; const w = Math.trunc(n), f = Math.round(Math.abs(n - w) * 100); return (n < 0 ? '−' : '') + (w || !f ? `${Math.abs(w).toLocaleString()} gp` : '') + (f ? `${w ? ' ' : ''}${f} sp` : ''); };

  /* ---------- the catalogue ---------- */
  let CAT = null, catP = null, catErr = '';
  function loadCat() {
    if (!catP) catP = fetch('content/holdings.json').then(r => { if (!r.ok) throw new Error('content/holdings.json is missing'); return r.json(); })
      .then(j => { CAT = { draft: !!j.draft, kinds: j.kinds || [], staff: j.staff || [], events: j.events || [], quality: j.quality || [], morale: j.morale || [], company: j.company || {}, titles: j.titles || [], tithe: Number(j.tithe) || 0 }; render(); })
      .catch(e => { catErr = String(e.message || e); CAT = { draft: false, kinds: [], staff: [], events: [], quality: [], morale: [], company: {}, titles: [], tithe: 0 }; render(); });
    return catP;
  }
  const kindOf = k => (CAT && CAT.kinds.find(x => x.key === k)) || { key: k, name: k, price: 0, income: 0, about: '', upgrades: [] };
  const upOf = (h, key) => kindOf(h.kind).upgrades.find(u => u.key === key) || { key, name: key, cost: 0, does: '' };
  const built = h => Array.isArray(h.upgrades) ? h.upgrades : [];
  const X = h => (h && h.extra && typeof h.extra === 'object' ? h.extra : {});
  // a mercenary company's quality (Green … Elite) and morale (Broken … Loyal)
  const qualityOf = h => { const Q = (CAT && CAT.quality) || []; return Q[Math.max(0, Math.min(Q.length - 1, Number(X(h).quality) || 0))] || { name: '', mult: 1, bonus: 0 }; };
  const moraleOf = h => { const n = X(h).morale; return n == null ? 2 : Math.max(0, Math.min(((CAT && CAT.morale) || []).length - 1, Number(n) || 0)); };
  // a title's rank (Lord of a manor … Count)
  const titleOf = h => { const T = (CAT && CAT.titles) || []; return T[Math.max(0, Math.min(T.length - 1, Number(X(h).title) || 0))] || { name: '', income: 0 }; };
  // a week's numbers for a holding, in gp: a title adds its taxes and pays the liege a tithe; a company's troops cost more by quality
  // a week's money; a kind with seasons also earns its harvest, but only in weeks of those seasons (inSeason)
  function week(h, inSeason) {
    const k = kindOf(h.kind), ups = built(h).map(u => upOf(h, u));
    let income = (Number(k.income) || 0) + ups.reduce((a, u) => a + (Number(u.income) || 0), 0);
    if (k.special === 'title') income += Number(titleOf(h).income) || 0;
    const harvest = k.seasons ? (Number(k.harvest) || 0) + ups.reduce((a, u) => a + (Number(u.harvest) || 0), 0) : 0;
    const mult = k.special === 'company' ? Number(qualityOf(h).mult) || 1 : 1;
    const wages = Object.entries(h.staff || {}).reduce((a, [r, n]) => { const s = ((CAT && CAT.staff) || []).find(x => x.key === r) || {}; return a + (Number(s.wage) || 0) * (s.troop ? mult : 1) * (Number(n) || 0); }, 0);
    const tithe = k.special === 'title' ? Math.round(income * ((CAT && CAT.tithe) || 0)) / 100 : 0;
    const got = income + (inSeason ? harvest : 0);
    return { income, harvest, wages, tithe, net: got - wages - tithe };
  }
  // is a holding in its earning season on this day? (always, for a kind without seasons or with an upgrade that fruits all year)
  function inSeasonOn(h, day) {
    const k = kindOf(h.kind);
    if (!k.seasons) return true;
    if (built(h).some(u => upOf(h, u).allSeasons)) return true;
    const p = Calendar && Calendar.parts ? Calendar.parts(day) : null;
    return !!p && k.seasons.includes(p.s);
  }
  const saveExtra = (id, h, patch) => call(() => sb().from('holdings').update({ extra: { ...X(h), ...patch }, updated_at: new Date().toISOString() }).eq('id', h.id), null, id);

  /* ---------- loading ---------- */
  const C = {};   // campaign id → { rows, log, asks, at, busy, missing, err }
  async function load(id, force) {
    if (!id || !sb() || !user()) return;
    const c = C[id] || (C[id] = {});
    if (c.busy || (c.at && !force && Date.now() - c.at < 20000)) return;
    c.busy = true;
    const [h, l, a] = await Promise.all([
      sb().from('holdings').select('*').eq('campaign_id', id).order('created_at', { ascending: true }),
      sb().from('holding_log').select('*').eq('campaign_id', id).order('id', { ascending: false }).limit(120),
      sb().from('holding_asks').select('*').eq('campaign_id', id).order('created_at', { ascending: false }).limit(60),
    ]);
    c.missing = !!(h.error && missing(h.error));
    c.err = h.error && !c.missing ? friendly(h.error) : '';
    c.rows = h.error ? [] : h.data || [];
    c.log = l.error ? [] : l.data || [];
    c.asks = a.error ? [] : a.data || [];
    c.at = Date.now(); c.busy = false;
    // a titled holding names its liege (an Atlas faction) and shows standing with it
    if (c.rows.some(r => kindOf(r.kind).special === 'title') || admin()) {
      if (Atlas && Atlas.api && Atlas.api.rows() === null) await Atlas.api.load();
      if (Standing && Standing.load) await Standing.load(id);
    }
    render();
    settle(id);
  }

  /* ---------- the weekly settling (DM's browser) ---------- */
  let settling = false;
  async function settle(id) {
    const c = C[id];
    if (settling || !admin() || !sb() || !c || !c.rows || !c.rows.length || !CAT) return;
    if (!Calendar) return;
    settling = true;
    let d = Calendar.today(id);
    if (d == null) { try { await Calendar.load(id); } catch (e) { /* no calendar yet */ } d = Calendar.today(id); }
    if (d == null) { settling = false; return; }
    const notes = [];
    try {
      for (const h of c.rows) {
        if (h.paid_day == null || d < h.paid_day) { await sb().from('holdings').update({ paid_day: d }).eq('id', h.id); h.paid_day = d; continue; }
        const weeks = Math.floor(d / 7) - Math.floor(h.paid_day / 7);   // Cemesdays passed (day 0 is a Cemesday)
        if (weeks <= 0) continue;
        // each Cemesday passed, in or out of season
        let inS = 0;
        for (let wk = Math.floor(h.paid_day / 7) + 1; wk <= Math.floor(d / 7); wk++) if (inSeasonOn(h, wk * 7)) inS++;
        const w = week(h, false), net = Math.round(w.net * GP) * weeks + Math.round(w.harvest * GP) * inS;
        const what = `${weeks === 1 ? 'A week' : `${weeks} weeks`}: income ${gp(w.income * weeks + w.harvest * inS)}${w.harvest ? ` (${inS} of them harvest weeks)` : ''}, wages ${gp(w.wages * weeks)}`;
        const r = await sb().rpc('holding_money', { hid: h.id, amount: net, what, kind_k: 'income', gday: null, to_day: d });
        if (r.error) { notes.push(`${h.name}: ${friendly(r.error)}`); break; }
        h.paid_day = d;
        if (r.data === 'short') {
          notes.push(`${h.name} couldn’t pay its wages: the party purse is short`);
          if (kindOf(h.kind).special === 'company') notes.push(await unpaid(h));
        }
        else if (r.data === 'paid' && net) notes.push(`${h.name}: ${net > 0 ? '+' : ''}${fmt(net)} to the party purse`);
      }
      if (notes.length) { say(notes.join('. ') + '.', !notes.some(n => /short|couldn/.test(n))); await load(id, true); }
    } finally { settling = false; }
  }
  // a company's wages went unpaid: morale drops a step (not below Shaken with a chaplain); at Broken, a quarter desert
  async function unpaid(h) {
    const floor = built(h).includes('chaplain') ? 1 : 0;
    const m = Math.max(floor, moraleOf(h) - 1), M = (CAT && CAT.morale) || [];
    if (m > 0 || floor) { await sb().from('holdings').update({ extra: { ...X(h), morale: m } }).eq('id', h.id); return `${h.name}’s morale falls to ${M[m] || m}`; }
    const st = {}; for (const [r, n] of Object.entries(h.staff || {})) { const left = Number(n) - Math.ceil(Number(n) / 4); if (left > 0) st[r] = left; }
    await sb().from('holdings').update({ staff: st, extra: { ...X(h), morale: 1 } }).eq('id', h.id);
    await sb().rpc('holding_money', { hid: h.id, amount: 0, what: 'Unpaid and broken, a quarter of the company deserted', kind_k: 'event', gday: null, to_day: null });
    return `a quarter of ${h.name} deserted`;
  }
  window.addEventListener('hb-calendar', e => { const c = e.detail && e.detail.campaign; if (c && C[c]) settle(c); });

  /* ---------- actions ---------- */
  let msg = '', msgOk = false, busy = false, lastShown = 0;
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
  const today = id => (Calendar ? Calendar.today(id) : null);

  // the d20 event table, with the upgrades that change it (walls re-roll 1 to 3 once; a strongroom stops thefts)
  function rollEvent(h) {
    const k0 = kindOf(h.kind);
    if (k0.noEvents) return { holding: h.id, roll: 0, name: 'Nothing happens', text: 'Nothing reaches a hidden sanctum.', cp: 0 };
    const T = ((CAT && CAT.events) || []).map(e => (k0.events || []).find(x => x.roll === e.roll) || e);
    if (!T.length) return null;
    const ups = built(h).map(u => upOf(h, u));
    const d20 = () => 1 + Math.floor(Math.random() * 20);
    let n = d20(), note = '';
    const re = ups.find(u => u.reroll || u.key === 'walls');
    if (n <= 3 && re) { const m = d20(); note = `Rolled ${n}; ${re.name} gave a re-roll: ${m}. `; n = m; }
    for (const u of ups) if (u.remap && u.remap[String(n)] != null) { note += `${u.name}: a ${n} counts as a ${u.remap[String(n)]}. `; n = Number(u.remap[String(n)]); }
    const e = T.find(x => x.roll === n) || { roll: n, name: 'A quiet week', text: 'Nothing out of the ordinary.' };
    const w = week(h), k = kindOf(h.kind);
    let cp = 0;
    if (e.gp) cp = Math.round(e.gp * GP);
    if (e.costPct) cp = -Math.round((Number(k.price) || 0) * GP * e.costPct / 100);
    if (e.weeks) cp = Math.round((k.special === 'title' ? w.income - w.tithe : (k.seasons ? w.income + w.harvest : w.income)) * GP * e.weeks);
    if (e.theft && (built(h).includes('vault') || built(h).includes('vaultg'))) { cp = 0; note += 'The strongroom held: nothing was taken. '; }
    const can = ups.find(u => (u.cancels || []).includes(n)), half = ups.find(u => (u.halves || []).includes(n));
    if (cp < 0 && can) { cp = 0; note += `${can.name}: it costs nothing. `; }
    else if (cp < 0 && half) { cp = Math.round(cp / 2); note += `${half.name}: it costs half. `; }
    return { holding: h.id, roll: n, name: e.name, text: note + e.text, cp };
  }

  /* ---------- the page ---------- */
  const ev = {};          // holding id → the last event rolled, until it's logged or dismissed
  const form = { kind: '', name: '', sell: false, price: '' };
  const askNote = {}, addStaff = {};   // holding id → a staff role just picked to add
  let edit = null;        // { id, name, notes }
  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Holdings · Player’s Handbook';
    if (!ctx.gate(box, 'Holdings', 'The keeps, ships, inns, towers and other places your party owns. Sign in to see them.')) return;
    if (!CAT) { loadCat(); box.replaceChildren(el('div', { class: 'empty' }, 'Opening the holdings…')); return; }
    const id = ctx.campId();
    const back = Date.now() - lastShown > 3000;
    lastShown = Date.now();
    if (!C[id] || !C[id].at) { load(id); box.replaceChildren(el('div', { class: 'empty' }, 'Opening the holdings…')); return; }
    load(id, back);
    if (Calendar) Calendar.load(id);
    settle(id);
    const c = C[id], dm = admin();
    const rows = c.rows || [];
    box.replaceChildren(el('div', { class: 'tb-list hd' },
      el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'Holdings'), ctx.campSel()),
      dm && CAT.draft ? el('p', { class: 'hd-draft' }, el('strong', {}, 'Draft: '), 'prices, income, wages and the event table come from content/holdings.json and wait for your sign-off. Change the numbers there, then set "draft" to false.') : null,
      catErr ? el('p', { class: 'notes-msg' }, catErr) : null,
      c.missing ? el('p', { class: 'notes-msg' }, dm ? SETUP : 'Your DM hasn’t switched this on yet.') : null,
      c.err ? el('p', { class: 'notes-msg' }, c.err) : null,
      msg ? el('p', { class: 'notes-msg' + (msgOk ? ' ok' : ''), role: 'status' }, msg) : null,
      c.missing ? null : el('p', { class: 'd-note' }, dm
        ? 'What the party owns. Every Cemesday the income less wages goes into the party purse by itself. Players see each holding you haven’t hidden and can ask for upgrades; roll an event once each downtime break.'
        : 'What your party owns. Every Cemesday its income less wages goes into the party purse. Ask your DM for an upgrade below.'),
      c.missing ? null : rows.length ? el('div', { class: 'hd-list' }, ...rows.map(h => card(id, c, h)))
        : el('div', { class: 'empty' }, el('strong', {}, 'No holdings yet'), dm ? 'Grant the party one, or sell them one, below.' : 'When your party gains a keep, a ship, an inn or the like, it shows here.'),
      dm && !c.missing ? newForm(id) : null));
  }

  function card(id, c, h) {
    const dm = admin(), k = kindOf(h.kind), td = today(id), inS = td == null ? false : inSeasonOn(h, td), w = week(h, inS), have = built(h);
    const seasonNames = k.seasons ? k.seasons.map(i => ['spring', 'summer', 'autumn', 'winter'][i]).join(' and ') : '';
    const asks = (c.asks || []).filter(a => a.holding_id === h.id);
    const open = asks.filter(a => a.status === 'asked');
    const log = (c.log || []).filter(l => l.holding_id === h.id).slice(0, 8);
    const avail = k.upgrades.filter(u => !have.includes(u.key));
    const e = ev[h.id];
    const isEdit = edit && edit.id === h.id;
    return el('section', { class: 'hd-card' + (h.hidden ? ' hidden-h' : ''), 'aria-label': h.name },
      el('div', { class: 'hd-top' },
        isEdit ? el('input', { type: 'text', class: 'input', maxlength: '80', 'aria-label': 'Name', value: edit.name, oninput: x => { edit.name = x.target.value; } })
          : el('h2', { class: 'hd-name' }, h.name),
        el('span', { class: 'hd-kind' }, k.name), h.hidden ? el('span', { class: 'hd-tag' }, 'Hidden from players') : null),
      k.about ? el('p', { class: 'hd-about' }, k.about) : null,
      isEdit ? el('textarea', { class: 'input', rows: '3', maxlength: '2000', 'aria-label': 'Notes', placeholder: 'Notes: where it is, who runs it…', oninput: x => { edit.notes = x.target.value; } }, edit.notes)
        : h.notes ? el('p', { class: 'hd-notes' }, h.notes) : null,
      isEdit ? el('div', { class: 'hd-row' },
        el('button', { class: 'btn small primary', disabled: busy, onclick: () => call(() => sb().from('holdings').update({ name: edit.name.trim().slice(0, 80) || h.name, notes: edit.notes.trim().slice(0, 2000) || null, updated_at: new Date().toISOString() }).eq('id', h.id), 'Saved.', id).then(() => { edit = null; render(); }) }, 'Save'),
        el('button', { class: 'btn small ghost', onclick: () => { edit = null; render(); } }, 'Cancel')) : null,
      k.special === 'company' ? companyBox(id, h) : k.special === 'title' ? titleBox(id, h) : k.special === 'sanctum' ? sanctumBox(id, h) : null,
      // the week's money
      el('dl', { class: 'hd-week' + (w.tithe ? ' four' : '') },
        el('div', {}, el('dt', {}, k.seasons ? (inS ? 'Income this week (harvest)' : 'Income this week') : 'Income a week'), el('dd', {}, gp(w.income + (inS ? w.harvest : 0)))),
        el('div', {}, el('dt', {}, 'Wages a week'), el('dd', {}, gp(w.wages))),
        w.tithe ? el('div', {}, el('dt', {}, 'To the liege'), el('dd', {}, gp(w.tithe))) : null,
        el('div', { class: w.net < 0 ? 'neg' : 'pos' }, el('dt', {}, 'To the party purse'), el('dd', {}, (w.net > 0 ? '+' : '') + gp(w.net)))),
      k.seasons ? el('p', { class: 'bs-fine' }, built(h).some(u => upOf(h, u).allSeasons) ? `Every week is a harvest week: +${gp(w.harvest)} on top of the income.` : `Harvest: +${gp(w.harvest)} a week in ${seasonNames}, on top of the income. ${inS ? 'It’s harvest time now.' : 'Not harvest time now.'}`) : null,
      // staff
      el('h3', { class: 'hd-h' }, 'Staff'),
      dm ? el('div', { class: 'hd-staff' }, ...((CAT && CAT.staff) || []).filter(s => Number((h.staff || {})[s.key]) > 0 || addStaff[h.id] === s.key).map(s => el('label', { class: 'hd-st' },
        el('span', {}, s.name, el('span', { class: 'bs-fine' }, ` ${gp(s.wage)} a week`)),
        el('input', { type: 'number', class: 'input num', min: '0', max: '999', value: String(Number((h.staff || {})[s.key]) || 0), 'aria-label': `${s.name}s`,
          onchange: x => { const n = Math.max(0, Math.min(999, parseInt(x.target.value, 10) || 0)); const st = { ...(h.staff || {}) }; if (n) st[s.key] = n; else delete st[s.key]; call(() => sb().from('holdings').update({ staff: st, updated_at: new Date().toISOString() }).eq('id', h.id), null, id); } }))))
        : null,
      dm ? el('label', { class: 'hd-st hd-addst' }, el('span', { class: 'k' }, 'Add staff'),
        el('select', { class: 'select', onchange: x => { addStaff[h.id] = x.target.value; render(); } },
          el('option', { value: '', selected: true }, 'Choose a role…'),
          ...((CAT && CAT.staff) || []).filter(s => !(Number((h.staff || {})[s.key]) > 0) && addStaff[h.id] !== s.key).map(s => el('option', { value: s.key }, `${s.name} (${gp(s.wage)} a week)`))))
        : (Object.keys(h.staff || {}).length ? el('p', {}, Object.entries(h.staff).map(([r, n]) => `${n} × ${(((CAT && CAT.staff) || []).find(s => s.key === r) || { name: r }).name}`).join(', ')) : el('p', { class: 'bs-fine' }, 'No staff yet.')),
      // upgrades
      el('h3', { class: 'hd-h' }, 'Upgrades'),
      have.length ? el('ul', { class: 'hd-ups' }, ...have.map(key => { const u = upOf(h, key); return el('li', { class: 'built' },
        el('strong', {}, u.name), u.does ? el('span', {}, ` · ${u.does}`) : null,
        dm ? el('button', { class: 'mini', disabled: busy, onclick: () => { if (confirm(`Take ${u.name} off ${h.name}? Nothing comes back.`)) call(() => sb().rpc('holding_unbuild', { hid: h.id, up: key }), `${u.name} taken off.`, id); } }, 'Take off') : null); }))
        : el('p', { class: 'bs-fine' }, 'None built yet.'),
      avail.length ? el('details', { class: 'hd-avail' },
        el('summary', {}, `${dm ? 'Build an upgrade' : 'Ask for an upgrade'} (${avail.length} more)`),
        el('ul', { class: 'hd-ups' }, ...avail.map(u => {
          const asked = open.find(a => a.upgrade === u.key);
          return el('li', {},
            el('strong', {}, u.name), el('span', { class: 'hd-cost' }, ` ${gp(u.cost)}`), u.income ? el('span', { class: 'bs-fine' }, ` · +${gp(u.income)} a week`) : null, u.harvest ? el('span', { class: 'bs-fine' }, ` · +${gp(u.harvest)} a harvest week`) : null,
            u.does ? el('div', { class: 'bs-fine' }, u.does) : null,
            dm ? el('button', { class: 'mini', disabled: busy, onclick: () => call(() => sb().rpc('holding_build', { hid: h.id, up: u.key, nm: u.name, cost_cp: Math.round(u.cost * GP), aid: asked ? asked.id : null, gday: today(id) }), `Built ${u.name}: ${gp(u.cost)} from the party purse.`, id) }, `Build (${gp(u.cost)} from the party purse)`)
              : asked ? el('span', { class: 'hd-tag' }, 'Asked for: waiting for your DM')
              : el('span', { class: 'hd-ask' },
                el('input', { type: 'text', class: 'input', maxlength: '400', placeholder: 'Why (optional)', 'aria-label': `Why ${u.name}`, value: askNote[h.id + u.key] || '', oninput: x => { askNote[h.id + u.key] = x.target.value; } }),
                el('button', { class: 'mini', disabled: busy, onclick: () => call(() => sb().rpc('holding_ask', { hid: h.id, up: u.key, note: askNote[h.id + u.key] || null }), `Asked your DM for ${u.name}.`, id) }, 'Ask for it')));
        }))) : null,
      // asks still open
      open.length ? el('div', { class: 'hd-asks' }, el('h3', { class: 'hd-h' }, 'Asked for'),
        el('ul', {}, ...open.map(a => { const u = upOf(h, a.upgrade); return el('li', {},
          el('strong', {}, u.name), ` · ${gp(u.cost)}`, a.note ? el('span', { class: 'bs-fine' }, ` · “${a.note}”`) : null,
          dm ? el('button', { class: 'mini', disabled: busy, onclick: () => call(() => sb().rpc('holding_build', { hid: h.id, up: u.key, nm: u.name, cost_cp: Math.round(u.cost * GP), aid: a.id, gday: today(id) }), `Built ${u.name}.`, id) }, 'Build it') : null,
          dm ? el('button', { class: 'mini', disabled: busy, onclick: () => call(() => sb().rpc('holding_decline', { aid: a.id, note: null }), 'Turned down.', id) }, 'Turn down') : null,
          !dm && a.asked_by === (user() || {}).id ? el('button', { class: 'mini', disabled: busy, onclick: () => call(() => sb().rpc('holding_withdraw', { aid: a.id }), 'Withdrawn.', id) }, 'Withdraw') : null); }))) : null,
      // the DM's event roll
      dm ? el('div', { class: 'hd-event' },
        e ? el('div', { class: 'hd-evbox', role: 'status' },
          el('strong', {}, `d20: ${e.roll} · ${e.name}`), el('p', {}, e.text), e.cp ? el('p', { class: e.cp < 0 ? 'neg' : 'pos' }, `${e.cp > 0 ? '+' : ''}${fmt(e.cp)} to the party purse`) : null,
          el('div', { class: 'hd-row' },
            el('button', { class: 'btn small primary', disabled: busy, onclick: () => call(() => sb().rpc('holding_money', { hid: h.id, amount: e.cp, what: `${e.name}: ${e.text}`.slice(0, 380), kind_k: 'event', gday: today(id), to_day: null }), e.cp ? 'Logged, and the party purse changed.' : 'Logged.', id).then(r => { if (r) delete ev[h.id]; if (r && r.data === 'short') say('Logged, but the party purse couldn’t cover it.'); render(); }) }, e.cp ? 'Apply and log it' : 'Log it'),
            el('button', { class: 'btn small', disabled: busy, onclick: () => call(() => sb().from('handouts').insert({ campaign_id: id, title: `${h.name}: ${e.name}`.slice(0, 120), body: e.text, shown: true, shown_at: new Date().toISOString() }), 'Shown to the players as a handout.') }, 'Show the players'),
            el('button', { class: 'btn small ghost', onclick: () => { delete ev[h.id]; render(); } }, 'Dismiss')))
          : k.noEvents ? el('p', { class: 'bs-fine' }, 'No events: nothing reaches a hidden sanctum.') : el('button', { class: 'btn small', onclick: () => { ev[h.id] = rollEvent(h); render(); } }, 'Roll an event')) : null,
      // the log
      log.length ? el('details', { class: 'hd-log' }, el('summary', {}, 'Log'),
        el('ul', {}, ...log.map(l => el('li', { class: 'k-' + l.kind },
          l.game_day != null && Calendar ? el('span', { class: 'bs-fine' }, `${Calendar.short ? Calendar.short(l.game_day) : l.game_day} · `) : null,
          l.text, l.amount_cp ? el('span', { class: Number(l.amount_cp) < 0 ? 'neg' : 'pos' }, ` ${Number(l.amount_cp) > 0 ? '+' : ''}${fmt(l.amount_cp)}`) : null)))) : null,
      dm ? el('div', { class: 'hd-row hd-dm' },
        isEdit ? null : el('button', { class: 'mini', onclick: () => { edit = { id: h.id, name: h.name, notes: h.notes || '' }; render(); } }, 'Rename or add notes'),
        el('button', { class: 'mini', disabled: busy, onclick: () => call(() => sb().from('holdings').update({ hidden: !h.hidden }).eq('id', h.id), h.hidden ? 'Players can see it now.' : 'Hidden from the players.', id) }, h.hidden ? 'Show to players' : 'Hide from players'),
        el('button', { class: 'mini', disabled: busy, onclick: () => { if (confirm(`Delete ${h.name} and its log? Nothing comes back to the purse.`)) call(() => sb().from('holdings').delete().eq('id', h.id), 'Deleted.', id); } }, 'Delete')) : null);
  }

  /* ---------- the kinds with rules of their own ---------- */
  // a mercenary company: quality, morale, and taking a contract on its own
  const contracts = {};   // campaign id → open contracts (DM), loaded when a company card shows
  const run = {};         // holding id → { contract, roll, bonus, target, win }
  async function loadContracts(id) {
    if (contracts[id] || !sb()) return;
    contracts[id] = [];
    const r = await sb().from('contracts').select('id, title, tier, reward_cp, status').eq('campaign_id', id).eq('status', 'open').order('created_at', { ascending: true });
    contracts[id] = r.error ? [] : r.data || [];
    render();
  }
  const bonusOf = h => (Number(qualityOf(h).bonus) || 0) + ['scouts', 'armour', 'weapons'].filter(u => built(h).includes(u)).length + (built(h).includes('elite') ? 2 : 0);
  const targetOf = t => { const C0 = (CAT && CAT.company) || {}; return Number((C0.targets || {})[String(t)]) || Number(C0.otherTarget) || 14; };
  function companyBox(id, h) {
    const dm = admin(), Q = (CAT && CAT.quality) || [], M = (CAT && CAT.morale) || [], q = Number(X(h).quality) || 0, m = moraleOf(h);
    const troops = Object.entries(h.staff || {}).filter(([r]) => (((CAT && CAT.staff) || []).find(s => s.key === r) || {}).troop).reduce((a, [, n]) => a + (Number(n) || 0), 0);
    if (dm) loadContracts(id);
    const R = run[h.id], C0 = (CAT && CAT.company) || {}, cut = built(h).includes('paymaster') ? 15 : Number(C0.cut) || 20, loss = built(h).includes('healers') ? 8 : 4;
    const open = (contracts[id] || []);
    return el('div', { class: 'hd-special' },
      el('div', { class: 'hd-row' },
        dm ? el('label', { class: 'hd-f sm' }, el('span', { class: 'k' }, 'Quality'), el('select', { class: 'select', onchange: x => saveExtra(id, h, { quality: +x.target.value }) },
          ...Q.map((x, i) => el('option', { value: String(i), selected: i === q }, `${x.name} (wages ×${x.mult}, +${x.bonus})`)))) : el('p', {}, el('strong', {}, 'Quality: '), `${qualityOf(h).name} (+${qualityOf(h).bonus})`),
        el('p', { class: 'hd-morale m' + m }, el('strong', {}, 'Morale: '), M[m] || String(m),
          dm ? el('button', { class: 'mini', 'aria-label': 'Morale down', disabled: busy || m <= 0, onclick: () => saveExtra(id, h, { morale: m - 1 }) }, '−') : null,
          dm ? el('button', { class: 'mini', 'aria-label': 'Morale up', disabled: busy || m >= M.length - 1, onclick: () => saveExtra(id, h, { morale: m + 1 }) }, '+') : null),
        el('p', {}, el('strong', {}, 'Troops: '), String(troops))),
      el('p', { class: 'bs-fine' }, `Unpaid wages drop morale a step; at ${M[0] || 'the bottom'} a quarter desert. On a contract of its own the company rolls d20 + ${bonusOf(h)} against the contract’s target: a success pays the reward less a ${cut}% cut, a failure loses ${loss === 4 ? 'a quarter' : 'an eighth'} of the troops. In a fight, call it in as an ally.`),
      dm ? (R ? el('div', { class: 'hd-evbox', role: 'status' },
          el('strong', {}, `${R.title}: d20 ${R.roll} + ${R.bonus} = ${R.roll + R.bonus} against ${R.target}. ${R.win ? 'Success.' : 'Failure.'}`),
          el('p', {}, R.win ? `+${fmt(R.pay)} to the party purse, and the contract is done.` : `The company loses ${loss === 4 ? 'a quarter' : 'an eighth'} of its troops.`),
          el('div', { class: 'hd-row' },
            el('button', { class: 'btn small primary', disabled: busy, onclick: () => applyRun(id, h, R, loss) }, 'Apply it'),
            el('button', { class: 'btn small ghost', onclick: () => { delete run[h.id]; render(); } }, 'Dismiss')))
        : open.length && troops ? el('label', { class: 'hd-f' }, el('span', { class: 'k' }, 'Send it on a contract'),
          el('select', { class: 'select', onchange: x => { const c = open.find(o => o.id === x.target.value); if (!c) return; const roll = 1 + Math.floor(Math.random() * 20), bonus = bonusOf(h), target = targetOf(c.tier);
            run[h.id] = { contract: c.id, title: c.title, roll, bonus, target, win: roll + bonus >= target, pay: Math.round(Number(c.reward_cp) * (100 - cut) / 100) }; render(); } },
            el('option', { value: '', selected: true }, 'Choose an open contract and roll…'),
            ...open.map(c => el('option', { value: c.id }, `${c.title} (target ${targetOf(c.tier)}, ${fmt(c.reward_cp)})`))))
        : el('p', { class: 'bs-fine' }, troops ? 'No open contracts on the board to send it on.' : 'Hire troops (Add staff) to send the company on contracts.')) : null);
  }
  async function applyRun(id, h, R, loss) {
    if (R.win) {
      const r = await call(() => sb().rpc('holding_money', { hid: h.id, amount: R.pay, what: `Took the contract ${R.title} (rolled ${R.roll + R.bonus} against ${R.target})`.slice(0, 380), kind_k: 'event', gday: today(id), to_day: null }), `${h.name} took ${R.title}.`);
      if (r) { await sb().from('contracts').update({ status: 'done' }).eq('id', R.contract); delete contracts[id]; }
    } else {
      const st = {}; for (const [k, n] of Object.entries(h.staff || {})) { const t = (((CAT && CAT.staff) || []).find(s => s.key === k) || {}).troop; const left = t ? Number(n) - Math.ceil(Number(n) / loss) : Number(n); if (left > 0) st[k] = left; }
      const r = await call(() => sb().from('holdings').update({ staff: st }).eq('id', h.id), `${h.name} failed ${R.title} and lost troops.`);
      if (r) await sb().rpc('holding_money', { hid: h.id, amount: 0, what: `Failed the contract ${R.title} (rolled ${R.roll + R.bonus} against ${R.target}) and lost troops`.slice(0, 380), kind_k: 'event', gday: today(id), to_day: null });
    }
    delete run[h.id];
    await load(id, true);
  }
  // land and a title: the rank, the liege (a faction) and what standing with them means
  function titleBox(id, h) {
    const dm = admin(), T = (CAT && CAT.titles) || [], t = Number(X(h).title) || 0, liege = X(h).liege || '';
    const F = Standing && Standing.factions ? Standing.factions() : [];
    const lname = liege ? (F.find(f => f.id === liege) || {}).name || 'their liege' : '';
    const st = liege && Standing && Standing.of ? Standing.of(id, liege) : null;
    return el('div', { class: 'hd-special' },
      el('div', { class: 'hd-row' },
        el('p', {}, el('strong', {}, 'Title: '), titleOf(h).name, ` (taxes ${gp(titleOf(h).income)} a week)`,
          dm ? el('button', { class: 'mini', disabled: busy || t <= 0, onclick: () => saveExtra(id, h, { title: t - 1 }) }, 'Lower') : null,
          dm ? el('button', { class: 'mini', disabled: busy || t >= T.length - 1, onclick: () => saveExtra(id, h, { title: t + 1 }) }, 'Raise') : null),
        dm ? el('label', { class: 'hd-f' }, el('span', { class: 'k' }, 'Liege'), el('select', { class: 'select', onchange: x => saveExtra(id, h, { liege: x.target.value || null }) },
          el('option', { value: '', selected: !liege }, 'Choose the faction that granted it…'), ...F.map(f => el('option', { value: f.id, selected: f.id === liege }, f.name))))
          : lname ? el('p', {}, el('strong', {}, 'Liege: '), lname) : null),
      st != null && st <= -2 ? el('p', { class: 'hd-risk', role: 'alert' }, `Title at risk: standing with ${lname} is ${Standing.label ? Standing.label(st) : st}.${dm ? ' What happens is your call.' : ''}`) : null,
      el('p', { class: 'bs-fine' }, `Taxes come in each week; the liege takes ${(CAT && CAT.tithe) || 0}% and can call a levy as an event. If standing with the liege falls to −2 or below, the title is at risk.`));
  }
  // a hidden sanctum: how it's entered
  const sKey = {};
  function sanctumBox(id, h) {
    const dm = admin(), key = X(h).access || '';
    return el('div', { class: 'hd-special' },
      dm ? el('div', { class: 'hd-row' }, el('label', { class: 'hd-f' }, el('span', { class: 'k' }, 'The key or phrase'),
          el('input', { type: 'text', class: 'input', maxlength: '200', value: sKey[h.id] != null ? sKey[h.id] : key, placeholder: 'e.g. a silver key, or the words “Ember and ash”', oninput: x => { sKey[h.id] = x.target.value; } })),
          el('button', { class: 'btn small', disabled: busy, onclick: () => saveExtra(id, h, { access: (sKey[h.id] != null ? sKey[h.id] : key).trim().slice(0, 200) }).then(() => { delete sKey[h.id]; }) }, 'Save'))
        : key ? el('p', {}, el('strong', {}, 'The way in: '), key) : null,
      el('p', { class: 'bs-fine' }, 'Only those who hold the key or speak the phrase can enter, with anyone they bring. No income, no events, and nothing here can be stolen.'));
  }

  function newForm(id) {
    const kinds = (CAT && CAT.kinds) || [];
    if (!kinds.length) return null;
    if (!kinds.some(k => k.key === form.kind)) form.kind = kinds[0].key;
    const k = kindOf(form.kind);
    const price = form.price === '' ? k.price : Math.max(0, Number(form.price) || 0);
    return el('section', { class: 'hd-new' },
      el('h2', { class: 'section-head' }, 'A new holding'),
      el('div', { class: 'hd-row' },
        el('label', { class: 'hd-f' }, el('span', { class: 'k' }, 'Kind'),
          el('select', { class: 'select', onchange: x => { form.kind = x.target.value; form.price = ''; render(); } }, ...kinds.map(x => el('option', { value: x.key, selected: x.key === form.kind }, x.name)))),
        el('label', { class: 'hd-f' }, el('span', { class: 'k' }, 'Name'),
          el('input', { type: 'text', class: 'input', maxlength: '80', value: form.name, placeholder: `e.g. The ${k.name} at Pheronhal`, oninput: x => { form.name = x.target.value; } }))),
      el('p', { class: 'bs-fine' }, k.about, ` Base income ${gp(k.income)} a week.`),
      el('div', { class: 'hd-row' },
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: form.sell, onchange: x => { form.sell = x.target.checked; render(); } }), ' Sell it to the party (paid from the party purse)'),
        form.sell ? el('label', { class: 'hd-f sm' }, el('span', { class: 'k' }, 'Price in gp'),
          el('input', { type: 'number', class: 'input num', min: '0', value: String(price), onchange: x => { form.price = x.target.value; render(); } })) : null),
      el('button', { class: 'btn primary', disabled: busy, onclick: () => {
        if (!form.name.trim()) { say('Name the holding.'); render(); return; }
        call(() => sb().rpc('holding_make', { c: id, kind_k: form.kind, nm: form.name.trim(), price_cp: form.sell ? Math.round(price * GP) : 0, gday: today(id) }),
          form.sell ? `Sold to the party for ${gp(price)}.` : 'Granted to the party.', id).then(r => { if (r) { form.name = ''; form.price = ''; render(); } });
      } }, form.sell ? `Sell it for ${gp(price)}` : 'Grant it to the party'));
  }

  return { page, _test: { week, rollEvent, kindOf } };
};
