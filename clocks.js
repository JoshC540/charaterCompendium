/* Faction clocks (DM → Clocks). Progress clocks for factions, threats and the party's own projects, per campaign: a
   circle of segments that fills as things move. The DM fills them by hand (+1, −1) or sets one to tick by itself every
   so many days as the campaign calendar moves (the database does that: _clocks_tick in supabase/setup.sql). Every
   change is logged, and "What moved" lists the clocks that changed since the DM last looked (seen), on this page and
   on the Session screen. What happens when a clock fills is the DM's alone; players see only the clocks the DM shows,
   on the Standing page, through clocks_shown. Table faction_clocks. */
window.HandbookClocks = function (H) {
  'use strict';
  const { el, Notes, Calendar, Atlas } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const render = () => H.render && H.render();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missingErr = e => /faction_clocks|clocks_shown|does not exist|schema cache/i.test(String((e && e.message) || e || ''));
  const SETUP = 'Run the latest supabase/setup.sql in Supabase first: it adds faction clocks.';
  const KINDS = [['faction', 'Factions'], ['threat', 'Threats'], ['project', 'The party’s projects']];
  const KIND1 = { faction: 'Faction', threat: 'Threat', project: 'Project' };
  const today = camp => (Calendar && Calendar.today ? Calendar.today(camp) : null);
  const dateOf = n => n == null ? '' : Calendar && Calendar.dateText ? Calendar.dateText(n) : `Day ${n}`;

  // the clock face: a circle cut into segments, the filled ones in the kind's colour
  function face(segments, filled, kind, size) {
    const s = size || 56, r = s / 2 - 3, c = s / 2;
    const n = Math.max(2, segments | 0), f = Math.max(0, Math.min(n, filled | 0));
    const pt = a => [c + r * Math.sin(a), c - r * Math.cos(a)].map(v => v.toFixed(2)).join(' ');
    let paths = '';
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * 2 * Math.PI, a1 = ((i + 1) / n) * 2 * Math.PI;
      paths += `<path class="${i < f ? 'on' : 'off'}" d="M ${c} ${c} L ${pt(a0)} A ${r} ${r} 0 0 1 ${pt(a1)} Z"/>`;
    }
    return el('span', { class: `ck-face ${kind || 'faction'}`, role: 'img', 'aria-label': `${f} of ${n} filled`,
      html: `<svg viewBox="0 0 ${s} ${s}" width="${s}" height="${s}" aria-hidden="true">${paths}<circle cx="${c}" cy="${c}" r="${r}" class="rim"/></svg>` });
  }

  const C = {};   // campaign → { at, busy, rows, err }
  async function load(camp, force) {
    if (!camp || !sb() || !user() || !admin()) return;
    const c = C[camp] || (C[camp] = { at: 0, busy: false, rows: null });
    if (c.busy || (c.at && !force && Date.now() - c.at < 30000)) return;
    c.busy = true;
    const r = await sb().from('faction_clocks').select('*').eq('campaign_id', camp).order('sort', { ascending: true }).order('created_at', { ascending: true });
    c.busy = false; c.at = Date.now();
    if (r.error) { c.err = missingErr(r.error) ? SETUP : friendly(r.error); c.rows = []; render(); return; }
    c.err = ''; c.rows = r.data || [];
    render();
  }
  // players (and the DM, on the Standing page): the shown clocks only
  const SHOWN = {};
  async function loadShown(camp) {
    if (!camp || !sb() || !user()) return;
    const c = SHOWN[camp] || (SHOWN[camp] = { at: 0, busy: false, rows: null });
    if (c.busy || (c.at && Date.now() - c.at < 30000)) return;
    c.busy = true;
    const r = await sb().rpc('clocks_shown', { c: camp });
    c.busy = false; c.at = Date.now();
    c.rows = r.error ? [] : r.data || [];
    render();
  }
  const factions = () => {
    const A = Atlas && Atlas.api ? Atlas.api.rows() : null;
    if (A === null && Atlas && Atlas.api) Atlas.api.load();
    return (A || []).filter(x => x.kind === 'faction').sort((a, b) => a.name.localeCompare(b.name));
  };
  const factionName = id => { const f = factions().find(x => x.id === id); return f ? f.name : ''; };
  const logged = (k, from, to, why, camp) => [...(Array.isArray(k.log) ? k.log : []), { day: today(camp), at: new Date().toISOString(), from, to, why }].slice(-40);

  let msg = '', busy = false, edit = null, askDel = '';
  async function call(fn, done) {
    busy = true; msg = ''; render();
    let r;
    try { r = await fn(); } catch (e) { r = { error: e }; }
    busy = false;
    if (r && r.error) msg = missingErr(r.error) ? SETUP : friendly(r.error);
    else if (done) msg = done;
    return r;
  }
  async function bump(camp, k, by) {
    const to = Math.max(0, Math.min(k.segments, k.filled + by));
    if (to === k.filled) return;
    const t = today(camp);
    await call(() => sb().from('faction_clocks').update({ filled: to, log: logged(k, k.filled, to, 'By hand', camp),
      full_day: to >= k.segments ? (k.full_day == null ? t : k.full_day) : null, updated_at: new Date().toISOString() }).eq('id', k.id));
    await load(camp, true);
  }
  async function gotIt(camp, rows) {
    await call(() => Promise.all(rows.map(k => sb().from('faction_clocks').update({ seen: k.filled }).eq('id', k.id))).then(rs => rs.find(r => r.error) || { error: null }));
    await load(camp, true);
  }
  async function save(camp) {
    const E = edit; if (!E) return;
    if (!E.name.trim()) { msg = 'Give the clock a name.'; render(); return; }
    const segs = Math.max(2, Math.min(24, parseInt(E.segments, 10) || 6));
    const every = Math.max(0, Math.min(3650, parseInt(E.every, 10) || 0));
    const row = { name: E.name.trim().slice(0, 120), kind: E.kind, faction_id: E.faction || null, segments: segs,
      filled: Math.min(segs, Math.max(0, parseInt(E.filled, 10) || 0)), every_days: every, step: Math.max(1, Math.min(12, parseInt(E.step, 10) || 1)),
      when_full: E.whenFull.trim().slice(0, 2000), note: E.note.trim().slice(0, 2000), shown: !!E.shown, active: E.active !== false, updated_at: new Date().toISOString() };
    // a clock that starts ticking counts from today
    if (every && (!E.id || !E.was || !E.was.every_days || E.was.last_day == null)) row.last_day = today(camp);
    if (!E.id) row.seen = row.filled;
    if (E.was && row.filled !== E.was.filled) row.log = logged(E.was, E.was.filled, row.filled, 'Changed by hand', camp);
    const r = await call(() => E.id ? sb().from('faction_clocks').update(row).eq('id', E.id) : sb().from('faction_clocks').insert({ ...row, campaign_id: camp }), 'Saved.');
    if (r && !r.error) edit = null;
    await load(camp, true);
  }
  async function del(camp, k) {
    const r = await call(() => sb().from('faction_clocks').delete().eq('id', k.id), `Removed ${k.name}.`);
    if (r && !r.error) { edit = null; askDel = ''; }
    await load(camp, true);
  }

  // the clocks that moved since the DM last looked
  const movedOf = rows => (rows || []).filter(k => k.filled !== k.seen);
  const lastWhy = k => { const L = Array.isArray(k.log) ? k.log : []; return L.length ? L[L.length - 1].why : ''; };
  function movedView(camp, rows, compact) {
    const M = movedOf(rows);
    if (!M.length) return compact ? el('p', { class: 'bs-fine' }, 'Nothing has moved since you last looked.') : null;
    return el('section', { class: 'ck-moved', 'aria-label': 'What moved' },
      el('h2', { class: 'section-head' }, 'What moved'),
      el('ul', { class: 'ck-mlist' }, ...M.map(k => el('li', {},
        el('strong', {}, k.name), ` ${k.seen} → ${k.filled} of ${k.segments}`,
        lastWhy(k) ? el('span', { class: 'bs-fine' }, ` (${lastWhy(k).toLowerCase()})`) : null,
        k.filled >= k.segments ? el('span', { class: 'ck-full' }, ' Full') : null,
        k.filled >= k.segments && k.when_full ? el('p', { class: 'ck-when' }, k.when_full) : null))),
      el('button', { type: 'button', class: 'mini', disabled: busy, onclick: () => gotIt(camp, M) }, 'Got it'));
  }

  function clockCard(camp, k) {
    const full = k.filled >= k.segments;
    const t = today(camp);
    const nextDay = k.every_days && k.last_day != null && !full ? k.last_day + k.every_days : null;
    const fac = k.faction_id ? factionName(k.faction_id) : '';
    return el('li', { class: 'ck' + (full ? ' full' : '') + (k.active ? '' : ' off') },
      face(k.segments, k.filled, k.kind),
      el('div', { class: 'ck-body' },
        el('div', { class: 'ck-top' }, el('strong', {}, k.name),
          el('span', { class: 'bs-fine' }, ` · ${k.filled} of ${k.segments}`),
          k.shown ? el('span', { class: 'tb-badge' }, 'Players see it') : null,
          !k.active ? el('span', { class: 'tb-badge' }, 'Paused') : null),
        fac ? el('p', { class: 'bs-fine' }, fac) : null,
        el('p', { class: 'bs-fine' }, k.every_days ? (full ? 'Full' + (k.full_day != null ? ` since ${dateOf(k.full_day)}` : '') + '.'
          : `Fills ${k.step > 1 ? `${k.step} segments` : 'a segment'} every ${k.every_days} day${k.every_days === 1 ? '' : 's'}${nextDay != null && t != null ? `; next on ${dateOf(nextDay)}` : ''}.`)
          : full ? 'Full.' : 'Moves when you move it.'),
        full && k.when_full ? el('p', { class: 'ck-when' }, el('span', { class: 'k' }, 'Now: '), k.when_full) : null,
        k.note ? el('p', { class: 'bs-fine' }, k.note) : null,
        el('div', { class: 'ck-acts' },
          el('button', { type: 'button', class: 'mini', disabled: busy || k.filled <= 0, 'aria-label': `Take a segment off ${k.name}`, onclick: () => bump(camp, k, -1) }, '−1'),
          el('button', { type: 'button', class: 'btn small', disabled: busy || full, 'aria-label': `Fill a segment of ${k.name}`, onclick: () => bump(camp, k, 1) }, '+1'),
          el('button', { type: 'button', class: 'mini', onclick: () => { edit = { id: k.id, was: k, name: k.name, kind: k.kind, faction: k.faction_id || '', segments: String(k.segments), filled: String(k.filled), every: String(k.every_days || ''), step: String(k.step || 1), whenFull: k.when_full || '', note: k.note || '', shown: k.shown, active: k.active }; askDel = ''; render(); } }, 'Change')),
        Array.isArray(k.log) && k.log.length ? el('details', { class: 'ck-log' }, el('summary', {}, 'Its story'),
          el('ul', {}, ...k.log.slice().reverse().slice(0, 12).map(e => el('li', {}, e.day != null ? `${dateOf(e.day)}: ` : '', `${e.from} → ${e.to}`, e.why ? ` (${String(e.why).toLowerCase()})` : '')))) : null));
  }

  function editor(camp) {
    const E = edit;
    const F = factions();
    return el('section', { class: 'ck-edit framed', 'aria-label': E.id ? 'Change the clock' : 'A new clock' },
      el('h2', { class: 'section-head' }, E.id ? `Change ${E.name || 'the clock'}` : 'A new clock'),
      el('div', { class: 'tb-form' },
        el('label', {}, el('span', { class: 'k' }, 'Name'), el('input', { type: 'text', maxlength: '120', value: E.name, placeholder: 'The Red Hand takes the docks', oninput: e => { E.name = e.target.value; } })),
        el('label', {}, el('span', { class: 'k' }, 'Kind'), el('select', { class: 'select', onchange: e => { E.kind = e.target.value; } }, ...Object.entries(KIND1).map(([v, t]) => el('option', { value: v, selected: E.kind === v }, t)))),
        el('label', {}, el('span', { class: 'k' }, 'Faction (optional)'), el('select', { class: 'select', onchange: e => { E.faction = e.target.value; } },
          el('option', { value: '' }, 'None'), ...F.map(f => el('option', { value: f.id, selected: E.faction === f.id }, f.name + (f.revealed ? '' : ' (hidden)'))))),
        el('label', {}, el('span', { class: 'k' }, 'Segments'), el('select', { class: 'select', onchange: e => { E.segments = e.target.value; render(); } }, ...[4, 6, 8, 10, 12].map(n => el('option', { value: String(n), selected: String(n) === String(E.segments) }, String(n))))),
        el('label', {}, el('span', { class: 'k' }, 'Filled now'), el('input', { type: 'number', min: '0', max: String(E.segments), value: E.filled, oninput: e => { E.filled = e.target.value; } })),
        el('label', {}, el('span', { class: 'k' }, 'Ticks by itself every (days)'), el('input', { type: 'number', min: '0', max: '3650', value: E.every, placeholder: '0: only by hand', oninput: e => { E.every = e.target.value; } })),
        el('label', {}, el('span', { class: 'k' }, 'Segments each tick'), el('input', { type: 'number', min: '1', max: '12', value: E.step, oninput: e => { E.step = e.target.value; } })),
        el('label', { class: 'wide' }, el('span', { class: 'k' }, 'When it fills (only you see this)'), el('textarea', { rows: '2', maxlength: '2000', placeholder: 'The Red Hand owns the harbour; prices double and the party’s ship is held.', oninput: e => { E.whenFull = e.target.value; } }, E.whenFull)),
        el('label', { class: 'wide' }, el('span', { class: 'k' }, 'Note (only you see this)'), el('input', { type: 'text', maxlength: '2000', value: E.note, oninput: e => { E.note = e.target.value; } })),
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: !!E.shown, onchange: e => { E.shown = e.target.checked; } }), 'The players can see it (on the Standing page)'),
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: E.active !== false, onchange: e => { E.active = e.target.checked; } }), 'Ticking (untick to pause it)'),
        el('div', { class: 'tb-actions wide' },
          el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => save(camp) }, 'Save'),
          el('button', { type: 'button', class: 'btn small', onclick: () => { edit = null; askDel = ''; render(); } }, 'Cancel'),
          E.id ? (askDel === E.id ? el('span', { class: 'rt-del' }, 'Remove it for good? ', el('button', { type: 'button', class: 'mini danger', onclick: () => del(camp, E.was) }, 'Yes, remove'), el('button', { type: 'button', class: 'mini', onclick: () => { askDel = ''; render(); } }, 'Keep it'))
            : el('button', { type: 'button', class: 'mini danger', onclick: () => { askDel = E.id; render(); } }, 'Remove…')) : null)));
  }

  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Clocks · Player’s Handbook';
    if (!ctx.gate(box, 'Clocks', 'Progress clocks for factions and threats. Sign in first.')) return;
    if (!admin()) { box.replaceChildren(el('div', { class: 'empty' }, 'Clocks are the DM’s. The ones your DM shows are on the Standing page.')); return; }
    const camp = ctx.campId();
    if (!camp) { box.replaceChildren(el('div', { class: 'empty' }, 'Make a campaign first.')); return; }
    load(camp);
    if (Calendar && Calendar.load) Calendar.load(camp);
    const c = C[camp];
    if (!c || !c.rows) { box.replaceChildren(el('div', { class: 'empty' }, 'Opening the clocks…')); return; }
    box.replaceChildren(el('div', { class: 'tb-list ck-page' },
      el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'Clocks'), ctx.campSel(),
        el('button', { type: 'button', class: 'btn small primary', onclick: () => { edit = { id: null, name: '', kind: 'faction', faction: '', segments: '6', filled: '0', every: '', step: '1', whenFull: '', note: '', shown: false, active: true }; askDel = ''; render(); } }, '+ New clock')),
      el('p', { class: 'd-note' }, 'What the factions and threats are up to while the party is busy. Fill a segment when something moves, or let a clock tick by itself as the calendar moves. Only you see a clock until you show it.'),
      c.err ? el('p', { class: 'notice' }, c.err) : null,
      msg ? el('p', { class: 'notes-msg' + (/^(Saved|Removed)/.test(msg) ? ' ok' : ''), role: 'status' }, msg) : null,
      edit ? editor(camp) : null,
      movedView(camp, c.rows),
      !c.rows.length && !c.err ? el('div', { class: 'empty' }, el('strong', {}, 'No clocks yet'), 'A clock is something in motion: a faction’s plan, a threat closing in, a project of the party’s. Start one with + New clock.') : null,
      ...KINDS.map(([k, t]) => { const R = c.rows.filter(x => x.kind === k); return R.length ? el('section', {}, el('h2', { class: 'section-head' }, t), el('ul', { class: 'ck-list' }, ...R.map(x => clockCard(camp, x)))) : null; })));
  }

  // the Session screen's card: what moved, and the running clocks with +1
  function sessionBody(camp) {
    if (!admin() || !camp) return null;
    load(camp);
    const c = C[camp];
    if (!c || !c.rows) return el('p', { class: 'bs-fine' }, 'Opening the clocks…');
    if (c.err) return el('p', { class: 'bs-fine' }, c.err);
    if (!c.rows.length) return el('p', { class: 'bs-fine' }, 'No clocks yet. ', el('a', { href: '#tab=clocks' }, 'Start one'), '.');
    const live = c.rows.filter(k => k.active && k.filled < k.segments);
    return el('div', { class: 'ck-sess' },
      movedView(camp, c.rows, true),
      el('ul', { class: 'ck-mini' }, ...live.slice(0, 8).map(k => el('li', {},
        face(k.segments, k.filled, k.kind, 30), el('span', { class: 'nm' }, k.name), el('span', { class: 'bs-fine' }, `${k.filled}/${k.segments}`),
        el('button', { type: 'button', class: 'mini', disabled: busy, 'aria-label': `Fill a segment of ${k.name}`, onclick: () => bump(camp, k, 1) }, '+1')))),
      el('a', { class: 'mini', href: '#tab=clocks' }, 'All clocks'));
  }

  // the Standing page: the clocks the DM shows the party
  function shownBlock(camp) {
    if (!camp) return null;
    loadShown(camp);
    const c = SHOWN[camp];
    if (!c || !c.rows || !c.rows.length) return null;
    return el('section', { class: 'ck-shown', 'aria-label': 'Things in motion' },
      el('h2', { class: 'section-head' }, 'Things in motion'),
      el('ul', { class: 'ck-list' }, ...c.rows.map(k => el('li', { class: 'ck' + (k.filled >= k.segments ? ' full' : '') },
        face(k.segments, k.filled, k.kind),
        el('div', { class: 'ck-body' }, el('strong', {}, k.name), el('p', { class: 'bs-fine' }, [KIND1[k.kind] || '', k.faction || '', `${k.filled} of ${k.segments}`].filter(Boolean).join(' · ')))))));
  }

  // for the recap draft: the clocks that moved since the DM last looked
  const recapMd = camp => { const M = movedOf(C[camp] && C[camp].rows); return M.length ? `**Clocks:** ${M.map(k => `${k.name} ${k.seen} → ${k.filled} of ${k.segments}`).join('; ')}` : ''; };

  return { page, sessionBody, shownBlock, recapMd, load, face };
};
