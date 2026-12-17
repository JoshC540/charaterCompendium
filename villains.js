/* Villain planner (DM → Prep → Villains). Each big bad has a scheme in stages, each stage a few steps long. The
   scheme moves on when the party ignores it (by hand, once a session, or by itself as the calendar moves) and is set
   back when they interfere. Each stage says what's really happening (for the DM) and what the world sees (the signs,
   which go into the recap draft when a stage is reached). Each villain has moves ready to use at the table, and a
   scheme can be mirrored on a faction clock (clocks.js), kept in step as it moves.
   Kept in dm_store (key "villains:<campaign>"), which only the DM can read. */
window.HandbookVillains = function (H) {
  'use strict';
  const { el, Notes, Calendar, Atlas } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const render = () => H.render && H.render();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const today = c => (Calendar && Calendar.today ? Calendar.today(c) : null);
  const dateOf = n => n == null ? '' : Calendar && Calendar.short ? Calendar.short(n) : `Day ${n}`;
  const uid = () => Math.random().toString(36).slice(2, 10);
  const clip = (s, n) => String(s == null ? '' : s).slice(0, n);

  // a generic sample (no campaign lore): a moneylender buying a town from under its people
  const SAMPLE = {
    name: 'Silas Marrowgold', title: 'the Lender', goal: 'To own the town of Brindlemere outright: its charter, its council and every roof in it.',
    look: 'Soft grey coat, rings on every finger, a ledger chained to his wrist. Smiles with his mouth only.',
    voice: 'Quiet, patient, always calls debts "little kindnesses". Never raises his voice; never forgets a name.',
    lair: 'The Counting House on Mill Street: a vault below, a pleasant office above, guards who were once debtors.',
    per: 3, every: 10,
    stages: [
      { title: 'Little kindnesses', dm: 'Silas buys up the debts of farmers, shopkeepers and the cooper’s guild at a discount.', signs: 'Folk talk of a generous lender in town who asks for nothing up front.' },
      { title: 'Calling in', dm: 'He calls in the debts all at once; those who can’t pay sign over their shops and votes on the council.', signs: 'Shops change hands overnight; the bakery now has a grey sign over the door.' },
      { title: 'Quiet voices', dm: 'Those who speak against him are found to owe more than they thought, or vanish into his vault as “working off” the debt.', signs: 'Two outspoken councillors stop coming to meetings; the town crier has stopped mentioning the council at all.' },
      { title: 'The coin that binds', dm: 'He floods the market with coin minted under a binding oath: anyone who spends it owes him a favour he can call.', signs: 'New silver with a ledger stamped on it turns up in every purse. People start saying “as Silas says”.' },
      { title: 'The charter', dm: 'With the council in his pocket, Silas buys the town charter. Brindlemere is his: rents double, the watch answers to him.', signs: 'A proclamation: Brindlemere is now held by Marrowgold & Partners. The watch wears grey.' },
    ],
    moves: [
      'Offers the party a loan with very generous terms, and a small favour to be named later',
      'Buys the debt of someone the party cares about',
      'Sends a polite letter listing everything he knows about one of the party',
      'Pays the watch to search the party’s rooms for “stolen goods”',
      'Buys the inn the party is staying at, and raises their rent',
      'Calls in a favour from someone who spent his coin, against the party',
      'Hosts a charity dinner and invites the party as honoured guests',
      'Has his ledger-bound guards follow the party openly, everywhere',
    ],
  };

  const C = {};   // campaign → { busy, list: [villain], err }
  async function load(camp, force) {
    if (!camp || !sb() || !admin()) return;
    const c = C[camp] || (C[camp] = { busy: false, list: null, err: '' });
    if (c.busy || (c.list && !force)) return;
    c.busy = true;
    const r = await sb().from('dm_store').select('data').eq('key', 'villains:' + camp).maybeSingle();
    c.busy = false;
    if (r.error) { c.err = /dm_store|does not exist|schema cache/i.test(String(r.error.message || r.error)) ? 'Run the latest supabase/setup.sql in Supabase first.' : friendly(r.error); c.list = []; render(); return; }
    c.list = ((r.data && r.data.data && r.data.data.list) || []).filter(v => v && v.id).map(tidy);
    c.err = '';
    await tickAll(camp);
    render();
  }
  function tidy(v) {
    const stages = (Array.isArray(v.stages) ? v.stages : []).slice(0, 12).map(s => ({ title: clip(s.title, 80), dm: clip(s.dm, 1000), signs: clip(s.signs, 600) }));
    return { id: v.id, name: clip(v.name, 80) || 'A villain', title: clip(v.title, 80), goal: clip(v.goal, 1000), look: clip(v.look, 600), voice: clip(v.voice, 600), lair: clip(v.lair, 600),
      faction: v.faction || '', per: Math.max(1, Math.min(6, v.per | 0 || 3)), stages: stages.length ? stages : [{ title: 'The first step', dm: '', signs: '' }],
      done: Math.max(0, v.done | 0), seen: v.seen == null ? (v.done | 0) : Math.max(0, v.seen | 0), every: Math.max(0, Math.min(3650, v.every | 0)), lastDay: v.lastDay == null ? null : v.lastDay | 0,
      moves: (Array.isArray(v.moves) ? v.moves : []).map(m => clip(m, 300)).filter(Boolean).slice(0, 30), clock: v.clock || null, mirror: !!v.mirror, beaten: !!v.beaten, note: clip(v.note, 2000),
      log: (Array.isArray(v.log) ? v.log : []).slice(-40) };
  }
  const total = v => v.stages.length * v.per;
  const stageAt = (v, d) => Math.min(v.stages.length - 1, Math.floor(Math.min(d, total(v) - 1) / v.per));
  const complete = v => v.done >= total(v);

  let saveT = 0;
  function save(camp, now) {
    clearTimeout(saveT);
    const data = { list: C[camp].list };
    saveT = setTimeout(async () => {
      const r = await sb().from('dm_store').upsert({ key: 'villains:' + camp, data });
      if (r.error) { msg = friendly(r.error); render(); }
    }, now ? 0 : 500);
  }

  // move a scheme on (by > 0) or set it back (by < 0)
  async function move(camp, v, by, why) {
    const from = v.done, to = Math.max(0, Math.min(total(v), v.done + by));
    if (to === from) return;
    v.done = to;
    v.log = [...v.log, { day: today(camp), at: new Date().toISOString(), from, to, why }].slice(-40);
    save(camp, true);
    await mirror(camp, v);
    render();
  }
  // as the calendar moves, an ignored scheme takes a step every so many days
  async function tickAll(camp) {
    const t = today(camp);
    if (t == null) return;
    let changed = false;
    for (const v of C[camp].list) {
      if (v.beaten || !v.every) continue;
      if (v.lastDay == null || t < v.lastDay) { v.lastDay = t; changed = true; continue; }
      const steps = Math.floor((t - v.lastDay) / v.every);
      if (steps > 0 && !complete(v)) {
        const from = v.done; v.done = Math.min(total(v), v.done + steps); v.lastDay += steps * v.every;
        v.log = [...v.log, { day: t, at: new Date().toISOString(), from, to: v.done, why: 'Left alone' }].slice(-40);
        changed = true; await mirror(camp, v);
      } else if (steps > 0) { v.lastDay += steps * v.every; changed = true; }
    }
    if (changed) save(camp, true);
  }
  // the faction clock that shows the scheme (a threat clock, 2 to 24 segments, that never ticks by itself)
  async function mirror(camp, v) {
    if (!v.mirror) return;
    const segs = Math.max(2, Math.min(24, total(v)));
    const filled = Math.round(v.done * segs / total(v));
    const row = { name: clip(`${v.name}: ${v.goal || 'the scheme'}`, 120), kind: 'threat', faction_id: v.faction || null, segments: segs, filled, every_days: 0, active: true,
      when_full: clip(v.stages[v.stages.length - 1].dm, 2000), note: 'Kept in step by the villain planner.', updated_at: new Date().toISOString() };
    let r = v.clock ? await sb().from('faction_clocks').update(row).eq('id', v.clock).select('id') : null;
    if (!r || r.error || !(r.data || []).length) {
      r = await sb().from('faction_clocks').insert({ ...row, campaign_id: camp, seen: filled }).select('id').single();
      if (!r.error && r.data) { v.clock = r.data.id; save(camp, true); }
    }
    if (r && r.error) msg = /faction_clocks/.test(String(r.error.message)) ? 'Run the latest supabase/setup.sql to switch on faction clocks.' : friendly(r.error);
    const K = H.clocks && H.clocks(); if (K && K.load) K.load(camp, true);
  }

  const factions = () => {
    const A = Atlas && Atlas.api ? Atlas.api.rows() : null;
    if (A === null && Atlas && Atlas.api) Atlas.api.load();
    return (A || []).filter(x => x.kind === 'faction').sort((a, b) => a.name.localeCompare(b.name));
  };

  let msg = '', edit = null, askDel = '', moveIx = {}, openV = '';
  const blank = () => ({ id: null, name: '', title: '', goal: '', look: '', voice: '', lair: '', faction: '', per: '3', every: '', stagesText: '', movesText: '', mirror: false, note: '' });
  // stages are written one per line: "Title: what happens | what the world sees"
  const stagesText = v => v.stages.map(s => `${s.title}${s.dm ? ': ' + s.dm : ''}${s.signs ? ' | ' + s.signs : ''}`).join('\n');
  const parseStages = t => String(t || '').split('\n').map(l => l.trim()).filter(Boolean).slice(0, 12).map(l => {
    const [a, signs] = l.split('|').map(x => x.trim());
    const m = a.match(/^([^:]{1,80}):\s*(.*)$/);
    return { title: clip(m ? m[1].trim() : a, 80), dm: clip(m ? m[2] : '', 1000), signs: clip(signs || '', 600) };
  });
  function startEdit(v) {
    edit = v ? { id: v.id, name: v.name, title: v.title, goal: v.goal, look: v.look, voice: v.voice, lair: v.lair, faction: v.faction, per: String(v.per), every: String(v.every || ''), stagesText: stagesText(v), movesText: v.moves.join('\n'), mirror: v.mirror, note: v.note } : blank();
    askDel = ''; render();
  }
  async function saveEdit(camp) {
    const E = edit; if (!E) return;
    if (!E.name.trim()) { msg = 'Give the villain a name.'; render(); return; }
    const stages = parseStages(E.stagesText);
    if (!stages.length) { msg = 'Write at least one stage of the scheme.'; render(); return; }
    const list = C[camp].list;
    const old = E.id ? list.find(x => x.id === E.id) : null;
    const v = tidy({ ...(old || {}), id: E.id || uid(), name: E.name.trim(), title: E.title.trim(), goal: E.goal.trim(), look: E.look.trim(), voice: E.voice.trim(), lair: E.lair.trim(), faction: E.faction,
      per: parseInt(E.per, 10) || 3, every: parseInt(E.every, 10) || 0, stages, moves: E.movesText.split('\n').map(x => x.trim()).filter(Boolean), mirror: !!E.mirror, note: E.note.trim(),
      lastDay: old && old.lastDay != null && old.every ? old.lastDay : today(camp) });
    v.done = Math.min(v.done, total(v)); v.seen = Math.min(v.seen, total(v));
    if (old) list.splice(list.indexOf(old), 1, v); else list.push(v);
    edit = null; msg = 'Saved.'; openV = v.id;
    save(camp, true);
    await mirror(camp, v);
    render();
  }
  async function addSample(camp) {
    const v = tidy({ ...JSON.parse(JSON.stringify(SAMPLE)), id: uid(), lastDay: today(camp) });
    C[camp].list.push(v); openV = v.id; msg = `Added ${v.name}, a sample villain. Change anything you like.`;
    save(camp, true); render();
  }
  function remove(camp, v) {
    C[camp].list = C[camp].list.filter(x => x !== v); edit = null; askDel = ''; msg = `Removed ${v.name}. Its clock, if it had one, is still on the Clocks page.`;
    save(camp, true); render();
  }

  function bar(v) {
    const n = total(v);
    return el('div', { class: 'vil-bar', role: 'img', 'aria-label': `${v.done} of ${n} steps` },
      ...v.stages.map((s, i) => el('span', { class: 'vil-st' + (stageAt(v, v.done) === i && !complete(v) ? ' now' : '') },
        ...Array.from({ length: v.per }, (_, k) => el('i', { class: i * v.per + k < v.done ? 'on' : '' })))));
  }
  function moveOf(v) { if (!v.moves.length) return ''; const i = (moveIx[v.id] == null ? (moveIx[v.id] = Math.floor(Math.random() * v.moves.length)) : moveIx[v.id]) % v.moves.length; return v.moves[i]; }
  function controls(camp, v, compact) {
    return el('div', { class: 'vil-acts' },
      el('button', { type: 'button', class: 'btn small', disabled: complete(v) || v.beaten, title: 'The party left it alone: the scheme moves on a step', onclick: () => move(camp, v, 1, 'Ignored') }, 'Ignored (+1)'),
      el('button', { type: 'button', class: 'btn small', disabled: v.done <= 0 || v.beaten, title: 'The party got in the way: the scheme is set back a step', onclick: () => move(camp, v, -1, 'Thwarted') }, 'Thwarted (−1)'),
      compact ? null : el('button', { type: 'button', class: 'mini', disabled: v.done <= 0 || v.beaten, onclick: () => move(camp, v, -v.per, 'A big setback') }, `Big setback (−${v.per})`));
  }
  function villainCard(camp, v) {
    const st = stageAt(v, v.done), S = v.stages[st];
    const fac = v.faction ? (factions().find(f => f.id === v.faction) || {}).name : '';
    const isOpen = openV === v.id;
    return el('li', { class: 'vil framed' + (v.beaten ? ' beaten' : '') + (complete(v) ? ' won' : '') },
      el('div', { class: 'vil-head' },
        el('button', { type: 'button', class: 'linkbtn vil-name', 'aria-expanded': String(isOpen), onclick: () => { openV = isOpen ? '' : v.id; render(); } }, v.name, v.title ? el('span', { class: 'bs-fine' }, ', ' + v.title) : null),
        v.beaten ? el('span', { class: 'tb-badge' }, 'Beaten') : complete(v) ? el('span', { class: 'tb-badge vil-wonb' }, 'Scheme complete') : el('span', { class: 'bs-fine' }, `Stage ${st + 1} of ${v.stages.length}: ${S.title}`)),
      v.goal ? el('p', { class: 'vil-goal' }, v.goal) : null,
      bar(v),
      !v.beaten ? el('div', { class: 'vil-now' },
        el('p', {}, el('span', { class: 'k' }, complete(v) ? 'It’s done: ' : 'Now: '), S.dm || S.title),
        S.signs ? el('p', { class: 'bs-fine' }, el('span', { class: 'k' }, 'What the world sees: '), S.signs) : null,
        v.moves.length ? el('p', { class: 'vil-move' }, el('span', { class: 'k' }, 'A move: '), moveOf(v), ' ', el('button', { type: 'button', class: 'mini', onclick: () => { moveIx[v.id] = (moveIx[v.id] || 0) + 1; render(); } }, 'Another')) : null) : null,
      controls(camp, v),
      el('p', { class: 'bs-fine' }, [fac, v.every ? `Moves on by itself every ${v.every} day${v.every === 1 ? '' : 's'} if left alone` : 'Moves only when you move it', v.mirror ? 'Shown on a clock' : ''].filter(Boolean).join(' · ')),
      isOpen ? el('div', { class: 'vil-more' },
        v.look ? el('p', {}, el('span', { class: 'k' }, 'Look: '), v.look) : null,
        v.voice ? el('p', {}, el('span', { class: 'k' }, 'Voice: '), v.voice) : null,
        v.lair ? el('p', {}, el('span', { class: 'k' }, 'Lair: '), v.lair) : null,
        el('h3', { class: 'pl-h' }, 'The scheme'),
        el('ol', { class: 'vil-stages' }, ...v.stages.map((s, i) => el('li', { class: i < st || complete(v) ? 'past' : i === st ? 'now' : '' }, el('strong', {}, s.title), s.dm ? el('p', {}, s.dm) : null, s.signs ? el('p', { class: 'bs-fine' }, 'Signs: ', s.signs) : null))),
        v.moves.length ? [el('h3', { class: 'pl-h' }, 'Moves'), el('ul', { class: 'vil-moves' }, ...v.moves.map(m => el('li', {}, m)))] : null,
        v.note ? el('p', { class: 'bs-fine' }, v.note) : null,
        v.log.length ? el('details', {}, el('summary', {}, 'Its story'), el('ul', {}, ...v.log.slice().reverse().slice(0, 15).map(e => el('li', {}, e.day != null ? `${dateOf(e.day)}: ` : '', `${e.from} → ${e.to}`, e.why ? ` (${String(e.why).toLowerCase()})` : '')))) : null,
        el('div', { class: 'tb-actions' },
          el('button', { type: 'button', class: 'mini', onclick: () => startEdit(v) }, 'Change'),
          el('button', { type: 'button', class: 'mini', onclick: () => { v.beaten = !v.beaten; save(camp, true); render(); } }, v.beaten ? 'Not beaten after all' : 'Mark as beaten'))) : null);
  }

  function editor(camp) {
    const E = edit, F = factions();
    const f = (label, key, ph, wide, rows) => el('label', { class: wide ? 'wide' : '' }, el('span', { class: 'k' }, label),
      rows ? el('textarea', { rows: String(rows), placeholder: ph || '', oninput: e => { E[key] = e.target.value; } }, E[key]) : el('input', { type: 'text', value: E[key], placeholder: ph || '', oninput: e => { E[key] = e.target.value; } }));
    return el('section', { class: 'vil-edit framed', 'aria-label': E.id ? 'Change the villain' : 'A new villain' },
      el('h2', { class: 'section-head' }, E.id ? `Change ${E.name || 'the villain'}` : 'A new villain'),
      el('div', { class: 'tb-form' },
        f('Name', 'name', 'Silas Marrowgold'), f('Called', 'title', 'the Lender'),
        f('What they want', 'goal', 'To own the town outright', true),
        f('Look', 'look', '', false), f('Voice and manner', 'voice', '', false), f('Lair', 'lair', '', true),
        el('label', {}, el('span', { class: 'k' }, 'Faction (optional)'), el('select', { class: 'select', onchange: e => { E.faction = e.target.value; } }, el('option', { value: '' }, 'None'), ...F.map(x => el('option', { value: x.id, selected: E.faction === x.id }, x.name)))),
        el('label', {}, el('span', { class: 'k' }, 'Steps in each stage'), el('select', { class: 'select', onchange: e => { E.per = e.target.value; } }, ...[1, 2, 3, 4, 5, 6].map(n => el('option', { value: String(n), selected: String(n) === String(E.per) }, String(n))))),
        el('label', {}, el('span', { class: 'k' }, 'If left alone, a step every (days)'), el('input', { type: 'number', min: '0', max: '3650', value: E.every, placeholder: '0: only by hand', oninput: e => { E.every = e.target.value; } })),
        el('label', { class: 'wide' }, el('span', { class: 'k' }, 'The scheme, one stage a line: Title: what really happens | what the world sees'),
          el('textarea', { rows: '6', placeholder: 'Little kindnesses: buys up the town’s debts | Folk talk of a generous lender', oninput: e => { E.stagesText = e.target.value; } }, E.stagesText)),
        el('label', { class: 'wide' }, el('span', { class: 'k' }, 'Moves, one a line (ready to use at the table)'), el('textarea', { rows: '4', oninput: e => { E.movesText = e.target.value; } }, E.movesText)),
        f('Note (only you)', 'note', '', true),
        el('label', { class: 'toggle wide' }, el('input', { type: 'checkbox', checked: !!E.mirror, onchange: e => { E.mirror = e.target.checked; } }), 'Show the scheme on a faction clock (a threat, kept in step; you choose on the Clocks page whether players see it)'),
        el('div', { class: 'tb-actions wide' },
          el('button', { type: 'button', class: 'btn small primary', onclick: () => saveEdit(camp) }, 'Save'),
          el('button', { type: 'button', class: 'btn small', onclick: () => { edit = null; askDel = ''; render(); } }, 'Cancel'),
          E.id ? (askDel === E.id ? el('span', { class: 'rt-del' }, 'Remove them for good? ', el('button', { type: 'button', class: 'mini danger', onclick: () => remove(camp, C[camp].list.find(x => x.id === E.id)) }, 'Yes, remove'), el('button', { type: 'button', class: 'mini', onclick: () => { askDel = ''; render(); } }, 'Keep them'))
            : el('button', { type: 'button', class: 'mini danger', onclick: () => { askDel = E.id; render(); } }, 'Remove…')) : null)));
  }

  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Villains · Player’s Handbook';
    if (!ctx.gate(box, 'Villains', 'The big bads and their schemes. Sign in first.')) return;
    if (!admin()) { box.replaceChildren(el('div', { class: 'empty' }, 'Villains are the DM’s.')); return; }
    const camp = ctx.campId();
    if (!camp) { box.replaceChildren(el('div', { class: 'empty' }, 'Make a campaign first.')); return; }
    if (Calendar && Calendar.load) Calendar.load(camp);
    load(camp);
    const c = C[camp];
    if (!c || !c.list) { box.replaceChildren(el('div', { class: 'empty' }, 'Opening the villains…')); return; }
    const live = c.list.filter(v => !v.beaten), gone = c.list.filter(v => v.beaten);
    box.replaceChildren(el('div', { class: 'tb-list vil-page' },
      el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'Villains'), ctx.campSel(),
        el('button', { type: 'button', class: 'btn small primary', onclick: () => startEdit(null) }, '+ New villain')),
      el('p', { class: 'd-note' }, 'Each villain’s scheme moves on when the party ignores it and is set back when they get in the way. Reaching a stage puts its signs in the recap draft. Only you see this page.'),
      c.err ? el('p', { class: 'notice' }, c.err) : null,
      msg ? el('p', { class: 'notes-msg' + (/^(Saved|Added|Removed)/.test(msg) ? ' ok' : ''), role: 'status' }, msg) : null,
      edit ? editor(camp) : null,
      !c.list.length ? el('div', { class: 'empty' }, el('strong', {}, 'No villains yet'), 'Write one with + New villain, or start from a sample and make it your own.',
        el('div', {}, el('button', { type: 'button', class: 'btn small', onclick: () => addSample(camp) }, 'Add the sample villain'))) : null,
      live.length ? el('ul', { class: 'vil-list' }, ...live.map(v => villainCard(camp, v))) : null,
      gone.length ? el('section', {}, el('h2', { class: 'section-head' }, 'Beaten'), el('ul', { class: 'vil-list' }, ...gone.map(v => villainCard(camp, v)))) : null,
      c.list.length ? el('p', {}, el('button', { type: 'button', class: 'mini', onclick: () => addSample(camp) }, 'Add the sample villain again')) : null));
  }

  // the Session screen's card: each live villain, where their scheme stands, a move, and Ignored / Thwarted
  function sessionBody(camp) {
    if (!admin() || !camp) return null;
    load(camp);
    const c = C[camp];
    if (!c || !c.list) return el('p', { class: 'bs-fine' }, 'Opening the villains…');
    const live = c.list.filter(v => !v.beaten);
    if (!live.length) return el('p', { class: 'bs-fine' }, 'No villains scheming. ', el('a', { href: '#tab=villains' }, 'Plan one'), '.');
    return el('ul', { class: 'vil-mini' }, ...live.map(v => {
      const S = v.stages[stageAt(v, v.done)];
      return el('li', {},
        el('div', {}, el('strong', {}, v.name), el('span', { class: 'bs-fine' }, complete(v) ? ' · scheme complete' : ` · ${S.title}`)),
        bar(v),
        v.moves.length ? el('p', { class: 'bs-fine vil-move' }, 'A move: ', moveOf(v), ' ', el('button', { type: 'button', class: 'mini', onclick: () => { moveIx[v.id] = (moveIx[v.id] || 0) + 1; render(); } }, 'Another')) : null,
        controls(camp, v, true));
    }), el('li', {}, el('a', { class: 'mini', href: '#tab=villains' }, 'All villains')));
  }
  // the recap draft: the signs of each stage a scheme has reached since the last recap (what the world saw)
  function recapMd(camp) {
    const c = C[camp]; if (!c || !c.list) return '';
    const out = [];
    for (const v of c.list) {
      if (v.done <= v.seen) continue;
      // stage i is reached when its first step is: seen < i × per ≤ done
      for (let i = 1; i < v.stages.length; i++) if (v.seen < i * v.per && i * v.per <= v.done && v.stages[i].signs) out.push(v.stages[i].signs);
    }
    return out.length ? `**Signs of trouble:** ${out.join(' ')}` : '';
  }
  // the recap was posted: what the world has seen so far is now old news
  function posted(camp) {
    const c = C[camp]; if (!c || !c.list) return;
    let any = false;
    for (const v of c.list) if (v.seen !== v.done) { v.seen = v.done; any = true; }
    if (any) save(camp, true);
  }

  return { page, sessionBody, recapMd, posted, load, _sample: SAMPLE, _tidy: tidy };
};
