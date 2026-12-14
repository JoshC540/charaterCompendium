/* Downtime (Party → Downtime): what each character does between sessions.
   The DM opens a break of so many days, from today's in-world date. Each player plans their character's days:
   craft from the recipes (the Crafting estimate, at the character's own rank), train a soft skill (20 days × the new
   rank, 5 sp a week × the new rank, with a teacher a rank above), work for coin (a day rate by rank), research,
   work for a faction, carouse or recover. A plan carries the result the rules suggest; the DM approves it as it is or
   changes it (adding standing, a handout with what they found, Atlas entries to reveal), sends it back with a note, or
   turns it down. Closing the break applies every approved result in the database (downtime_close in
   supabase/setup.sql) and moves the calendar on. Crafting or training too long for one break carries on in the next. */
window.HandbookDowntime = function (H) {
  'use strict';
  const { el, go, render, Notes, Calendar, Craft, Creator, Atlas } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missing = e => /downtime|does not exist|schema cache|could not find the function/i.test(String((e && e.message) || e || ''));
  const SETUP = 'Run the latest supabase/setup.sql to switch on downtime.';
  const CAL = () => Calendar || null;

  /* ---------- the rules (from Josh's answers, 6 Dec 2026) ---------- */
  const KINDS = [
    ['craft', 'Craft', 'Make something from the recipes. The time and cost are the Crafting estimate at your own rank; the whole cost is paid when the work starts.'],
    ['train', 'Train', 'One more rank in a soft skill, from a teacher a rank above you: 20 days × the new rank, and 5 sp a week × the new rank. Renown limits still apply.'],
    ['work', 'Work', 'Earn coin with a skill. A day’s pay by your rank: 20 cp untrained, 2 sp Trained, 5 sp Expert, 20 sp Master, 1 gp Grandmaster, 5 gp Legendary.'],
    ['research', 'Research', 'Dig into a question in libraries, archives or taverns. Your DM writes what you find.'],
    ['faction', 'Faction work', 'Errands and favours for a faction. Your DM decides what it does for your standing.'],
    ['carouse', 'Carouse', 'Spend coin in taverns and halls for rumours and contacts. Your DM writes what you hear.'],
    ['recover', 'Recover', 'Rest: shake off lingering statuses and get back to full HP.'],
  ];
  const KIND = Object.fromEntries(KINDS.map(([k, t, d]) => [k, { title: t, about: d }]));
  const PAY = [20, 200, 500, 2000, 10000, 50000];          // copper a day by rank: untrained … Legendary
  const TRAIN_DAYS = 20, TUTOR_WEEK = 500;                // days × the new rank; copper a week × the new rank
  const RANK = ['Untrained', 'Trained', 'Expert', 'Master', 'Grandmaster', 'Legendary'];
  const STATUS = { pending: 'Waiting for the DM', returned: 'Sent back', declined: 'Turned down', approved: 'Approved', done: 'Done', carried: 'To be continued', short: 'Short of coin', dropped: 'Given up' };
  const ACTIVE = ['pending', 'returned', 'approved', 'short', 'done'];

  /* ---------- money ---------- */
  const fmt = cp => {
    const n = Math.abs(Math.round(Number(cp) || 0));
    const out = [[Math.floor(n / 1000000), 'pp'], [Math.floor(n % 1000000 / 10000), 'gp'], [Math.floor(n % 10000 / 100), 'sp'], [n % 100, 'cp']]
      .filter(([v]) => v).map(([v, k]) => `${v.toLocaleString('en-GB')} ${k}`);
    return (cp < 0 ? '−' : '') + (out.join(' ') || '0 cp');
  };
  function parseCoin(s) {
    const t = String(s || '').toLowerCase().replace(/,/g, '').trim();
    if (!t) return 0;
    const RATE = { pp: 1000000, gp: 10000, sp: 100, cp: 1 };
    let cp = 0;
    let rest = t.replace(/(\d+(?:\.\d+)?)\s*(pp|gp|sp|cp)\b/g, (m, n, k) => { cp += Math.round(Number(n) * RATE[k]); return ' '; });
    if (/^\s*\d+(\.\d+)?\s*$/.test(rest)) { cp += Math.round(Number(rest) * RATE.gp); rest = ''; }
    return rest.trim() ? null : cp;
  }
  const days2 = n => Math.round((Number(n) || 0) * 100) / 100;
  const dayText = n => { n = days2(n); return `${n % 1 ? n.toLocaleString('en-GB') : n} day${n === 1 ? '' : 's'}`; };
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  /* ---------- the soft skill rules (creator.js) ---------- */
  const rules = () => (Creator && Creator.skillRules && Creator.skillRules()) || { skills: [], ranks: ['', 'Trained', 'Expert', 'Master', 'Grandmaster', 'Legendary'], rankRenown: [0, 1, 1, 2, 6, 9], renownAt: l => 1 + Math.floor(Math.max(0, l) / 10) };
  // what the party page shares of a character: level and soft skill ranks (the player's and the DM's together)
  function infoOf(ch) {
    const d = (ch && ch.data) || {};
    let card = d.card && typeof d.card === 'object' ? d.card : null;
    if (!card && Creator && Creator.cardOf) card = Creator.cardOf(d);
    const level = Number(card && card.level != null ? card.level : d.level) || 0;
    const skills = (card && card.skills) || {};
    return { level, skills, renown: rules().renownAt(level) };
  }
  const rankIn = (ch, skill) => Math.max(0, Math.min(5, Number(infoOf(ch).skills[skill]) || 0));

  /* ---------- loading ---------- */
  const C = {};      // campaign id → { breaks, plans, chars, at, busy, missing, err }
  async function load(id, force) {
    if (!id || !sb() || !user()) return;
    const c = C[id] || (C[id] = {});
    if (c.busy || (c.at && !force && Date.now() - c.at < 20000)) return;
    c.busy = true;
    const [b, p, ch] = await Promise.all([
      sb().from('downtime_breaks').select('*').eq('campaign_id', id).order('created_at', { ascending: false }).limit(12),
      sb().from('downtime_plans').select('*').eq('campaign_id', id).order('created_at', { ascending: true }),
      sb().from('characters').select('id, name, owner_id, campaign_id, data').eq('campaign_id', id).order('name', { ascending: true }),
    ]);
    c.missing = !!(b.error && missing(b.error));
    c.err = b.error && !c.missing ? friendly(b.error) : '';
    c.breaks = b.error ? [] : b.data || [];
    c.plans = p.error ? [] : p.data || [];
    c.chars = ((ch && ch.data) || []).filter(x => admin() || (user() && x.owner_id === user().id));
    c.at = Date.now(); c.busy = false;
    if (Atlas && Atlas.api && Atlas.api.rows() === null) Atlas.api.load();
    render();
  }
  const openBreak = c => (c.breaks || []).find(b => b.status === 'open') || null;
  const plansOf = (c, brk, ch) => (c.plans || []).filter(p => p.break_id === brk && (!ch || p.character_id === ch));
  const usedDays = (c, brk, ch, but) => plansOf(c, brk, ch).filter(p => p.id !== but && !['declined', 'dropped'].includes(p.status)).reduce((a, p) => a + Number(p.days), 0);
  // long jobs from earlier breaks waiting to be carried on: an unfinished part, and nothing newer planned or done
  function waiting(c, ch) {
    const by = new Map();
    for (const p of c.plans || []) if (p.character_id === ch) { if (!by.has(p.project)) by.set(p.project, []); by.get(p.project).push(p); }
    const out = [];
    for (const [proj, list] of by) {
      if (!list.some(p => p.status === 'carried') || list.some(p => ACTIVE.includes(p.status))) continue;
      const last = list[list.length - 1], done = list.filter(p => p.status === 'carried').reduce((a, p) => a + Number(p.days), 0);
      out.push({ project: proj, last, done, need: Number((last.result || {}).need) || 0 });
    }
    return out;
  }
  const atlasRows = () => { if (!Atlas || !Atlas.api) return []; const r = Atlas.api.rows(); if (r === null) Atlas.api.load(); return r || []; };
  const factions = () => atlasRows().filter(x => x.kind === 'faction');
  const atlasName = id => { const x = atlasRows().find(a => a.id === id); return x ? x.name : 'A faction'; };

  /* ---------- what a result does, in words ---------- */
  function resultBits(r, p) {
    r = r || {};
    const out = [];
    const coin = Math.round(Number(r.coin) || 0);
    if (coin) out.push(coin > 0 ? `earns ${fmt(coin)}` : `costs ${fmt(-coin)}`);
    const later = r.need && p && Number(p.before_days || 0) + Number(p.days) < Number(r.need) ? ` once all ${dayText(r.need)} are done` : '';
    for (const it of r.items || []) if (it && it.name) out.push(`${it.qty > 1 ? it.qty + ' × ' : ''}${it.name}${it.q ? ` (${it.q})` : ''} ${it.to === 'stash' ? 'to the party stash' : 'on the sheet'}${later}`);
    if (r.skill && r.skill.name) out.push(`+${r.skill.ranks || 1} rank in ${r.skill.name}${later}`);
    for (const s of r.standing || []) if (s && s.faction && Number(s.delta)) out.push(`standing with ${atlasName(s.faction)} ${Number(s.delta) > 0 ? '+' : '−'}${Math.abs(Number(s.delta))}${s.who === 'char' ? ' (this character)' : ' (the party)'}`);
    if (r.handout && r.handout.title) out.push(`a private handout: “${r.handout.title}”`);
    if ((r.reveal || []).length) out.push(`reveals ${plural(r.reveal.length, 'Atlas entry').replace('entrys', 'entries')}`);
    if (r.recover && (r.recover.hp || r.recover.statuses)) out.push(['rest:', r.recover.hp ? 'full HP' : '', r.recover.hp && r.recover.statuses ? 'and' : '', r.recover.statuses ? 'statuses cleared' : ''].filter(Boolean).join(' '));
    return out;
  }
  function planLine(p) {
    const P = p.plan || {};
    if (p.kind === 'craft') return [P.title || 'Something', P.qty > 1 ? `× ${P.qty}` : ''].filter(Boolean).join(' ');
    if (p.kind === 'train') return `${P.skill || 'A skill'} to ${RANK[P.target] || '?'}${P.teacher ? `, taught by ${P.teacher}` : ''}`;
    if (p.kind === 'work') return [P.what, P.skill ? `${P.skill} (${RANK[P.rank] || 'Untrained'})` : 'labour'].filter(Boolean).join(' · ');
    if (p.kind === 'research') return [P.topic, P.how].filter(Boolean).join(' · ');
    if (p.kind === 'faction') return [P.faction ? atlasName(P.faction) : '', P.what].filter(Boolean).join(' · ');
    if (p.kind === 'carouse') return [P.where, P.spend ? `spending ${fmt(P.spend)}` : ''].filter(Boolean).join(' · ');
    return P.note || '';
  }

  /* ---------- the page ---------- */
  let msg = '', msgOk = false, busy = false;
  let form = null;          // the plan being written: { ch, kind, id?, project?, before, ...fields }
  let review = null;        // the plan the DM is answering: { id, r: draft result, note }
  let brkEdit = null;       // the DM opening or changing a break: { days, title, note }
  let closeAsk = '';        // the break the DM is about to close
  let lastShown = 0;
  const say = (t, ok) => { msg = t; msgOk = !!ok; };

  async function call(fn, okText, id) {
    if (busy) return null;
    busy = true; say(''); render();
    let r;
    try { r = await fn(); } catch (e) { r = { error: e }; }
    busy = false;
    if (r && r.error) { say(missing(r.error) ? SETUP : friendly(r.error)); render(); return null; }
    if (okText) say(typeof okText === 'function' ? okText(r) : okText, true);
    if (id) await load(id, true); else render();
    return r || {};
  }

  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Downtime · Player’s Handbook';
    if (!ctx.gate(box, 'Downtime', 'What your character does between sessions: crafting, training, work, research and more. Sign in to plan it.')) return;
    const id = ctx.campId();
    // coming back to the page: fetch again, so plans sent in the meantime show
    const back = Date.now() - lastShown > 3000;
    lastShown = Date.now();
    if (!C[id] || !C[id].at) { load(id); box.replaceChildren(el('div', { class: 'empty' }, 'Opening downtime…')); return; }
    load(id, back);
    const c = C[id], b = openBreak(c), dm = admin();
    if (CAL()) CAL().load(id);
    const kids = [el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'Downtime'), ctx.campSel())];
    if (c.missing) { kids.push(el('p', { class: 'notes-msg' }, dm ? SETUP : 'Your DM hasn’t switched downtime on yet.')); box.replaceChildren(el('div', { class: 'tb-list dt' }, ...kids)); return; }
    if (c.err) kids.push(el('p', { class: 'notes-msg' }, c.err));
    if (msg) kids.push(el('p', { class: 'notes-msg' + (msgOk ? ' ok' : ''), role: 'status' }, msg));
    kids.push(breakCard(id, c, b));
    if (b) {
      if (!c.chars.length) kids.push(el('div', { class: 'empty' }, dm ? 'No characters in this campaign yet.' : 'Add your character to this campaign (Party money) to plan its downtime.'));
      if (dm) kids.push(dmQueue(id, c, b));
      for (const ch of c.chars) kids.push(charBlock(id, c, b, ch));
    } else if (!dm) {
      for (const ch of c.chars) { const w = waiting(c, ch.id); if (w.length) kids.push(el('section', { class: 'dt-char' }, el('h2', { class: 'section-head' }, ch.name), ...w.map(x => waitingRow(id, c, null, ch, x)))); }
    }
    kids.push(history(id, c));
    kids.push(rulesBox());
    kids.push(el('div', { class: 'tb-actions' }, el('button', { class: 'mini', disabled: !!c.busy, onclick: () => load(id, true) }, '↻ Refresh')));
    box.replaceChildren(el('div', { class: 'tb-list dt' }, ...kids));
  }

  // the break: open now (its days and dates), or none (the DM opens one)
  function breakCard(id, c, b) {
    const dm = admin(), cal = CAL();
    const range = x => x.start_day != null && cal ? `${cal.short(x.start_day)} to ${cal.short(x.start_day + x.days)}` : '';
    if (!b) {
      if (!dm) return el('section', { class: 'dt-break none' }, el('p', { class: 'd-note' }, 'No downtime right now. When your DM opens a break between sessions, you plan your character’s days here.'));
      const E = brkEdit || (brkEdit = { days: '14', title: '', note: '' });
      const today = cal ? cal.today(id) : null;
      const daysOf = () => Math.max(1, Math.min(365, parseInt(E.days, 10) || 0));
      const span = () => today != null && cal ? `From ${cal.dateText(today)} to ${cal.dateText(today + daysOf())}. The calendar moves on when you close the break.` : 'This campaign’s calendar hasn’t started, so the date won’t move.';
      const hint = el('p', { class: 'bs-fine' }, span());
      return el('section', { class: 'dt-break none' },
        el('h2', { class: 'section-head' }, 'Open a break'),
        el('p', { class: 'd-note' }, 'Players plan their characters’ days, you answer each plan, and closing the break applies everything you approved and moves the calendar on.'),
        el('div', { class: 'dt-form' },
          el('label', { class: 'tb-f dt-num' }, el('span', { class: 'k' }, 'Days'), el('input', { type: 'number', min: '1', max: '365', inputmode: 'numeric', value: E.days, oninput: e => { E.days = e.target.value; hint.textContent = span(); } })),
          el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Name it (optional)'), el('input', { type: 'text', maxlength: '120', value: E.title, placeholder: 'Winter in Saltmere', oninput: e => { E.title = e.target.value; } })),
          el('label', { class: 'tb-f wide' }, el('span', { class: 'k' }, 'A note to the players (optional)'), el('textarea', { rows: '2', maxlength: '2000', placeholder: 'Where you are, what’s on offer, who can teach what…', oninput: e => { E.note = e.target.value; } }, E.note))),
        hint,
        el('div', { class: 'tb-actions' }, el('button', { class: 'btn primary', disabled: busy, onclick: () => call(() => sb().rpc('downtime_open', { c: id, d: daysOf(), t: E.title.trim() || null, n: E.note.trim() || null }), `Opened: ${plural(daysOf(), 'day')} to plan. The players can see it.`, id).then(r => { if (r) { brkEdit = null; render(); } }) }, 'Open the break')));
    }
    const ps = plansOf(c, b.id), waitingN = ps.filter(p => p.status === 'pending').length, approved = ps.filter(p => p.status === 'approved').length;
    const editing = dm && brkEdit && brkEdit.id === b.id;
    return el('section', { class: 'dt-break' },
      el('div', { class: 'dt-bhead' },
        el('div', {}, el('div', { class: 'dt-kick' }, 'Downtime'), el('h2', { class: 'dt-btitle' }, b.title || `${plural(b.days, 'day')} between sessions`),
          el('p', { class: 'dt-bsub' }, [plural(b.days, 'day'), range(b)].filter(Boolean).join(' · '))),
        dm ? el('div', { class: 'dt-bcount' }, el('span', { class: 'n' }, String(waitingN)), el('span', { class: 'k' }, waitingN === 1 ? 'plan waiting' : 'plans waiting')) : null),
      b.note && !editing ? el('p', { class: 'dt-bnote' }, b.note) : null,
      editing ? el('div', { class: 'dt-form' },
        el('label', { class: 'tb-f dt-num' }, el('span', { class: 'k' }, 'Days'), el('input', { type: 'number', min: '1', max: '365', inputmode: 'numeric', value: brkEdit.days, oninput: e => { brkEdit.days = e.target.value; } })),
        el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Name'), el('input', { type: 'text', maxlength: '120', value: brkEdit.title, oninput: e => { brkEdit.title = e.target.value; } })),
        el('label', { class: 'tb-f wide' }, el('span', { class: 'k' }, 'Note to the players'), el('textarea', { rows: '2', maxlength: '2000', oninput: e => { brkEdit.note = e.target.value; } }, brkEdit.note)),
        el('div', { class: 'tb-actions' },
          el('button', { class: 'btn small primary', disabled: busy, onclick: () => call(() => sb().from('downtime_breaks').update({ days: Math.max(1, Math.min(365, parseInt(brkEdit.days, 10) || b.days)), title: brkEdit.title.trim() || null, note: brkEdit.note.trim() || null }).eq('id', b.id), 'Saved.', id).then(r => { if (r) { brkEdit = null; render(); } }) }, 'Save'),
          el('button', { class: 'mini', onclick: () => { brkEdit = null; render(); } }, 'Never mind'))) : null,
      dm && !editing ? el('div', { class: 'tb-actions dt-bact' },
        closeAsk === b.id
          ? [el('span', { class: 'dt-ask' }, `Close it? ${plural(approved, 'approved plan')} land${approved === 1 ? 's' : ''}${waitingN ? `, ${plural(ps.filter(p => ['pending', 'returned'].includes(p.status)).length, 'unanswered plan')} ${ps.filter(p => ['pending', 'returned'].includes(p.status)).length === 1 ? 'is' : 'are'} left out` : ''}${b.start_day != null ? `, and the date moves on ${plural(b.days, 'day')}` : ''}.`),
            el('button', { class: 'btn small primary', disabled: busy, onclick: () => closeBreak(id, b) }, 'Yes, close it'),
            el('button', { class: 'mini', onclick: () => { closeAsk = ''; render(); } }, 'Not yet')]
          : [el('button', { class: 'btn small primary', disabled: busy, onclick: () => { closeAsk = b.id; render(); } }, 'Close the break'),
            el('button', { class: 'mini', onclick: () => { brkEdit = { id: b.id, days: String(b.days), title: b.title || '', note: b.note || '' }; render(); } }, 'Change it'),
            el('button', { class: 'mini danger', disabled: busy, onclick: () => { if (confirm('Cancel this break? Every plan in it goes too, and nothing is applied.')) call(() => sb().from('downtime_breaks').delete().eq('id', b.id), 'Cancelled the break.', id); } }, 'Cancel it')]) : null);
  }

  async function closeBreak(id, b) {
    closeAsk = '';
    const r = await call(() => sb().rpc('downtime_close', { brk: b.id }), null, id);
    if (!r) return;
    const s = r.data || {}, cal = CAL();
    if (cal) await cal.load(id, true);
    const bits = [s.done ? `${plural(s.done, 'plan')} landed` : 'Nothing landed', s.carried ? `${plural(s.carried, 'job')} carr${s.carried === 1 ? 'ies' : 'y'} on` : '', s.short ? `${plural(s.short, 'plan')} ${s.short === 1 ? 'was' : 'were'} short of coin (in the history below)` : '', s.left ? `${plural(s.left, 'unanswered plan')} left out` : ''].filter(Boolean);
    say(`Closed. ${bits.join(', ')}.${s.to != null && cal ? ` It’s now ${cal.dateText(s.to)}.` : ''}`, true);
    render();
  }

  // the DM's queue: plans waiting for an answer, with "Approve all"
  function dmQueue(id, c, b) {
    const ps = plansOf(c, b.id).filter(p => p.status === 'pending');
    if (!ps.length) return null;
    const approveAll = async () => {
      if (busy) return;
      busy = true; say(''); render();
      let n = 0, err = '';
      for (const p of ps) { const r = await sb().rpc('downtime_review', { pid: p.id, verdict: 'approve' }); if (r.error) { err = friendly(r.error); break; } n++; }
      busy = false; say(err || `Approved ${plural(n, 'plan')} as they are.`, !err);
      await load(id, true);
    };
    return el('div', { class: 'dt-queue' }, el('span', {}, `${plural(ps.length, 'plan')} waiting for you. Check each result below, or approve them all as the rules worked them out.`),
      el('button', { class: 'btn small', disabled: busy, onclick: approveAll }, 'Approve all as they are'));
  }

  // one character: their days, their plans, and planning something new
  function charBlock(id, c, b, ch) {
    const dm = admin(), used = usedDays(c, b.id, ch.id), left = days2(b.days - used), ps = plansOf(c, b.id, ch.id);
    const pct = Math.max(0, Math.min(100, Math.round(used / b.days * 100)));
    const me = form && form.ch === ch.id && !form.id;
    const w = waiting(c, ch.id);
    return el('section', { class: 'dt-char' },
      el('div', { class: 'dt-chead' },
        el('h2', { class: 'section-head' }, ch.name),
        el('span', { class: 'dt-days' }, `${dayText(used)} of ${b.days} planned`, el('span', { class: 'dt-bar', 'aria-hidden': 'true' }, el('span', { style: `width:${pct}%` })))),
      ...ps.map(p => planCard(id, c, b, ch, p)),
      ...w.map(x => waitingRow(id, c, b, ch, x)),
      me ? planForm(id, c, b, ch) : left > 0 ? el('div', { class: 'dt-new' },
        el('span', { class: 'dt-new-k' }, ps.length ? `Plan the other ${dayText(left)}:` : `Plan ${dm ? 'their' : 'your'} ${dayText(left)}:`),
        el('div', { class: 'dt-kinds', role: 'group', 'aria-label': `What ${ch.name} does` },
          ...KINDS.map(([k, t]) => el('button', { type: 'button', class: 'chip', onclick: () => { form = startForm(ch, k, left); review = null; say(''); render(); } }, t))))
        : el('p', { class: 'bs-fine' }, 'Every day of this break is planned.'));
  }

  function waitingRow(id, c, b, ch, x) {
    const P = x.last.plan || {};
    const left = b ? days2(b.days - usedDays(c, b.id, ch.id)) : 0;
    return el('div', { class: 'dt-carry' },
      el('span', {}, el('strong', {}, `${KIND[x.last.kind].title}: ${planLine(x.last) || ''}`), ` · ${dayText(x.done)} of ${dayText(x.need)} done`),
      b && left > 0 ? el('button', { class: 'btn small', onclick: () => { form = { ...startForm(ch, x.last.kind, left, P), project: x.project, before: x.done, need: x.need }; review = null; say(''); render(); } }, 'Carry on') : null,
      el('button', { class: 'mini', disabled: busy, onclick: () => { if (confirm('Give this job up? What’s been spent is gone.')) call(() => sb().rpc('downtime_drop', { proj: x.project }), 'Given up.', id); } }, 'Give it up'));
  }

  function planCard(id, c, b, ch, p) {
    const dm = admin(), mine = user() && ch.owner_id === user().id;
    const r = p.result || {}, bits = resultBits(r, p);
    const editing = form && form.id === p.id;
    const reviewing = review && review.id === p.id;
    if (editing) return planForm(id, c, b, ch);
    return el('article', { class: 'dt-plan ' + p.status },
      el('div', { class: 'dt-ph' },
        el('span', { class: 'dt-kind' }, KIND[p.kind].title),
        el('span', { class: 'dt-pdays' }, dayText(p.days), Number(p.before_days) ? ` (after ${dayText(p.before_days)})` : ''),
        el('span', { class: 'tb-badge ' + (p.status === 'approved' || p.status === 'done' ? 'done' : p.status === 'pending' ? '' : p.status === 'returned' || p.status === 'short' ? 'warn' : 'failed') }, STATUS[p.status] || p.status)),
      planLine(p) ? el('p', { class: 'dt-pline' }, planLine(p)) : null,
      bits.length ? el('p', { class: 'dt-res' }, el('span', { class: 'k' }, p.status === 'done' ? 'What happened: ' : 'If approved: '), bits.join(' · ')) : el('p', { class: 'dt-res none' }, dm ? 'No result yet: open it to write one.' : 'Your DM writes what comes of it.'),
      p.dm_note ? el('p', { class: 'dt-dmnote' }, el('strong', {}, 'From the DM: '), p.dm_note) : null,
      p.outcome ? el('p', { class: 'bs-fine' }, p.outcome) : null,
      reviewing ? reviewBox(id, c, b, ch, p) : el('div', { class: 'tb-actions dt-pact' },
        dm && ['pending', 'returned', 'declined'].includes(p.status) ? el('button', { class: 'btn small primary', disabled: busy, onclick: () => call(() => sb().rpc('downtime_review', { pid: p.id, verdict: 'approve' }), 'Approved.', id) }, 'Approve') : null,
        dm && ['pending', 'returned', 'approved', 'declined'].includes(p.status) ? el('button', { class: 'btn small', onclick: () => { review = { id: p.id, r: JSON.parse(JSON.stringify(r)), note: '' }; form = null; render(); } }, p.status === 'approved' ? 'Change the result' : 'Open it') : null,
        dm && p.status === 'approved' ? el('button', { class: 'mini', disabled: busy, onclick: () => call(() => sb().rpc('downtime_review', { pid: p.id, verdict: 'pending' }), 'Back to waiting.', id) }, 'Undo approval') : null,
        (mine || dm) && ['pending', 'returned'].includes(p.status) ? el('button', { class: 'mini', onclick: () => { form = { ...startForm(ch, p.kind, Number(p.days), p.plan || {}), id: p.id, project: null, before: Number(p.before_days) || 0, days: String(Number(p.days)) }; review = null; render(); } }, 'Change it') : null,
        (mine || dm) && ['pending', 'returned', 'declined'].includes(p.status) ? el('button', { class: 'mini danger', disabled: busy, onclick: () => call(() => sb().from('downtime_plans').delete().eq('id', p.id), 'Taken back.', id) }, 'Take it back') : null));
  }

  /* ---------- writing a plan ---------- */
  function startForm(ch, kind, left, P = {}) {
    const f = { ch: ch.id, kind, days: '', before: 0, ...JSON.parse(JSON.stringify(P)) };
    if (kind === 'craft') Object.assign(f, { item: P.item || 'longsword', q: P.q != null ? P.q : 2, mats: P.mats || {}, qty: P.qty || 1, rent: P.rent != null ? P.rent : true, tools: P.tools || {}, artisan: P.artisan || '', to: P.to || 'sheet' });
    if (kind === 'train') Object.assign(f, { skill: P.skill || '', teacher: P.teacher || '', target: P.target || 0 });
    if (kind === 'work') Object.assign(f, { skill: P.skill || '', what: P.what || '' });
    if (kind === 'research') Object.assign(f, { topic: P.topic || '', how: P.how || '', spendText: P.spend ? fmt(P.spend) : '' });
    if (kind === 'faction') Object.assign(f, { faction: P.faction || '', what: P.what || '' });
    if (kind === 'carouse') Object.assign(f, { where: P.where || '', spendText: P.spend ? fmt(P.spend) : '' });
    if (kind === 'recover') Object.assign(f, { note: P.note || '' });
    f.days = f.days || (kind === 'craft' || kind === 'train' ? '' : String(Math.min(left, 7)));
    return f;
  }

  // the plan and its suggested result, worked out from the form; { plan, result, need, days, warn, block, info }
  function workOut(c, b, ch, f) {
    const warn = [], info = [];
    let block = '';
    const days = days2(f.days === '' ? 0 : f.days);
    const R = rules();
    let plan = {}, result = {}, need = 0;
    if (f.kind === 'craft') {
      const D = Craft && Craft.ready && Craft.ready() ? Craft.data() : null;
      if (!D) return { loading: true, warn, info, plan, result, days };
      const sk = Craft.skillsOf(f.item);
      const ranks = sk.map(s => rankIn(ch, s.skill));
      const rank = Math.max(1, Math.min(...(ranks.length ? ranks : [1])));
      sk.forEach((s, i) => { if (!ranks[i]) warn.push(`${ch.name} isn’t trained in ${s.skill}. Your DM decides whether the work can be done.`); });
      const e = Craft.estimate({ item: f.item, q: Number(f.q), mats: f.mats, qty: Number(f.qty) || 1, rank, rent: !!f.rent, tools: f.tools, artisan: f.artisan });
      if (!e) return { loading: true, warn, info, plan, result, days };
      warn.push(...e.warn);
      need = Math.max(0.25, Math.ceil(e.allDays * 4 - 1e-9) / 4);   // in quarter days
      const fancy = e.mats.filter(x => x.m.id !== D.standardMaterials[x.c]).map(x => Craft.matName(x.m));
      const title = `${e.q.name} ${e.base.name.charAt(0).toLowerCase()}${e.base.name.slice(1)}${fancy.length ? ` (${fancy.join(', ')})` : ''}`;
      const F = e.base.fight, main = F && F.mat ? e.mats.find(x => x.c === F.mat) : null;
      const items = [{ name: e.base.name, qty: e.n, ref: e.base.id, ...(e.q.name !== 'Normal' ? { q: e.q.name } : {}), ...(main && main.m.id !== D.standardMaterials[main.c] ? { m: main.m.id } : {}),
        ...(fancy.length ? { notes: `Made of ${fancy.join(', ')}` } : {}), to: f.to === 'stash' ? 'stash' : 'sheet' }];
      for (const t of e.tools) if (t.how === 'buy' && t.tool) items.push({ name: t.tool.name, qty: 1, ref: t.tool.id, to: f.to === 'stash' ? 'stash' : 'sheet' });
      plan = { item: f.item, q: Number(f.q), mats: f.mats, qty: e.n, rent: !!f.rent, tools: f.tools, artisan: f.artisan, to: f.to, title, rank };
      const cost = f.before ? 0 : Math.round(e.own);
      result = { label: `Crafting: ${title}${e.n > 1 ? ` × ${e.n}` : ''}`, coin: -cost, need, items };
      info.push(`At ${RANK[rank]} it takes ${dayText(need)} in all${f.before ? `; ${dayText(f.before)} are done` : ''}.`);
      info.push(f.before ? 'The cost was paid when the work started.' : `It costs about ${fmt(e.own)}${e.kept ? ` (${fmt(e.kept)} of it on tools you keep)` : ''}, paid when the break closes. It’s worth about ${fmt(e.value * e.n)}; a merchant would pay about ${fmt(e.sells * e.n)}.`);
    } else if (f.kind === 'train') {
      if (!f.skill) block = 'Pick a skill.';
      const cur = f.target ? f.target - 1 : rankIn(ch, f.skill), target = f.target || cur + 1;
      const sk = R.skills.find(x => x.name === f.skill);
      const ren = infoOf(ch).renown;
      if (f.skill && target > 5) block = `${ch.name} is already Legendary in ${f.skill}.`;
      else if (f.skill) {
        if (ren < (R.rankRenown[target] || 0)) warn.push(`${RANK[target]} needs Renown ${R.rankRenown[target]}; ${ch.name} has Renown ${ren}.`);
        if (sk && sk.renown > ren) warn.push(`${f.skill} needs Renown ${sk.renown}.`);
      }
      if (!f.teacher.trim()) block = block || 'Name the teacher (someone at least a rank above).';
      need = TRAIN_DAYS * target;
      const cost = Math.round(TUTOR_WEEK * target * days / 7);
      plan = { skill: f.skill, teacher: f.teacher.trim(), target, from: cur };
      result = { label: `Training: ${f.skill} to ${RANK[target]}`, coin: -cost, need, skill: { name: f.skill, ranks: 1 } };
      if (f.skill && target <= 5) info.push(`${RANK[cur]} to ${RANK[target]}: ${dayText(need)} in all${f.before ? `, ${dayText(f.before)} done` : ''}. The teacher costs ${fmt(TUTOR_WEEK * target)} a week: ${fmt(cost)} for ${dayText(days)}.`, `The teacher needs to be ${RANK[Math.min(5, target + 1)]} or better in ${f.skill}.`);
    } else if (f.kind === 'work') {
      const rank = f.skill ? rankIn(ch, f.skill) : 0;
      const pay = Math.round(PAY[rank] * days);
      plan = { skill: f.skill, rank, what: f.what.trim() };
      result = { label: `Work: ${f.what.trim() || f.skill || 'labour'}`, coin: pay };
      info.push(`${f.skill ? `${RANK[rank]} ${f.skill}` : 'Unskilled labour'}: ${fmt(PAY[rank])} a day, ${fmt(pay)} for ${dayText(days)}.`);
    } else if (f.kind === 'research') {
      const spend = parseCoin(f.spendText);
      if (!f.topic.trim()) block = 'Say what you’re looking into.';
      if (spend == null) block = block || 'Write the coin like 2 gp 5 sp.';
      plan = { topic: f.topic.trim(), how: f.how.trim(), spend: spend || 0 };
      result = { label: `Research: ${f.topic.trim()}`.slice(0, 200), ...(spend ? { coin: -spend } : {}) };
    } else if (f.kind === 'faction') {
      if (!f.faction) block = 'Pick a faction.';
      plan = { faction: f.faction, what: f.what.trim() };
      result = { label: `Work for ${f.faction ? atlasName(f.faction) : 'a faction'}`.slice(0, 200) };
    } else if (f.kind === 'carouse') {
      const spend = parseCoin(f.spendText);
      if (spend == null) block = 'Write the coin like 2 gp 5 sp.';
      plan = { where: f.where.trim(), spend: spend || 0 };
      result = { label: `Carousing${f.where.trim() ? `: ${f.where.trim()}` : ''}`.slice(0, 200), ...(spend ? { coin: -spend } : {}) };
    } else {
      plan = { note: (f.note || '').trim() };
      result = { label: 'Rest', recover: { hp: true, statuses: true } };
    }
    if (days <= 0) block = block || 'Say how many days.';
    const left = days2(b.days - usedDays(c, b.id, ch.id, f.id));
    if (days > left) block = block || `That’s more than the ${dayText(left)} left in this break.`;
    if (need && f.before + days > need + 0.001) block = block || `It only needs ${dayText(days2(need - f.before))} more.`;
    if (need && f.before + days < need - 0.001 && days > 0) info.push(`Not finished this break: ${dayText(days2(need - f.before - days))} more carry on to the next.`);
    return { plan, result, need, days, warn, info, block };
  }

  function planForm(id, c, b, ch) {
    const f = form, K = KIND[f.kind];
    const left = days2(b.days - usedDays(c, b.id, ch.id, f.id));
    // crafting and training: the days default to what the job needs, or what's left of the break
    if (f.days === '' && (f.kind === 'craft' || (f.kind === 'train' && f.skill))) {
      const w0 = workOut(c, b, ch, { ...f, days: 0 });
      if (w0.need) { f.days = String(days2(Math.max(0.25, Math.min(left, w0.need - (f.before || 0))))); f.autoDays = true; }
    }
    const W = workOut(c, b, ch, f);
    // typing doesn't redraw the page (a redraw when the field loses focus would swallow a click on Send): it repaints
    // just the worked-out lines below the fields
    const preview = el('div', { class: 'dt-preview' });
    const sendBtn = el('button', { class: 'btn small primary', disabled: busy || !!W.loading }, f.id ? 'Save' : admin() ? 'Save' : 'Send to the DM');
    const paint = () => {
      const w = workOut(c, b, ch, f);
      const bits = w.result && !w.loading ? resultBits(w.result, { days: w.days, before_days: f.before || 0 }) : [];
      preview.replaceChildren(...[
        w.info && w.info.length ? el('ul', { class: 'dt-info' }, ...w.info.map(t => el('li', {}, t))) : null,
        w.warn && w.warn.length ? el('p', { class: 'notice dt-warn' }, w.warn.join(' ')) : null,
        bits.length ? el('p', { class: 'dt-res' }, el('span', { class: 'k' }, 'Result: '), bits.join(' · ')) : null].filter(Boolean));
      sendBtn.disabled = busy || !!w.loading;
    };
    const set = (k, v, redraw = true) => { f[k] = v; if (redraw) render(); else paint(); };
    const field = (label, input, hint, wide) => el('label', { class: 'tb-f' + (wide ? ' wide' : '') }, el('span', { class: 'k' }, label), input, hint ? el('span', { class: 'hint' }, hint) : null);
    const text = (k, ph, max = 160) => el('input', { type: 'text', maxlength: String(max), value: f[k] || '', placeholder: ph, oninput: e => set(k, e.target.value, false) });
    const daysEl = el('input', { type: 'number', min: '0.25', max: String(left), step: '0.25', inputmode: 'decimal', value: f.days || '', oninput: e => { f.autoDays = false; set('days', e.target.value, false); } });
    const daysIn = () => field('Days', daysEl, `${dayText(left)} left in this break`);
    const fields = [];
    if (f.kind === 'craft') {
      const D = Craft && Craft.ready && Craft.ready() ? Craft.data() : null;
      if (!D) fields.push(el('p', { class: 'bs-fine' }, 'Opening the item list…'));
      else {
        const groups = new Map();
        for (const iid of Object.keys(D.recipes)) { const it = D.byId.get(iid); if (!it) continue; if (Craft.knows && Craft.knows(f.ch, iid) === false && iid !== f.item) continue; const g = it.vessel ? 'Spell vessels' : (D.categories[it.cat] || it.cat); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(it); }
        const rec = D.recipes[f.item] || {};
        const matSel = cls => {
          const all = D.items.filter(i => i.mat === cls).sort((a, x) => (a.cp / (a.kg || 1)) - (x.cp / (x.kg || 1)));
          const cur = (f.mats || {})[cls] || D.standardMaterials[cls];
          return field(D.materialLabels[cls], el('select', { class: 'select', onchange: e => { f.mats = { ...f.mats, [cls]: e.target.value }; render(); } }, ...all.map(m => el('option', { value: m.id, selected: m.id === cur }, Craft.matName(m)))));
        };
        const sk = Craft.skillsOf(f.item);
        if (Craft.knows && Craft.knows(f.ch, f.item) === false) fields.push(el('p', { class: 'notice cf-warn' }, 'This recipe has to be found first: they don’t know how to make it yet (see Crafting → Recipes to be found).'));
        fields.push(
          field('Item', el('select', { class: 'select', onchange: e => { f.item = e.target.value; f.mats = {}; f.days = ''; render(); } },
            ...[...groups].map(([g, list]) => el('optgroup', { label: g }, ...list.map(it => el('option', { value: it.id, selected: it.id === f.item }, it.name))))), null, true),
          ...D.materialOrder.filter(cls => rec[cls]).map(matSel),
          field('Quality', el('select', { class: 'select', onchange: e => { f.q = +e.target.value; f.days = ''; render(); } }, ...D.qualities.map((q, i) => i ? el('option', { value: String(i), selected: Number(f.q) === i }, q.name) : null))),
          field('How many', el('input', { type: 'number', min: '1', max: '100', inputmode: 'numeric', value: String(f.qty || 1), oninput: e => {
            f.qty = Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 1));
            // days that were filled in for the job follow the number made
            if (f.autoDays !== false) { const w0 = workOut(c, b, ch, { ...f, days: 0 }); if (w0.need) { f.days = String(days2(Math.max(0.25, Math.min(left, w0.need - (f.before || 0))))); daysEl.value = f.days; } }
            paint(); } })),
          ...sk.filter(s => s.tool).map(s => field(s.tool.name, el('select', { class: 'select', onchange: e => { f.tools = { ...f.tools, [s.skill]: e.target.value }; render(); } },
            ...[['have', 'I have them'], ['hire', 'Hire them'], ['buy', 'Buy them']].map(([v, t]) => el('option', { value: v, selected: ((f.tools || {})[s.skill] || 'have') === v }, t))))),
          field('Workplace', el('select', { class: 'select', onchange: e => { f.rent = e.target.value === 'rent'; render(); } }, el('option', { value: 'rent', selected: !!f.rent }, rec.metal ? 'Rent a forge' : 'Rent a workshop'), el('option', { value: 'own', selected: !f.rent }, 'I have my own'))),
          sk.length ? field('Artisan feat', el('select', { class: 'select', onchange: e => { f.artisan = e.target.value; render(); } }, el('option', { value: '', selected: !f.artisan }, 'No'), ...sk.map(s => el('option', { value: s.skill, selected: f.artisan === s.skill }, `Yes, for ${s.skill}`)))) : null,
          field('When it’s done', el('select', { class: 'select', onchange: e => { f.to = e.target.value; render(); } }, el('option', { value: 'sheet', selected: f.to !== 'stash' }, `On ${ch.name}’s sheet`), el('option', { value: 'stash', selected: f.to === 'stash' }, 'In the party stash'))));
        fields.push(daysIn());
      }
    } else if (f.kind === 'train') {
      const R = rules(), fams = [...new Set(R.skills.map(x => x.family))];
      const own = infoOf(ch).skills;
      fields.push(
        field('Skill', f.project ? el('strong', {}, `${f.skill} (to ${RANK[f.target]})`) : el('select', { class: 'select', onchange: e => { f.skill = e.target.value; f.target = 0; f.days = ''; render(); } },
          el('option', { value: '' }, 'Choose…'),
          ...fams.map(fm => el('optgroup', { label: fm }, ...R.skills.filter(x => x.family === fm).map(x => { const r = Number(own[x.name]) || 0; return el('option', { value: x.name, selected: f.skill === x.name }, `${x.name}${r ? ` (${RANK[r]})` : ''}`); })))), null, true),
        field('Teacher', text('teacher', 'Who teaches you, e.g. Master Brannock', 80), 'Someone a rank above what you’re training to: a party member or someone you’ve met.', true),
        daysIn());
    } else if (f.kind === 'work') {
      const own = infoOf(ch).skills, R = rules();
      const have = Object.keys(own).filter(n => Number(own[n]) > 0).sort();
      fields.push(
        field('Skill', el('select', { class: 'select', onchange: e => { f.skill = e.target.value; render(); } },
          el('option', { value: '', selected: !f.skill }, 'Unskilled labour'),
          have.length ? el('optgroup', { label: `${ch.name}’s skills` }, ...have.map(n => el('option', { value: n, selected: f.skill === n }, `${n} (${RANK[Math.min(5, Number(own[n]))]})`))) : null,
          el('optgroup', { label: 'Any other skill (untrained)' }, ...R.skills.filter(x => !have.includes(x.name)).map(x => el('option', { value: x.name, selected: f.skill === x.name }, x.name))))),
        field('The work', text('what', 'e.g. Repairs at the harbour forge', 120), null, true),
        daysIn());
    } else if (f.kind === 'research') {
      fields.push(field('What you’re looking into', text('topic', 'e.g. Who built the drowned mill?', 160), null, true),
        field('Where, and how', text('how', 'e.g. The guild library and the harbour taverns', 160), null, true),
        field('Coin spent (optional)', text('spendText', 'e.g. 5 sp for the archivist', 40), 'Fees, bribes, rounds of drinks: comes out of the purse.'),
        daysIn());
    } else if (f.kind === 'faction') {
      const F = factions();
      fields.push(field('Faction', el('select', { class: 'select', onchange: e => { f.faction = e.target.value; render(); } }, el('option', { value: '' }, F.length ? 'Choose…' : 'No factions in the Atlas yet'), ...F.map(x => el('option', { value: x.id, selected: f.faction === x.id }, x.name))), 'Factions your party knows of, from the Atlas.', true),
        field('What you do for them', text('what', 'e.g. Carry letters to the river forts', 160), null, true),
        daysIn());
    } else if (f.kind === 'carouse') {
      fields.push(field('Where', text('where', 'e.g. The Drowned Rat and the dockside taverns', 120), null, true),
        field('Coin spent', text('spendText', 'e.g. 2 gp', 40), 'Comes out of the purse.'),
        daysIn());
    } else {
      fields.push(field('Anything to add (optional)', text('note', 'e.g. At the temple infirmary', 160), null, true), daysIn());
    }
    const save = async () => {
      const w = workOut(c, b, ch, f);
      if (w.loading) return;
      if (w.block) { say(w.block); render(); return; }
      const r = await call(() => sb().rpc('downtime_plan_save', { pid: f.id || null, brk: b.id, ch: ch.id, k: f.kind, d: w.days, p: w.plan, r: w.result, proj: f.id ? null : f.project || null }),
        admin() ? 'Saved and approved.' : 'Sent to your DM.', id);
      if (r) { form = null; render(); }
    };
    paint();
    sendBtn.addEventListener('click', save);
    return el('article', { class: 'dt-plan form' },
      el('div', { class: 'dt-ph' }, el('span', { class: 'dt-kind' }, K.title), f.project ? el('span', { class: 'bs-fine' }, 'Carrying on') : null),
      el('p', { class: 'bs-fine dt-about' }, K.about),
      el('div', { class: 'dt-form' }, ...fields),
      preview,
      el('div', { class: 'tb-actions' },
        sendBtn,
        el('button', { class: 'mini', onclick: () => { form = null; say(''); render(); } }, 'Never mind')));
  }

  /* ---------- the DM answers a plan: the result, a note ---------- */
  function reviewBox(id, c, b, ch, p) {
    const V = review, r = V.r;
    const A = atlasRows();
    const F = A.filter(x => x.kind === 'faction');
    const hidden = A.filter(x => !x.revealed);
    const sign = Math.round(Number(r.coin) || 0) < 0 ? -1 : 1;
    const field = (label, input, hint, wide) => el('label', { class: 'tb-f' + (wide ? ' wide' : '') }, el('span', { class: 'k' }, label), input, hint ? el('span', { class: 'hint' }, hint) : null);
    const coinIn = el('input', { type: 'text', value: r.coin ? fmt(Math.abs(r.coin)) : '', placeholder: 'e.g. 3 gp', 'aria-label': 'Coin',
      onchange: e => { const v = parseCoin(e.target.value); if (v == null) { say('Write the coin like 3 gp 5 sp.'); render(); return; } r.coin = sign * v; } });
    const items = r.items || (r.items = []);
    const st = r.standing || (r.standing = []);
    V.find = V.find || '';
    // the Atlas picker repaints itself as you search and tick, so the rest of the form keeps what's typed
    const revealNote = el('p', { class: 'bs-fine' });
    const revealList = el('div', { class: 'dt-reveal' });
    const paintNote = () => { const ids = r.reveal || []; revealNote.textContent = ids.length ? `When the break closes: ${ids.map(x => (A.find(a => a.id === x) || {}).name || 'an entry').join(', ')}. The Atlas is shared by every campaign.` : ''; };
    const paintReveal = () => {
      const shown = hidden.filter(x => !V.find || x.name.toLowerCase().includes(V.find.toLowerCase())).slice(0, 40);
      revealList.replaceChildren(...(shown.length ? shown.map(x => el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: (r.reveal || []).includes(x.id),
        onchange: e => { const s2 = new Set(r.reveal || []); if (e.target.checked) s2.add(x.id); else s2.delete(x.id); r.reveal = [...s2]; paintNote(); } }), `${x.name} (${(Atlas.KIND[x.kind] || {}).one || x.kind})`))
        : [el('span', { class: 'bs-fine' }, 'Nothing hidden by that name.')]));
    };
    paintNote(); paintReveal();
    const apply = verdict => {
      const out = JSON.parse(JSON.stringify(r));
      out.items = (out.items || []).filter(x => x && String(x.name || '').trim()).map(x => ({ ...x, name: String(x.name).trim(), qty: Math.max(1, parseInt(x.qty, 10) || 1) }));
      if (!out.items.length) delete out.items;
      out.standing = (out.standing || []).filter(x => x && x.faction && Number(x.delta)).map(x => ({ faction: x.faction, delta: Number(x.delta), who: x.who === 'char' ? 'char' : 'party' }));
      if (!out.standing.length) delete out.standing;
      if (out.handout && !String(out.handout.title || '').trim()) delete out.handout;
      if (out.reveal && !out.reveal.length) delete out.reveal;
      if (out.skill && !String(out.skill.name || '').trim()) delete out.skill;
      if (!Math.round(Number(out.coin) || 0)) delete out.coin;
      const okText = { approve: 'Approved.', return: 'Sent back with your note.', decline: 'Turned down.' }[verdict];
      return call(() => sb().rpc('downtime_review', { pid: p.id, verdict, r: out, note: V.note.trim() || null }), okText, id).then(x => { if (x) { review = null; render(); } });
    };
    return el('div', { class: 'dt-review' },
      el('h3', { class: 'dt-rh' }, 'The result'),
      el('div', { class: 'dt-form' },
        field('Purse line', el('input', { type: 'text', maxlength: '200', value: r.label || '', oninput: e => { r.label = e.target.value; } }), null, true),
        el('div', { class: 'tb-f' }, el('span', { class: 'k' }, 'Coin'), el('span', { class: 'dt-coin' },
          el('select', { class: 'select', 'aria-label': 'Paid or spent', onchange: e => { r.coin = Math.abs(Math.round(Number(r.coin) || 0)) * Number(e.target.value); } }, el('option', { value: '1', selected: sign > 0 }, 'They earn'), el('option', { value: '-1', selected: sign < 0 }, 'It costs')), coinIn)),
        r.need != null ? field('Days the whole job takes', el('input', { type: 'number', min: '0.25', step: '0.25', value: String(r.need), oninput: e => { const v = days2(e.target.value); if (v > 0) r.need = v; } }), `This plan: ${dayText(p.days)}${Number(p.before_days) ? `, after ${dayText(p.before_days)}` : ''}.`) : null),
      el('div', { class: 'dt-sub' }, el('span', { class: 'k' }, 'Items'),
        ...items.map((it, i) => el('div', { class: 'dt-row' },
          el('input', { type: 'text', maxlength: '120', value: it.name || '', 'aria-label': 'Item', oninput: e => { it.name = e.target.value; } }),
          el('input', { type: 'number', class: 'num', min: '1', value: String(it.qty || 1), 'aria-label': 'How many', oninput: e => { it.qty = e.target.value; } }),
          el('select', { class: 'select', 'aria-label': 'Where it goes', onchange: e => { it.to = e.target.value; } }, el('option', { value: 'sheet', selected: it.to !== 'stash' }, 'Sheet'), el('option', { value: 'stash', selected: it.to === 'stash' }, 'Stash')),
          el('button', { class: 'mini danger', 'aria-label': `Remove ${it.name || 'item'}`, onclick: () => { items.splice(i, 1); render(); } }, '×'))),
        el('button', { class: 'mini', onclick: () => { items.push({ name: '', qty: 1, to: 'sheet' }); render(); } }, '+ An item')),
      el('div', { class: 'dt-sub' }, el('span', { class: 'k' }, 'Soft skill rank'),
        r.skill ? el('div', { class: 'dt-row' }, el('input', { type: 'text', maxlength: '80', value: r.skill.name || '', 'aria-label': 'Skill', oninput: e => { r.skill.name = e.target.value; } }),
          el('span', { class: 'bs-fine' }, '+1 rank, given by you'), el('button', { class: 'mini danger', onclick: () => { delete r.skill; render(); } }, '×'))
          : el('button', { class: 'mini', onclick: () => { r.skill = { name: '', ranks: 1 }; render(); } }, '+ A rank')),
      el('div', { class: 'dt-sub' }, el('span', { class: 'k' }, 'Standing'),
        ...st.map((s, i) => el('div', { class: 'dt-row' },
          el('select', { class: 'select', 'aria-label': 'Faction', onchange: e => { s.faction = e.target.value; } }, el('option', { value: '' }, F.length ? 'Faction…' : 'No factions in the Atlas'), ...F.map(x => el('option', { value: x.id, selected: s.faction === x.id }, x.name + (x.revealed ? '' : ' (hidden)')))),
          el('select', { class: 'select', 'aria-label': 'Change', onchange: e => { s.delta = Number(e.target.value); } }, ...[3, 2, 1, -1, -2, -3].map(n => el('option', { value: String(n), selected: Number(s.delta) === n }, n > 0 ? `+${n}` : `−${-n}`))),
          el('select', { class: 'select', 'aria-label': 'Whose standing', onchange: e => { s.who = e.target.value; } }, el('option', { value: 'party', selected: s.who !== 'char' }, 'The party'), el('option', { value: 'char', selected: s.who === 'char' }, `${ch.name} only`)),
          el('button', { class: 'mini danger', onclick: () => { st.splice(i, 1); render(); } }, '×'))),
        el('button', { class: 'mini', onclick: () => { st.push({ faction: p.kind === 'faction' ? (p.plan || {}).faction || '' : '', delta: 1, who: 'party' }); render(); } }, '+ A standing change')),
      el('div', { class: 'dt-sub' }, el('span', { class: 'k' }, `A handout for ${ch.name}’s player`),
        r.handout ? el('div', { class: 'dt-hand' },
          el('input', { type: 'text', maxlength: '120', value: r.handout.title || '', placeholder: 'Title, e.g. What the archive holds', 'aria-label': 'Handout title', oninput: e => { r.handout.title = e.target.value; } }),
          el('textarea', { rows: '4', maxlength: '5000', placeholder: 'What they found or heard', 'aria-label': 'Handout text', oninput: e => { r.handout.body = e.target.value; } }, r.handout.body || ''),
          el('button', { class: 'mini danger', onclick: () => { delete r.handout; render(); } }, 'No handout'))
          : el('button', { class: 'mini', onclick: () => { r.handout = { title: p.kind === 'research' ? 'What you found' : p.kind === 'carouse' ? 'What you heard' : '', body: '' }; render(); } }, '+ A handout')),
      el('div', { class: 'dt-sub' }, el('span', { class: 'k' }, 'Reveal in the Atlas'), revealNote,
        hidden.length ? el('input', { type: 'search', placeholder: 'Find a hidden entry', value: V.find, 'aria-label': 'Find a hidden Atlas entry', oninput: e => { V.find = e.target.value; paintReveal(); } }) : el('p', { class: 'bs-fine' }, 'Nothing hidden in the Atlas.'),
        hidden.length ? revealList : null),
      el('div', { class: 'dt-sub' }, el('span', { class: 'k' }, 'Rest'),
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: !!(r.recover && r.recover.hp), onchange: e => { r.recover = { ...(r.recover || {}), hp: e.target.checked }; } }), 'Back to full HP'),
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: !!(r.recover && r.recover.statuses), onchange: e => { r.recover = { ...(r.recover || {}), statuses: e.target.checked }; } }), 'Clear statuses')),
      field('A note to the player (for sending back or turning down)', el('textarea', { rows: '2', maxlength: '600', oninput: e => { V.note = e.target.value; } }, V.note), null, true),
      el('div', { class: 'tb-actions' },
        el('button', { class: 'btn small primary', disabled: busy, onclick: () => apply('approve') }, 'Approve this'),
        el('button', { class: 'btn small', disabled: busy, onclick: () => apply('return') }, 'Send it back'),
        el('button', { class: 'btn small', disabled: busy, onclick: () => apply('decline') }, 'Turn it down'),
        el('button', { class: 'mini', onclick: () => { review = null; render(); } }, 'Close')));
  }

  /* ---------- earlier breaks ---------- */
  function history(id, c) {
    const past = (c.breaks || []).filter(b => b.status === 'closed');
    if (!past.length) return null;
    const cal = CAL(), dm = admin();
    const nameOf = chId => (c.chars.find(x => x.id === chId) || {}).name || 'A character';
    return el('section', { class: 'dt-hist' }, el('h2', { class: 'section-head' }, 'Earlier breaks'),
      ...past.map(b => {
        const ps = plansOf(c, b.id);
        const s = b.summary || {};
        return el('details', { class: 'dt-past' },
          el('summary', {}, el('strong', {}, b.title || `${plural(b.days, 'day')} of downtime`),
            el('span', { class: 'bs-fine' }, ` · ${[b.start_day != null && cal ? `${cal.short(b.start_day)} to ${cal.short(b.start_day + b.days)}` : plural(b.days, 'day'), dm && s.done != null ? `${plural(s.done, 'plan')} landed` : ''].filter(Boolean).join(' · ')}`)),
          ps.length ? el('ul', { class: 'dt-plist' }, ...ps.map(p => el('li', { class: p.status },
            el('strong', {}, `${nameOf(p.character_id)}: ${KIND[p.kind].title}`), planLine(p) ? ` · ${planLine(p)}` : '', ` · ${dayText(p.days)} · `,
            el('span', { class: 'dt-st' }, STATUS[p.status] || p.status), p.outcome ? el('span', { class: 'bs-fine' }, ` ${p.outcome}`) : null,
            dm && p.status === 'short' ? el('button', { class: 'mini', disabled: busy, onclick: () => call(() => sb().rpc('downtime_retry', { pid: p.id }), x => x.data === 'short' ? 'Still short of coin.' : 'Done: it landed.', id) }, 'Try again') : null)))
            : el('p', { class: 'bs-fine' }, 'No plans.'));
      }));
  }

  function rulesBox() {
    return el('details', { class: 'dt-rules' }, el('summary', {}, 'How downtime works'),
      el('ul', {}, ...KINDS.map(([k, t, d]) => el('li', {}, el('strong', {}, `${t}. `), d)),
        el('li', {}, el('strong', {}, 'Approval. '), 'Your DM answers every plan: approved as it is or changed, sent back with a note, or turned down. Nothing happens until the break closes; then everything approved lands at once and the calendar moves on.'),
        el('li', {}, el('strong', {}, 'Long jobs. '), 'Crafting or training that needs more days than the break has carries on in the next one. What you make or learn arrives when the last day is done.')));
  }

  // the home page's line: a break is open
  function homeLine(id) {
    if (!id || !user()) return null;
    const c = C[id];
    if (!c || !c.at) { load(id); return null; }
    const b = openBreak(c);
    if (!b) return null;
    const dm = admin();
    const text = dm ? `${plural(plansOf(c, b.id).filter(p => p.status === 'pending').length, 'plan')} waiting · ${plural(b.days, 'day')} break`
      : c.chars.map(ch => `${ch.name}: ${dayText(usedDays(c, b.id, ch.id))} of ${b.days} planned`).join(' · ') || `${plural(b.days, 'day')} to plan`;
    return el('button', { class: 'yt-line', onclick: () => go({ tab: 'down' }, true) }, el('span', { class: 'k' }, 'Downtime'), el('span', { class: 'v' }, text));
  }
  // the session screen's card: plans waiting and the open break
  function waitingCount(id) {
    const c = C[id];
    if (!c || !c.at) { load(id); return null; }
    const b = openBreak(c);
    return b ? { days: b.days, pending: plansOf(c, b.id).filter(p => p.status === 'pending').length, approved: plansOf(c, b.id).filter(p => p.status === 'approved').length } : { days: 0, pending: 0, approved: 0 };
  }

  if (Notes && Notes.onAuth) Notes.onAuth(() => { for (const k of Object.keys(C)) delete C[k]; form = null; review = null; msg = ''; });

  return { page, load, homeLine, waitingCount, KINDS, PAY, rules: { PAY, TRAIN_DAYS, TUTOR_WEEK } };
};
