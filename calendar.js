/* The calendar: the world's weekdays, months and seasons (from the DM's Days doc; the DM can rename them in the
   calendar settings, kept in site_settings 'calendar'), and each campaign's in-world date, kept as a day number
   (campaign_calendar). The DM moves the date on, pins events to days (shown to players, or not), and travel on an
   Atlas map moves it on and logs the journey. Contracts can be due on a calendar day. */
window.HandbookCalendar = function (H) {
  'use strict';
  const { el, render, Notes, go } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missing = e => /calendar|does not exist|schema cache/i.test(String((e && e.message) || e));
  const SETUP = 'Run the latest supabase/setup.sql to switch on the calendar.';

  /* ---------- the world calendar ---------- */
  const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
  const DEFAULT = {
    year: 'AR', days: 28, moons: 2,
    weekdays: ['Cemesday', 'Pestusday', 'Chinosday', 'Thaxday', 'Zinkeday', 'Criday', 'Nuxday'],
    months: [
      ['Aurennis', 0], ['Samaril', 0], ['Mellune', 0], ['Cirrow', 0], ['Apellith', 0], ['Zephyrine', 0],
      ['Laesor', 1], ['Chornath', 1], ['Pyrrhane', 1], ['Renomar', 1], ['Halorine', 1], ['Lyrandel', 1],
      ['Barlemas', 2], ['Vinarel', 2], ['Millanor', 2], ['Cemeral', 2], ['Hallarch', 2], ['Morrowen', 2],
      ['Borethal', 3], ['Friskane', 3], ['Iemaris', 3], ['Thannox', 3], ['Valairon', 3], ['Quapeth', 3],
    ].map(([name, s]) => ({ name, season: s })),
    start: { d: 2, m: 1, y: 1375 },
  };
  let over = null, overAt = 0, overBusy = false;
  async function loadCfg(force) {
    if (overBusy || !sb() || (!force && overAt && Date.now() - overAt < 300000)) return;
    overBusy = true;
    const r = await sb().from('site_settings').select('value').eq('key', 'calendar').maybeSingle();
    overBusy = false; overAt = Date.now();
    if (!r.error && r.data && r.data.value) { over = r.data.value; render(); }
  }
  function cfg() {
    loadCfg();
    const o = over || {};
    const months = Array.isArray(o.months) && o.months.length ? o.months.map(m => ({ name: String(m.name || '').slice(0, 30) || '?', season: Math.max(0, Math.min(3, m.season | 0)) })) : DEFAULT.months;
    const weekdays = Array.isArray(o.weekdays) && o.weekdays.length === 7 ? o.weekdays.map(w => String(w || '').slice(0, 30) || '?') : DEFAULT.weekdays;
    const days = Math.max(1, Math.min(60, (o.days | 0) || DEFAULT.days));
    return { months, weekdays, days, seasons: SEASONS, start: o.start || DEFAULT.start };
  }
  const yearLen = C => C.days * C.months.length;
  // day number ↔ date: day 0 is the 1st of the first month of year 0, a Cemesday
  function toDay(y, m, d, C = cfg()) { return Math.max(0, y * yearLen(C) + (m - 1) * C.days + (d - 1)); }
  function parts(n, C = cfg()) {
    n = Math.max(0, n | 0);
    const y = Math.floor(n / yearLen(C)), r = n - y * yearLen(C);
    const m = Math.floor(r / C.days) + 1, d = r - (m - 1) * C.days + 1;
    const mo = C.months[m - 1] || { name: '?', season: 0 };
    return { y, m, d, wd: n % 7, weekday: C.weekdays[n % 7], month: mo.name, season: C.seasons[mo.season], s: mo.season };
  }
  const dateText = (n, withDay = true) => { const p = parts(n); return `${withDay ? p.weekday + ', ' : ''}${p.d} ${p.month} ${p.y}`; };
  const short = n => { const p = parts(n); return `${p.d} ${p.month}`; };
  const SEASON_CLASS = ['s-spring', 's-summer', 's-autumn', 's-winter'];

  /* ---------- each campaign's date, events and log ---------- */
  const cal = new Map();        // campaign id → row | null (none yet)
  const evs = new Map();        // campaign id → events
  const dues = new Map();       // campaign id → contracts with a due day
  const busyFor = new Set();
  let lastErr = '', campNames = null, allAt = 0, chan = null;
  async function load(c, force) {
    if (!c || !sb() || busyFor.has(c) || (!force && cal.has(c))) return;
    busyFor.add(c);
    const [a, e, k] = await Promise.all([
      sb().from('campaign_calendar').select('*').eq('campaign_id', c).maybeSingle(),
      sb().from('calendar_events').select('*').eq('campaign_id', c).order('day', { ascending: true }),
      sb().from('contracts').select('id, title, status, due_day').eq('campaign_id', c)]);
    busyFor.delete(c);
    if (a.error) { lastErr = missing(a.error) ? SETUP : friendly(a.error); cal.set(c, null); render(); return; }
    lastErr = '';
    cal.set(c, a.data || null);
    evs.set(c, e.error ? [] : e.data || []);
    dues.set(c, k.error ? [] : (k.data || []).filter(x => x.due_day != null && ['open', 'taken'].includes(x.status)));
    listen();
    render();
  }
  function listen() {
    if (chan || !sb() || !sb().channel) return;
    try {
      chan = sb().channel('calendar-live').on('postgres_changes', { event: '*', schema: 'public', table: 'campaign_calendar' }, p => {
        const row = p && p.new; if (row && row.campaign_id && cal.has(row.campaign_id)) { cal.set(row.campaign_id, row); render(); }
      }).subscribe();
    } catch (e) { chan = null; }
  }
  // every campaign's calendar this person can see, for "the party is here" on Atlas maps
  async function loadAll(force) {
    if (!sb() || !user() || (!force && Date.now() - allAt < 60000)) return;
    allAt = Date.now();
    const [a, c] = await Promise.all([sb().from('campaign_calendar').select('*'), sb().from('campaigns').select('id, name').order('name', { ascending: true })]);
    if (!a.error) for (const r of a.data || []) if (!busyFor.has(r.campaign_id)) cal.set(r.campaign_id, r);
    campNames = c.error ? [] : c.data || [];
    render();
  }
  const camps = () => { loadAll(); return campNames || []; };
  const heres = () => { loadAll(); return [...cal.values()].filter(r => r && r.here && r.here.map).map(r => ({ camp: r.campaign_id, name: ((campNames || []).find(c => c.id === r.campaign_id) || {}).name || 'The party', ...r.here })); };

  async function writeCal(c, next) {
    const row = { campaign_id: c, day: next.day, log: (next.log || []).slice(-200), here: next.here || null, updated_at: new Date().toISOString() };
    cal.set(c, row); render();
    const r = await sb().from('campaign_calendar').upsert(row);
    if (r.error) { lastErr = missing(r.error) ? SETUP : friendly(r.error); await load(c, true); return false; }
    lastErr = '';
    // the market (market.js) moves its towns on and restocks kept shops when the date changes
    try { window.dispatchEvent(new CustomEvent('hb-calendar', { detail: { campaign: c, day: row.day } })); } catch (e) { /* older browsers */ }
    return true;
  }
  // move the date on (or back), with a line in the log; travel also says where the party is now
  async function advance(c, days, text, here) {
    const cur = cal.get(c); if (!cur) return false;
    const day = Math.max(0, cur.day + (days | 0));
    const log = [...(cur.log || []), { day, text: text || (days === 1 ? 'A day passed' : `${days} days passed`) }];
    return writeCal(c, { day, log, here: here === undefined ? cur.here : here });
  }
  async function setDate(c, day, text) {
    const cur = cal.get(c);
    return writeCal(c, { day, log: [...((cur && cur.log) || []), { day, text: text || `The date was set to ${dateText(day)}` }], here: cur ? cur.here : null });
  }
  const today = c => { const r = cal.get(c); return r ? r.day : null; };

  // a date chooser: day, month and year
  function picker(n, onChange, label) {
    const C = cfg(), p = parts(n, C);
    const fire = (d, m, y) => onChange(toDay(y, m, Math.min(d, C.days), C));
    return el('span', { class: 'cal-pick', role: 'group', 'aria-label': label || 'Date' },
      el('select', { class: 'select', 'aria-label': 'Day', onchange: e => fire(+e.target.value, p.m, p.y) }, ...Array.from({ length: C.days }, (_, i) => el('option', { value: String(i + 1), selected: i + 1 === p.d || null }, String(i + 1)))),
      el('select', { class: 'select', 'aria-label': 'Month', onchange: e => fire(p.d, +e.target.value, p.y) }, ...C.months.map((m, i) => el('option', { value: String(i + 1), selected: i + 1 === p.m || null }, m.name))),
      el('input', { type: 'number', class: 'cal-year', min: '0', max: '99999', value: String(p.y), 'aria-label': 'Year', onchange: e => fire(p.d, p.m, Math.max(0, parseInt(e.target.value, 10) || 0)) }));
  }
  // "due 20 Samaril · 11 days left" for a contract
  function dueText(c, due) {
    if (due == null) return '';
    const t = today(c);
    if (t == null) return `Due ${short(due)}`;
    const left = due - t;
    return `Due ${short(due)} · ${left > 1 ? `${left} days left` : left === 1 ? 'tomorrow' : left === 0 ? 'today' : `${-left} day${left === -1 ? '' : 's'} late`}`;
  }

  /* ---------- the Calendar page (Party → Calendar) ---------- */
  const view = new Map();       // campaign id → { y, m, sel }
  let draft = null, msg = '', setOpen = false, setDraft = null, cfgEdit = null, busy = false;
  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Calendar · Player’s Handbook';
    if (!ctx.gate(box, 'Calendar', 'The in-world date for your campaign. Sign in to see it.')) return;
    const c = ctx.campId();
    if (!cal.has(c)) { load(c); box.replaceChildren(el('div', { class: 'empty' }, 'Opening the calendar…')); return; }
    const C = cfg(), dm = admin();
    const head = el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'Calendar'), ctx.campSel());
    const row = cal.get(c);
    if (!row) {
      if (!dm) { box.replaceChildren(el('div', { class: 'tb-list' }, head, lastErr ? el('p', { class: 'notes-msg' }, lastErr) : null, el('div', { class: 'empty' }, el('strong', {}, 'No calendar yet'), 'Your DM hasn’t started the calendar for this campaign.'))); return; }
      if (setDraft == null) setDraft = toDay(C.start.y, C.start.m, C.start.d, C);
      box.replaceChildren(el('div', { class: 'tb-list' }, head, lastErr ? el('p', { class: 'notes-msg' }, lastErr) : null,
        el('section', { class: 'cal-start' }, el('h2', { class: 'section-head' }, 'Start the calendar'),
          el('p', { class: 'd-note' }, 'Pick the in-world date this campaign is on. Players see it on the home page, the table screen and here.'),
          picker(setDraft, n => { setDraft = n; render(); }, 'Starting date'), el('p', { class: 'bs-fine' }, dateText(setDraft)),
          el('button', { class: 'btn primary', disabled: busy, onclick: async () => { busy = true; await writeCal(c, { day: setDraft, log: [{ day: setDraft, text: 'The calendar began' }], here: null }); busy = false; setDraft = null; render(); } }, 'Start it')),
        settings(C)));
      return;
    }
    const t = row.day, p = parts(t, C);
    const V = view.get(c) || { y: p.y, m: p.m, sel: null }; view.set(c, V);
    const vStart = toDay(V.y, V.m, 1, C), vEnd = vStart + C.days - 1;
    const events = evs.get(c) || [], due = dues.get(c) || [];
    const evOn = n => events.filter(e => e.day === n), dueOn = n => due.filter(k => k.due_day === n);
    const step = d => { let m = V.m + d, y = V.y; if (m < 1) { m = C.months.length; y--; } if (m > C.months.length) { m = 1; y++; } V.m = m; V.y = Math.max(0, y); V.sel = null; render(); };
    const vp = parts(vStart, C);
    const todayCard = el('section', { class: 'cal-today ' + SEASON_CLASS[p.s] },
      el('div', { class: 'cal-wd' }, p.weekday),
      el('div', { class: 'cal-date' }, `${p.d} ${p.month} ${p.y}`),
      el('span', { class: 'cal-season ' + SEASON_CLASS[p.s] }, p.season),
      row.here && row.here.name ? el('p', { class: 'cal-here' }, 'The party is at ', el('a', { href: `#tab=atlas&ent=${encodeURIComponent(row.here.entry || '')}` }, row.here.name)) : null,
      dm ? el('div', { class: 'cal-btns' },
        el('button', { class: 'btn small primary', disabled: busy, onclick: () => advance(c, 1) }, '+1 day'),
        el('button', { class: 'btn small', disabled: busy, onclick: () => advance(c, 7, 'A week passed') }, '+1 week'),
        el('button', { class: 'mini', onclick: () => { setOpen = !setOpen; setDraft = t; render(); } }, setOpen ? 'Never mind' : 'Set the date')) : null,
      dm && setOpen ? el('div', { class: 'cal-set' }, picker(setDraft == null ? t : setDraft, n => { setDraft = n; render(); }, 'New date'),
        el('button', { class: 'btn small primary', onclick: async () => { const n = setDraft; setOpen = false; setDraft = null; await setDate(c, n); V.y = parts(n, C).y; V.m = parts(n, C).m; render(); } }, 'Set it')) : null);
    const cells = [];
    for (let i = 0; i < C.days; i++) {
      const n = vStart + i, e = evOn(n), k = dueOn(n);
      cells.push(el('button', { type: 'button', class: 'cal-day' + (n === t ? ' today' : '') + (n < t ? ' past' : '') + (V.sel === n ? ' sel' : '') + (e.length || k.length ? ' has' : ''),
        'aria-label': `${dateText(n)}${n === t ? ' (today)' : ''}${e.length ? `, ${e.length} event${e.length > 1 ? 's' : ''}` : ''}${k.length ? `, ${k.length} due` : ''}`,
        'aria-pressed': String(V.sel === n), onclick: () => { V.sel = V.sel === n ? null : n; draft = null; render(); } },
        el('span', { class: 'n' }, String(i + 1)),
        ...e.slice(0, 2).map(x => el('span', { class: 'cal-ev' + (x.shown ? '' : ' hid') }, x.title)),
        ...k.slice(0, 1).map(x => el('span', { class: 'cal-due' }, `Due: ${x.title}`)),
        e.length + k.length > 3 ? el('span', { class: 'cal-more' }, `+${e.length + k.length - 3}`) : null));
    }
    // the first weekday of the month (day 1 of a 28-day month is always a Cemesday, but not of other lengths)
    const lead = parts(vStart, C).wd;
    const grid = el('section', { class: 'cal-month ' + SEASON_CLASS[vp.s] },
      el('div', { class: 'cal-mhead' },
        el('button', { type: 'button', class: 'btn small cal-nav', 'aria-label': 'Previous month', onclick: () => step(-1) }, '‹'),
        el('h2', {}, `${vp.month} ${vp.y}`, el('span', { class: 'cal-season ' + SEASON_CLASS[vp.s] }, vp.season)),
        el('button', { type: 'button', class: 'btn small cal-nav', 'aria-label': 'Next month', onclick: () => step(1) }, '›'),
        V.y !== p.y || V.m !== p.m ? el('button', { type: 'button', class: 'mini', onclick: () => { V.y = p.y; V.m = p.m; V.sel = null; render(); } }, 'Today') : null),
      el('div', { class: 'cal-grid', role: 'group', 'aria-label': `${vp.month} ${vp.y}` },
        ...C.weekdays.map(w => el('span', { class: 'cal-wdh', 'aria-hidden': 'true', title: w }, w.slice(0, 3))),
        ...Array.from({ length: lead }, () => el('span', { class: 'cal-blank', 'aria-hidden': 'true' })),
        ...cells));
    // the chosen day: its events and deadlines, and (for the DM) a new event
    let dayBox = null;
    if (V.sel != null && V.sel >= vStart && V.sel <= vEnd) {
      const n = V.sel, e = evOn(n), k = dueOn(n);
      if (dm && !draft) draft = { day: n, title: '', note: '', shown: true };
      dayBox = el('section', { class: 'cal-daybox' }, el('h3', { class: 'pl-h' }, dateText(n) + (n === t ? ' (today)' : n > t ? ` · in ${n - t} day${n - t === 1 ? '' : 's'}` : ` · ${t - n} day${t - n === 1 ? '' : 's'} ago`)),
        ...e.map(x => el('div', { class: 'cal-evrow' + (x.shown ? '' : ' hid') },
          el('strong', {}, x.title), x.note ? el('p', {}, x.note) : null,
          dm ? el('div', { class: 'cal-btns' },
            el('span', { class: 'bs-fine' }, x.shown ? 'Players see this' : 'Only you see this'),
            el('button', { class: 'mini', onclick: () => saveEvent(c, { ...x, shown: !x.shown }) }, x.shown ? 'Hide it' : 'Show players'),
            el('button', { class: 'mini danger', onclick: () => dropEvent(c, x) }, 'Delete')) : null)),
        ...k.map(x => el('p', { class: 'cal-evrow due' }, el('a', { href: `#tab=jobs&pick=${encodeURIComponent(x.id)}` }, `Contract due: ${x.title}`))),
        !e.length && !k.length && !dm ? el('p', { class: 'pl-none' }, 'Nothing on this day.') : null,
        dm ? el('div', { class: 'cal-new' },
          el('input', { type: 'text', maxlength: 120, placeholder: 'Add an event: a festival, a meeting, a deadline…', value: draft.title, 'aria-label': 'Event', oninput: ev => { draft.title = ev.target.value; } }),
          el('textarea', { rows: '2', maxlength: 2000, placeholder: 'Notes (optional)', 'aria-label': 'Event notes', oninput: ev => { draft.note = ev.target.value; } }, draft.note),
          el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: draft.shown, onchange: ev => { draft.shown = ev.target.checked; } }), 'Show it to players'),
          el('button', { class: 'btn small primary', disabled: busy, onclick: () => { if (draft.title.trim()) saveEvent(c, { day: n, title: draft.title.trim(), note: draft.note.trim() || null, shown: draft.shown }); } }, 'Add it')) : null);
    }
    const soon = [...events.filter(e => e.day >= t).map(e => ({ day: e.day, text: e.title, hid: !e.shown })), ...due.filter(k => k.due_day >= t - 30).map(k => ({ day: k.due_day, text: `Contract due: ${k.title}`, due: true }))]
      .sort((a, b) => a.day - b.day).slice(0, 8);
    const log = (row.log || []).slice(-25).reverse();
    box.replaceChildren(el('div', { class: 'tb-list cal' }, head,
      lastErr ? el('p', { class: 'notes-msg' }, lastErr) : null, msg ? el('p', { class: 'notes-msg', role: 'status' }, msg) : null,
      todayCard,
      el('div', { class: 'cal-cols' },
        el('div', {}, grid, dayBox),
        el('div', {},
          el('section', { class: 'cal-side' }, el('h2', { class: 'section-head' }, 'Coming up'),
            soon.length ? el('ul', { class: 'cal-list' }, ...soon.map(x => el('li', { class: (x.hid ? 'hid' : '') + (x.due ? ' due' : '') + (x.day < t ? ' late' : '') },
              el('span', { class: 'k' }, x.day === t ? 'Today' : x.day < t ? `${t - x.day}d late` : `In ${x.day - t}d`), el('span', {}, `${short(x.day)}: ${x.text}`)))) : el('p', { class: 'pl-none' }, 'Nothing pinned ahead.')),
          el('section', { class: 'cal-side' }, el('h2', { class: 'section-head' }, 'What’s happened'),
            log.length ? el('ul', { class: 'cal-list' }, ...log.map(x => el('li', {}, el('span', { class: 'k' }, short(x.day)), el('span', {}, x.text)))) : el('p', { class: 'pl-none' }, 'Nothing yet.')))),
      dm ? settings(C) : null));
  }
  async function saveEvent(c, x) {
    busy = true; render();
    const r = x.id ? await sb().from('calendar_events').update({ title: x.title, note: x.note, shown: x.shown, day: x.day }).eq('id', x.id)
      : await sb().from('calendar_events').insert({ campaign_id: c, day: x.day, title: x.title, note: x.note, shown: x.shown });
    busy = false;
    msg = r.error ? (missing(r.error) ? SETUP : friendly(r.error)) : '';
    if (!r.error && !x.id) draft = null;
    await load(c, true);
  }
  async function dropEvent(c, x) {
    if (!confirm(`Delete “${x.title}”?`)) return;
    const r = await sb().from('calendar_events').delete().eq('id', x.id);
    msg = r.error ? friendly(r.error) : '';
    await load(c, true);
  }
  // the DM's calendar settings: weekday and month names, seasons, days in a month
  function settings(C) {
    if (!cfgEdit) cfgEdit = { days: C.days, weekdays: [...C.weekdays], months: C.months.map(m => ({ ...m })) };
    const E = cfgEdit;
    const save = async () => {
      const value = { days: Math.max(1, Math.min(60, E.days | 0)), weekdays: E.weekdays.map(w => w.trim() || '?'), months: E.months.filter(m => m.name.trim()).map(m => ({ name: m.name.trim(), season: m.season | 0 })), start: C.start };
      busy = true; render();
      const r = await sb().from('site_settings').upsert({ key: 'calendar', value, updated_at: new Date().toISOString() });
      busy = false;
      msg = r.error ? friendly(r.error) : 'Saved the calendar.';
      if (!r.error) { over = value; cfgEdit = null; }
      render();
    };
    return el('details', { class: 'cal-settings' }, el('summary', {}, 'Calendar settings (only you)'),
      el('p', { class: 'd-note' }, 'The names every campaign’s calendar uses. Renaming doesn’t move any dates; changing the number of days in a month or the number of months does.'),
      el('div', { class: 'cal-setgrid' },
        el('label', { class: 'cp-f' }, el('span', { class: 'k' }, 'Days in a month'), el('input', { type: 'number', min: '1', max: '60', value: String(E.days), oninput: e => { E.days = parseInt(e.target.value, 10) || 28; } })),
        ...E.weekdays.map((w, i) => el('label', { class: 'cp-f' }, el('span', { class: 'k' }, `Weekday ${i + 1}`), el('input', { type: 'text', maxlength: 30, value: w, oninput: e => { E.weekdays[i] = e.target.value; } })))),
      el('div', { class: 'cal-setmonths' }, ...E.months.map((m, i) => el('div', { class: 'cal-setm' },
        el('span', { class: 'k' }, String(i + 1)),
        el('input', { type: 'text', maxlength: 30, value: m.name, 'aria-label': `Month ${i + 1}`, oninput: e => { m.name = e.target.value; } }),
        el('select', { class: 'select', 'aria-label': `Season of month ${i + 1}`, onchange: e => { m.season = +e.target.value; } }, ...SEASONS.map((s, k) => el('option', { value: String(k), selected: m.season === k || null }, s)))))),
      el('div', { class: 'cal-btns' },
        el('button', { class: 'btn small primary', disabled: busy, onclick: save }, 'Save the calendar'),
        el('button', { class: 'mini', onclick: () => { E.months.push({ name: '', season: 3 }); render(); } }, '+ A month'),
        E.months.length > 1 ? el('button', { class: 'mini', onclick: () => { E.months.pop(); render(); } }, 'Remove the last month') : null,
        el('button', { class: 'mini', onclick: () => { cfgEdit = null; render(); } }, 'Undo my changes')));
  }

  // the home page's line, and the table screen's date
  function homeLine(c) {
    if (!c) return null;
    if (!cal.has(c)) { load(c); return null; }
    const r = cal.get(c); if (!r) return null;
    const p = parts(r.day);
    return el('button', { class: 'yt-line', onclick: () => go({ tab: 'cal' }, true) }, el('span', { class: 'k' }, 'Today'), el('span', { class: 'v' }, `${p.weekday}, ${p.d} ${p.month} ${p.y} · ${p.season}`));
  }
  // under the home page's campaign name
  function homeDate(c) {
    if (!c) return null;
    if (!cal.has(c)) { load(c); return null; }
    const r = cal.get(c); if (!r) return null;
    const p = parts(r.day);
    return el('button', { type: 'button', class: 'hm-date ' + SEASON_CLASS[p.s], onclick: () => go({ tab: 'cal' }, true), title: 'Open the calendar' },
      `${p.weekday}, ${p.d} ${p.month} ${p.y}`, el('span', { class: 'cal-season ' + SEASON_CLASS[p.s] }, p.season));
  }
  function stamp(c) {
    if (!c) return null;
    if (!cal.has(c)) { load(c); return null; }
    const r = cal.get(c); if (!r) return null;
    const p = parts(r.day);
    return el('span', { class: 'cal-stamp ' + SEASON_CLASS[p.s] }, `${p.weekday}, ${p.d} ${p.month} ${p.y}`);
  }

  return { cfg, parts, toDay, dateText, short, load, loadAll, today, advance, setDate, picker, dueText, page, homeLine, homeDate, stamp, heres, camps, get: c => cal.get(c) };
};
