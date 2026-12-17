/* The rumour board (Party → Rumours). The DM keeps rumours for each town, marks each one true, false or partly true,
   and ticks it off when the party hears it (dated by the campaign calendar). Players see only the rumours they've
   heard, never whether they're true: the rumours table is the DM's alone, and players read through rumours_heard.
   The Session screen has a card for dropping rumours at the table, and the recap draft lists tonight's. */
window.HandbookRumours = function (H) {
  'use strict';
  const { el, Notes, Calendar, Atlas } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const render = () => H.render && H.render();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missingErr = e => /rumours|does not exist|schema cache|could not find the function/i.test(String((e && e.message) || e || ''));
  const SETUP = 'Run the latest supabase/setup.sql in Supabase first: it adds the rumour board.';
  const TRUTH = { true: 'True', false: 'False', partly: 'Partly true', unknown: 'Not decided' };
  const today = c => (Calendar && Calendar.today ? Calendar.today(c) : null);
  const dateOf = n => n == null ? '' : Calendar && Calendar.short ? Calendar.short(n) : `Day ${n}`;
  const RT = () => H.tables && H.tables();

  const C = {};   // campaign → { at, busy, rows, err } (the DM: every rumour; players: the heard ones)
  async function load(camp, force) {
    if (!camp || !sb() || !user()) return;
    const c = C[camp] || (C[camp] = { at: 0, busy: false, rows: null });
    if (c.busy || (c.at && !force && Date.now() - c.at < 30000)) return;
    c.busy = true;
    const r = admin()
      ? await sb().from('rumours').select('*').eq('campaign_id', camp).order('town', { ascending: true }).order('created_at', { ascending: true })
      : await sb().rpc('rumours_heard', { c: camp });
    c.busy = false; c.at = Date.now();
    if (r.error) { c.err = missingErr(r.error) ? (admin() ? SETUP : 'Your DM needs to update the database before the rumour board works.') : friendly(r.error); c.rows = []; render(); return; }
    c.err = ''; c.rows = r.data || [];
    render();
  }

  // the towns to offer: the Atlas's places and any town already on the board
  function towns(camp) {
    const A = Atlas && Atlas.api ? Atlas.api.rows() : null;
    if (A === null && Atlas && Atlas.api) Atlas.api.load();
    const set = new Set((A || []).filter(x => x.kind === 'place').map(x => x.name));
    for (const r of (C[camp] && C[camp].rows) || []) if (r.town) set.add(r.town);
    return [...set].sort((a, b) => a.localeCompare(b));
  }
  const hereOf = camp => { const r = Calendar && Calendar.get ? Calendar.get(camp) : null; return r && r.here && r.here.name ? r.here.name : ''; };

  let msg = '', busy = false, edit = null, askDel = '', town = '', show = 'all';
  async function call(fn, done) {
    busy = true; msg = ''; render();
    let r; try { r = await fn(); } catch (e) { r = { error: e }; }
    busy = false;
    if (r && r.error) msg = missingErr(r.error) ? SETUP : friendly(r.error);
    else if (done) msg = done;
    return r;
  }
  async function heard(camp, x, on, by) {
    await call(() => sb().from('rumours').update(on ? { heard: true, heard_day: today(camp), heard_at: new Date().toISOString(), heard_by: (by || '').slice(0, 200) || null } : { heard: false, heard_day: null, heard_at: null, heard_by: null }).eq('id', x.id));
    await load(camp, true);
  }
  async function save(camp) {
    const E = edit; if (!E) return;
    if (!E.town.trim() || !E.text.trim()) { msg = 'A rumour needs a town and what people are saying.'; render(); return; }
    const row = { town: E.town.trim().slice(0, 80), text: E.text.trim().slice(0, 500), truth: E.truth, source: E.source.trim().slice(0, 120) || null, note: E.note.trim().slice(0, 2000) || null };
    const r = await call(() => E.id ? sb().from('rumours').update(row).eq('id', E.id) : sb().from('rumours').insert({ ...row, campaign_id: camp }), 'Saved.');
    if (r && !r.error) { town = row.town; edit = null; }
    await load(camp, true);
  }
  async function del(camp, x) {
    const r = await call(() => sb().from('rumours').delete().eq('id', x.id), 'Removed.');
    if (r && !r.error) { edit = null; askDel = ''; }
    await load(camp, true);
  }
  // a rumour rolled from one of the DM's roll tables (the one called Rumour, or Gossip and rumours, if there is one)
  function rumourTables() {
    const R = RT(); const L = R ? R.list() : null;
    return (L || []).filter(t => /rumou?r|gossip/i.test(t.name));
  }
  function rollInto(E, id) {
    const R = RT(); if (!R) return;
    const t = (R.list() || []).find(x => x.id === id) || rumourTables()[0];
    if (!t) { msg = 'Make a roll table with “rumour” in its name first (the starter tables have one).'; render(); return; }
    const txt = R.rollText(t);
    E.text = txt.charAt(0).toUpperCase() + txt.slice(1);
    render();
  }

  function editor(camp) {
    const E = edit, T = towns(camp), RTs = rumourTables();
    return el('section', { class: 'rmr-edit framed', 'aria-label': E.id ? 'Change the rumour' : 'A new rumour' },
      el('h2', { class: 'section-head' }, E.id ? 'Change the rumour' : 'A new rumour'),
      el('div', { class: 'tb-form' },
        el('label', {}, el('span', { class: 'k' }, 'Town'), el('input', { type: 'text', maxlength: '80', list: 'rmr-towns', value: E.town, placeholder: 'Where people say it', oninput: e => { E.town = e.target.value; } }),
          el('datalist', { id: 'rmr-towns' }, ...T.map(t => el('option', { value: t })))),
        el('label', {}, el('span', { class: 'k' }, 'Is it true? (only you see this)'), el('select', { class: 'select', onchange: e => { E.truth = e.target.value; } }, ...Object.entries(TRUTH).map(([v, t]) => el('option', { value: v, selected: E.truth === v }, t)))),
        el('label', { class: 'wide' }, el('span', { class: 'k' }, 'What people are saying'), el('textarea', { rows: '2', maxlength: '500', placeholder: 'The old mill has lights in it at night.', oninput: e => { E.text = e.target.value; } }, E.text)),
        RTs.length ? el('div', { class: 'wide cc-row' }, el('span', { class: 'bs-fine' }, 'Or roll one: '), ...RTs.slice(0, 4).map(t => el('button', { type: 'button', class: 'mini', onclick: () => rollInto(E, t.id) }, t.name))) : null,
        el('label', {}, el('span', { class: 'k' }, 'Who says it (players see this)'), el('input', { type: 'text', maxlength: '120', value: E.source, placeholder: 'The innkeeper', oninput: e => { E.source = e.target.value; } })),
        el('label', {}, el('span', { class: 'k' }, 'The truth of it (only you)'), el('input', { type: 'text', maxlength: '2000', value: E.note, placeholder: 'It’s smugglers, not ghosts.', oninput: e => { E.note = e.target.value; } })),
        el('div', { class: 'tb-actions wide' },
          el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => save(camp) }, 'Save'),
          el('button', { type: 'button', class: 'btn small', onclick: () => { edit = null; askDel = ''; render(); } }, 'Cancel'),
          E.id ? (askDel === E.id ? el('span', { class: 'rt-del' }, 'Remove it for good? ', el('button', { type: 'button', class: 'mini danger', onclick: () => del(camp, E.was) }, 'Yes, remove'), el('button', { type: 'button', class: 'mini', onclick: () => { askDel = ''; render(); } }, 'Keep it'))
            : el('button', { type: 'button', class: 'mini danger', onclick: () => { askDel = E.id; render(); } }, 'Remove…')) : null)));
  }
  const blank = t => ({ id: null, town: t || town || '', text: '', truth: 'unknown', source: '', note: '' });

  function dmRow(camp, x) {
    return el('li', { class: 'rmr' + (x.heard ? ' heard' : '') },
      el('div', { class: 'rmr-top' },
        el('span', { class: 'rmr-t' }, x.text),
        el('span', { class: 'rmr-truth t-' + x.truth }, TRUTH[x.truth] || TRUTH.unknown)),
      x.source ? el('p', { class: 'bs-fine' }, 'Told by ', x.source) : null,
      x.note ? el('p', { class: 'bs-fine rmr-note' }, x.note) : null,
      el('div', { class: 'rmr-acts' },
        x.heard ? el('span', { class: 'bs-fine' }, `Heard${x.heard_day != null ? ' ' + dateOf(x.heard_day) : ''}${x.heard_by ? ' · ' + x.heard_by : ''}`) : el('span', { class: 'bs-fine' }, 'Not heard yet'),
        x.heard ? el('button', { type: 'button', class: 'mini', disabled: busy, onclick: () => heard(camp, x, false) }, 'Not heard')
          : el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: () => heard(camp, x, true) }, 'They heard it'),
        el('button', { type: 'button', class: 'mini', onclick: () => { edit = { id: x.id, was: x, town: x.town, text: x.text, truth: x.truth, source: x.source || '', note: x.note || '' }; askDel = ''; render(); } }, 'Change')));
  }

  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Rumours · Player’s Handbook';
    if (!ctx.gate(box, 'Rumours', 'What people are saying in each town. Sign in first.')) return;
    const camp = ctx.campId();
    if (!camp) { box.replaceChildren(el('div', { class: 'empty' }, 'Join a campaign first.')); return; }
    load(camp);
    if (Calendar && Calendar.load) Calendar.load(camp);
    const c = C[camp];
    if (!c || !c.rows) { box.replaceChildren(el('div', { class: 'empty' }, 'Opening the rumour board…')); return; }
    const dm = admin();
    const all = c.rows;
    const T = [...new Set(all.map(r => r.town))].sort((a, b) => a.localeCompare(b));
    if (town && !T.includes(town) && !(edit && edit.town === town)) town = '';
    const rows = all.filter(r => (!town || r.town === town) && (!dm || show === 'all' || (show === 'heard' ? r.heard : !r.heard)));
    const by = [...new Set(rows.map(r => r.town))].sort((a, b) => a.localeCompare(b));
    box.replaceChildren(el('div', { class: 'tb-list rmr-page' },
      el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'Rumours'), ctx.campSel(),
        dm ? el('button', { type: 'button', class: 'btn small primary', onclick: () => { edit = blank(town || hereOf(camp)); askDel = ''; render(); } }, '+ New rumour') : null),
      el('p', { class: 'd-note' }, dm ? 'Rumours for each town, true or false. Tick one off when the party hears it: players see the ones they’ve heard, and who told them, but never whether it’s true.'
        : 'What you’ve heard on your travels, town by town. Whether any of it is true is for you to find out.'),
      c.err ? el('p', { class: 'notice' }, c.err) : null,
      msg ? el('p', { class: 'notes-msg' + (/^(Saved|Removed)/.test(msg) ? ' ok' : ''), role: 'status' }, msg) : null,
      dm && edit ? editor(camp) : null,
      T.length > 1 || (dm && all.length) ? el('div', { class: 'cc-row rmr-filt' },
        T.length > 1 ? el('select', { class: 'select', 'aria-label': 'Town', onchange: e => { town = e.target.value; render(); } }, el('option', { value: '' }, 'Every town'), ...T.map(t => el('option', { value: t, selected: t === town }, t))) : null,
        dm ? el('select', { class: 'select', 'aria-label': 'Which rumours', onchange: e => { show = e.target.value; render(); } },
          ...[['all', 'All of them'], ['unheard', 'Not heard yet'], ['heard', 'Heard']].map(([v, t]) => el('option', { value: v, selected: show === v }, t))) : null) : null,
      !all.length && !c.err ? el('div', { class: 'empty' }, el('strong', {}, dm ? 'No rumours yet' : 'Nothing heard yet'), dm ? 'Add what people are saying in each town, and mark which are true.' : 'When you hear something worth remembering, it’ll be here.') : null,
      ...by.map(t => el('section', { class: 'rmr-town' }, el('h2', { class: 'section-head' }, t),
        el('ul', { class: 'rmr-list' }, ...rows.filter(r => r.town === t).map(x => dm ? dmRow(camp, x)
          : el('li', { class: 'rmr heard' }, el('span', { class: 'rmr-t' }, x.text),
            el('p', { class: 'bs-fine' }, [x.source ? `Told by ${x.source}` : '', x.heard_day != null ? `heard ${dateOf(x.heard_day)}` : ''].filter(Boolean).join(', ')))))))));
  }

  // the Session screen's card: the rumours waiting in a town, to drop at the table
  let sTown = '';
  function sessionBody(camp) {
    if (!admin() || !camp) return null;
    load(camp);
    const c = C[camp];
    if (!c || !c.rows) return el('p', { class: 'bs-fine' }, 'Opening the rumour board…');
    if (c.err) return el('p', { class: 'bs-fine' }, c.err);
    if (!c.rows.length) return el('p', { class: 'bs-fine' }, 'No rumours yet. ', el('a', { href: '#tab=rumours' }, 'Add some'), '.');
    const T = [...new Set(c.rows.map(r => r.town))].sort((a, b) => a.localeCompare(b));
    const here = hereOf(camp);
    const t = T.includes(sTown) ? sTown : T.includes(here) ? here : T[0];
    const wait = c.rows.filter(r => r.town === t && !r.heard);
    return el('div', { class: 'rmr-sess' },
      el('select', { class: 'select', 'aria-label': 'Town', onchange: e => { sTown = e.target.value; render(); } }, ...T.map(x => el('option', { value: x, selected: x === t }, `${x} (${c.rows.filter(r => r.town === x && !r.heard).length} waiting)`))),
      wait.length ? el('ul', { class: 'rmr-mini' }, ...wait.slice(0, 6).map(x => el('li', {},
        el('span', { class: 'rmr-t' }, x.text), el('span', { class: 'rmr-truth t-' + x.truth }, TRUTH[x.truth]),
        el('button', { type: 'button', class: 'mini', disabled: busy, onclick: () => heard(camp, x, true) }, 'Heard')))) : el('p', { class: 'bs-fine' }, 'They’ve heard everything here.'),
      el('a', { class: 'mini', href: '#tab=rumours' }, 'The rumour board'));
  }
  // the recap draft: the rumours heard since the night began (never whether they're true)
  function recapMd(camp, since) {
    const c = C[camp]; if (!c || !c.rows) return '';
    const t = Date.parse(since || 0) || 0;
    const R = c.rows.filter(r => r.heard && r.heard_at && Date.parse(r.heard_at) >= t);
    return R.length ? `**Rumours heard:** ${R.map(r => `${r.town}: ${r.text}`).join('; ')}` : '';
  }

  return { page, sessionBody, recapMd, load };
};
