/* The story so far (Party → Story), per campaign:
   - Quests: the party's open threads, written and revealed by the DM, with objectives to tick off and links to
     Atlas entries and contracts. Hidden objectives and the DM's note live in quest_secrets (DM only).
   - Timeline: every session in order, with its recap, what happened (saved by the session screen with the recap),
     the in-world date and the night's dice awards.
   - Dice luck: rolls, natural 20s and 1s and the average d20, per character, for the whole campaign.
   - Hall of heroes: retired and fallen characters, with their last sheet.
   - Export: recaps, notes, quests and revealed Atlas entries as markdown files for an Obsidian vault (one .zip).
   The session screen uses tonight() and storyFor() for its dice card and to save a session's story. */
window.HandbookStory = function ({ el, md, state, go, render, Notes, Atlas, Calendar, Creator, moment }) {
  const H = { moment };   // the moment of the night (moment.js)
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const fmtDate = d => d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

  let msg = '', busy = false;
  const C = {};   // per campaign: { quests, secrets, sessions, notes, heroes, luck, contracts, at }
  // a character retired elsewhere (creator.js): the hall needs reloading
  window.addEventListener('hb-story-stale', () => { for (const k of Object.keys(C)) if (C[k]) C[k].at = 0; });
  const VIEWS = [['quests', 'Quests'], ['timeline', 'Timeline'], ['luck', 'Dice luck'], ['heroes', 'Hall of heroes']];

  /* ---------------- loading ---------------- */

  async function load(id, force) {
    const c = C[id] || (C[id] = {});
    if (c.busy || (c.at && !force && Date.now() - c.at < 30000)) return;
    c.busy = true;
    const [q, s, h, k] = await Promise.all([
      sb().from('quests').select('*').eq('campaign_id', id).order('sort', { ascending: true }).order('created_at', { ascending: true }),
      sb().from('sessions').select('id, number, title, played_on, story, created_at').eq('campaign_id', id).order('number', { ascending: false }),
      sb().from('heroes').select('*').eq('campaign_id', id).order('at', { ascending: false }),
      sb().from('contracts').select('id, title, status').eq('campaign_id', id),
    ]);
    c.missing = !!(q.error && /quests|does not exist|schema cache/i.test(String(q.error.message))) || !!(s.error && /story/.test(String(s.error.message)));
    c.quests = q.error ? [] : q.data || [];
    c.sessions = s.error ? (await sb().from('sessions').select('id, number, title, played_on, created_at').eq('campaign_id', id).order('number', { ascending: false })).data || [] : s.data || [];
    c.heroes = h.error ? [] : h.data || [];
    c.contracts = k.error ? [] : k.data || [];
    c.secrets = new Map();
    if (admin() && c.quests.length) {
      const z = await sb().from('quest_secrets').select('*').in('quest_id', c.quests.map(x => x.id));
      if (!z.error) for (const x of z.data || []) c.secrets.set(x.quest_id, x);
    }
    if (c.sessions.length) {
      const n = await sb().from('notes').select('id, session_id, author_id, body, created_at').in('session_id', c.sessions.map(x => x.id)).order('created_at', { ascending: true });
      c.notes = n.error ? [] : n.data || [];
      const p = await sb().from('profiles').select('id, display_name, is_admin');
      c.people = new Map(((p && p.data) || []).map(x => [x.id, x]));
    } else { c.notes = []; c.people = new Map(); }
    c.at = Date.now(); c.busy = false;
    render();
  }

  /* ---------------- dice: stats and awards from the dice log ---------------- */

  function statsOf(rows) {
    const by = new Map();
    let biggest = null;
    for (const r of rows) {
      const d = r.detail || {};
      const p = by.get(r.who) || { who: r.who, rolls: 0, d20: 0, sum: 0, n20: 0, n1: 0 };
      p.rolls++;
      if (d.nat != null) { p.d20++; p.sum += d.nat; if (d.nat === 20) p.n20++; if (d.nat === 1) p.n1++; }
      else if (/damage|attack|hit|bite|strike|smite|bolt|blast/i.test(r.what) && (!biggest || r.total > biggest.total)) biggest = { who: r.who, what: r.what, total: r.total };
      by.set(r.who, p);
    }
    const people = [...by.values()].map(p => ({ ...p, avg: p.d20 ? p.sum / p.d20 : null })).sort((a, b) => b.rolls - a.rolls);
    return { people, biggest, rolls: rows.length };
  }
  function awardsOf(st) {
    const out = [], P = st.people.filter(p => p.who !== 'DM');
    const most = (k, min = 1) => { const top = P.filter(p => p[k] >= min).sort((a, b) => b[k] - a[k] || b.d20 - a.d20)[0]; return top || null; };
    const b = most('n20'); if (b) out.push({ name: 'Blessed dice', who: b.who, why: `${b.n20} natural 20${b.n20 === 1 ? '' : 's'}` });
    const cursed = P.filter(p => p.n1 >= 1).sort((a, b2) => b2.n1 - a.n1 || (a.avg || 20) - (b2.avg || 20))[0];
    if (cursed) out.push({ name: 'Cursed dice of the night', who: cursed.who, why: `${cursed.n1} natural 1${cursed.n1 === 1 ? '' : 's'}` });
    const steady = P.filter(p => p.d20 >= 5).sort((a, b2) => b2.avg - a.avg)[0];
    if (steady && (!b || steady.who !== b.who)) out.push({ name: 'Steadiest hand', who: steady.who, why: `an average d20 of ${steady.avg.toFixed(1)}` });
    if (st.biggest && st.biggest.who !== 'DM') out.push({ name: 'Biggest hit', who: st.biggest.who, why: `${st.biggest.total} on ${st.biggest.what}` });
    const busy2 = P.slice().sort((a, b2) => b2.rolls - a.rolls)[0];
    if (busy2 && busy2.rolls >= 10 && !out.some(x => x.who === busy2.who)) out.push({ name: 'Busiest dice', who: busy2.who, why: `${busy2.rolls} rolls` });
    return out;
  }
  async function rollsSince(id, since, until) {
    let q = sb().from('rolls').select('who, what, total, detail, created_at, hidden').eq('campaign_id', id).order('created_at', { ascending: true }).limit(5000);
    if (since) q = q.gte('created_at', since);
    if (until) q = q.lte('created_at', until);
    const r = await q;
    return r.error ? [] : (r.data || []).filter(x => !x.hidden);
  }
  // the session screen: tonight's dice since the plan's start
  const tonightCache = new Map();
  function tonight(id, since) {
    const key = id + '|' + since;
    const c = tonightCache.get(key);
    if (!c || Date.now() - c.at > 20000) {
      if (!c || !c.busy) {
        const x = { at: Date.now(), busy: true, st: c && c.st };
        tonightCache.set(key, x);
        rollsSince(id, since).then(rows => { x.st = statsOf(rows); x.busy = false; x.at = Date.now(); render(); });
      }
    }
    const st = (tonightCache.get(key) || {}).st;
    return st ? { stats: st, awards: awardsOf(st) } : null;
  }
  function luckTable(st) {
    if (!st.people.length) return el('p', { class: 'd-note' }, 'No rolls yet.');
    return el('table', { class: 'st-luck' },
      el('thead', {}, el('tr', {}, ...['', 'Rolls', 'd20s', 'Average', '20s', '1s'].map(t => el('th', {}, t)))),
      el('tbody', {}, ...st.people.map(p => el('tr', {}, el('th', {}, p.who), el('td', {}, String(p.rolls)), el('td', {}, String(p.d20)),
        el('td', {}, p.avg == null ? '—' : p.avg.toFixed(1)), el('td', { class: p.n20 ? 'good' : '' }, String(p.n20)), el('td', { class: p.n1 ? 'bad' : '' }, String(p.n1))))));
  }
  const awardList = aw => aw.length ? el('ul', { class: 'st-awards' }, ...aw.map(a => el('li', {}, el('strong', {}, a.name), ` · ${a.who} (${a.why})`))) : null;
  // the session screen's card body
  function tonightCard(id, since) {
    const t = tonight(id, since);
    if (!t) return el('p', { class: 'd-note' }, 'Counting tonight’s rolls…');
    return el('div', {}, el('p', { class: 'bs-fine' }, `${t.stats.rolls} roll${t.stats.rolls === 1 ? '' : 's'} since ${new Date(since).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}.`),
      luckTable(t.stats), awardList(t.awards));
  }
  // what the session screen saves with a recap
  async function storyFor(id, plan) {
    const since = plan.since || null;
    const rows = await rollsSince(id, since);
    const st = statsOf(rows);
    const doneQ = await sb().from('quests').select('title, status, done_at').eq('campaign_id', id).neq('status', 'open');
    const quests = doneQ.error ? [] : (doneQ.data || []).filter(q => q.done_at && (!since || q.done_at >= since)).map(q => ({ title: q.title, status: q.status }));
    const day = Calendar && Calendar.today ? Calendar.today(id) : null;
    return {
      postedAt: new Date().toISOString(), since,
      events: (plan.log || []).map(x => ({ kind: x.kind, text: x.text })).slice(-120),
      tally: plan.tally || null,
      stats: { rolls: st.rolls, people: st.people.map(p => ({ who: p.who, rolls: p.rolls, d20: p.d20, avg: p.avg == null ? null : Math.round(p.avg * 10) / 10, n20: p.n20, n1: p.n1 })), biggest: st.biggest },
      awards: awardsOf(st), quests, day: day == null ? null : day,
    };
  }
  function awardsMd(aw) { return aw.length ? `**Awards:** ${aw.map(a => `${a.name}: ${a.who} (${a.why})`).join('; ')}` : ''; }

  /* ---------------- quests ---------------- */

  let qEdit = null;   // { id|null, title, summary, objectives: [{id,text,done,hidden}], revealed, note, atlas: [ids], contracts: [ids] }
  function startQuest(q, c) {
    if (!q) { qEdit = { id: null, title: '', summary: '', objectives: [], revealed: false, note: '', atlas: [], contracts: [] }; return; }
    const sec = c.secrets.get(q.id) || { note: '', objectives: [] };
    qEdit = { id: q.id, title: q.title, summary: q.summary, revealed: q.revealed, note: sec.note,
      objectives: [...(q.objectives || []).map(o => ({ ...o, hidden: false })), ...(sec.objectives || []).map(o => ({ ...o, hidden: true }))].sort((a, b) => (a.n || 0) - (b.n || 0)),
      atlas: (q.links && q.links.atlas) || [], contracts: (q.links && q.links.contracts) || [] };
  }
  async function saveQuest(id) {
    const e = qEdit;
    if (!e.title.trim()) { msg = 'Give the quest a name.'; render(); return; }
    busy = true; msg = ''; render();
    const objs = e.objectives.filter(o => o.text.trim()).map((o, n) => ({ id: o.id || uid(), text: o.text.trim().slice(0, 300), done: !!o.done, n, hidden: !!o.hidden }));
    const row = { campaign_id: id, title: e.title.trim().slice(0, 120), summary: e.summary.slice(0, 4000), revealed: !!e.revealed,
      objectives: objs.filter(o => !o.hidden).map(({ hidden, ...o }) => o), links: { atlas: e.atlas.slice(0, 20), contracts: e.contracts.slice(0, 20) } };
    const r = e.id ? await sb().from('quests').update(row).eq('id', e.id).select('id').single() : await sb().from('quests').insert(row).select('id').single();
    if (r.error) { busy = false; msg = friendly(r.error); render(); return; }
    const s = await sb().from('quest_secrets').upsert({ quest_id: r.data.id, note: e.note.slice(0, 8000), objectives: objs.filter(o => o.hidden).map(({ hidden, ...o }) => o) });
    busy = false; qEdit = null;
    msg = s.error ? friendly(s.error) : '';
    await load(id, true);
  }
  async function questSet(id, q, patch) {
    const r = await sb().from('quests').update(patch).eq('id', q.id);
    if (r.error) { msg = friendly(r.error); render(); return; }
    Object.assign(q, patch); render();
  }
  async function revealObjective(id, q, o) {
    const c = C[id], sec = c.secrets.get(q.id);
    if (!sec) return;
    const objs = [...(q.objectives || []), { id: o.id, text: o.text, done: !!o.done, n: o.n }].sort((a, b) => (a.n || 0) - (b.n || 0));
    const r = await sb().from('quests').update({ objectives: objs }).eq('id', q.id);
    if (r.error) { msg = friendly(r.error); render(); return; }
    const left = (sec.objectives || []).filter(x => x.id !== o.id);
    await sb().from('quest_secrets').update({ objectives: left }).eq('quest_id', q.id);
    q.objectives = objs; sec.objectives = left; render();
  }
  function questEditor(id, c) {
    const e = qEdit;
    const atlasRows = Atlas && Atlas.api ? (Atlas.api.rows() || []) : [];
    if (Atlas && Atlas.api && !Atlas.api.rows()) Atlas.api.load();
    const inp = (k, attrs = {}) => el('input', Object.assign({ type: 'text', class: 'st-in', value: e[k], oninput: ev => { e[k] = ev.target.value; } }, attrs));
    const pickList = (label, all, key, nameOf) => el('div', { class: 'st-links' }, el('span', { class: 'k' }, label),
      ...e[key].map(x => { const it = all.find(a => a.id === x); return el('span', { class: 'st-chip' }, it ? nameOf(it) : '(gone)', el('button', { type: 'button', class: 'mini', 'aria-label': `Remove ${it ? nameOf(it) : 'link'}`, onclick: () => { e[key] = e[key].filter(y => y !== x); render(); } }, '×')); }),
      all.filter(a => !e[key].includes(a.id)).length ? el('select', { class: 'select', 'aria-label': `Add ${label.toLowerCase()}`, onchange: ev => { if (ev.target.value) { e[key].push(ev.target.value); render(); } } },
        el('option', { value: '' }, '+ Add…'), ...all.filter(a => !e[key].includes(a.id)).map(a => el('option', { value: a.id }, nameOf(a)))) : null);
    return el('div', { class: 'st-edit' },
      el('h2', { class: 'section-head' }, e.id ? 'Change the quest' : 'New quest'),
      el('label', { class: 'st-f' }, el('span', { class: 'k' }, 'Name'), inp('title', { maxlength: 120 })),
      el('label', { class: 'st-f' }, el('span', { class: 'k' }, 'What the party knows'), el('textarea', { class: 'st-in', rows: 4, maxlength: 4000, oninput: ev => { e.summary = ev.target.value; } }, e.summary),
        el('span', { class: 'hint' }, 'Write [[An Atlas entry]] to link to it.')),
      el('div', { class: 'st-f' }, el('span', { class: 'k' }, 'Objectives'),
        ...e.objectives.map((o, i) => el('div', { class: 'st-obj' },
          el('input', { type: 'checkbox', checked: !!o.done, 'aria-label': `Objective ${i + 1} done`, onchange: ev => { o.done = ev.target.checked; } }),
          el('input', { type: 'text', class: 'st-in', value: o.text, 'aria-label': `Objective ${i + 1}`, maxlength: 300, oninput: ev => { o.text = ev.target.value; } }),
          el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: !!o.hidden, onchange: ev => { o.hidden = ev.target.checked; } }), ' Hidden'),
          el('button', { type: 'button', class: 'mini', 'aria-label': `Remove objective ${i + 1}`, onclick: () => { e.objectives.splice(i, 1); render(); } }, '×'))),
        el('button', { type: 'button', class: 'btn small', onclick: () => { e.objectives.push({ id: uid(), text: '', done: false, hidden: false }); render(); } }, '+ Add an objective'),
        el('span', { class: 'hint' }, 'Hidden objectives stay off the players’ screens until you reveal them.')),
      pickList('Atlas entries', atlasRows, 'atlas', a => a.name),
      pickList('Contracts', c.contracts || [], 'contracts', a => a.title),
      el('label', { class: 'st-f' }, el('span', { class: 'k' }, 'Your note (only you see it)'), el('textarea', { class: 'st-in', rows: 3, maxlength: 8000, oninput: ev => { e.note = ev.target.value; } }, e.note)),
      el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: !!e.revealed, onchange: ev => { e.revealed = ev.target.checked; } }), ' The party knows about this quest'),
      el('div', { class: 'st-btns' },
        el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => saveQuest(id) }, busy ? 'Saving…' : 'Save'),
        el('button', { type: 'button', class: 'btn small ghost', onclick: () => { qEdit = null; render(); } }, 'Cancel')));
  }
  const linkedMd = text => {
    const rows = (Atlas && Atlas.api && Atlas.api.rows()) || [];
    const names = new Map(rows.map(r => [r.name.toLowerCase(), r]));
    return md(String(text || '').replace(/\[\[([^\]]{1,120})\]\]/g, (m, t) => { const [a, b] = t.split('|'); const hit = names.get(a.trim().toLowerCase()); return hit ? `[${(b || a).trim()}](#tab=atlas&ent=${hit.id})` : (b || a).trim(); }));
  };
  function questCard(id, c, q) {
    const sec = c.secrets.get(q.id);
    const objs = [...(q.objectives || []).map(o => ({ ...o })), ...(admin() && sec ? (sec.objectives || []).map(o => ({ ...o, hidden: true })) : [])].sort((a, b) => (a.n || 0) - (b.n || 0));
    const atlasRows = (Atlas && Atlas.api && Atlas.api.rows()) || [];
    const links = [...((q.links && q.links.atlas) || []).map(x => atlasRows.find(a => a.id === x)).filter(Boolean).map(a => el('a', { class: 'st-chip', href: `#tab=atlas&ent=${a.id}` }, a.name)),
      ...((q.links && q.links.contracts) || []).map(x => (c.contracts || []).find(a => a.id === x)).filter(Boolean).map(a => el('a', { class: 'st-chip', href: `#tab=jobs&job=${a.id}` }, `Contract: ${a.title}`))];
    const toggle = async o => {
      if (!admin()) return;
      if (o.hidden) { const so = sec.objectives.find(x => x.id === o.id); so.done = !so.done; await sb().from('quest_secrets').update({ objectives: sec.objectives }).eq('quest_id', q.id); render(); return; }
      await questSet(id, q, { objectives: q.objectives.map(x => x.id === o.id ? { ...x, done: !x.done } : x) });
    };
    return el('article', { class: 'st-quest' + (q.status !== 'open' ? ' closed' : '') + (q.revealed ? '' : ' hid') },
      el('header', {}, el('h3', {}, q.title),
        q.status !== 'open' ? el('span', { class: 'st-badge ' + q.status }, q.status === 'done' ? 'Done' : 'Failed') : null,
        !q.revealed ? el('span', { class: 'st-badge hid' }, 'Hidden') : null),
      q.summary ? el('div', { class: 'prose st-sum', html: linkedMd(q.summary) }) : null,
      objs.length ? el('ul', { class: 'st-objs' }, ...objs.map(o => el('li', { class: (o.done ? 'done' : '') + (o.hidden ? ' hid' : '') },
        admin() ? el('input', { type: 'checkbox', checked: !!o.done, 'aria-label': `${o.text}: done`, onchange: () => toggle(o) }) : el('span', { class: 'st-tick', 'aria-hidden': 'true' }, o.done ? '✓' : '○'),
        el('span', {}, o.text, o.done && !admin() ? el('span', { class: 'sr-only' }, ' (done)') : null),
        o.hidden ? [el('span', { class: 'st-badge hid' }, 'Hidden'), el('button', { type: 'button', class: 'mini', onclick: () => revealObjective(id, q, o) }, 'Reveal')] : null))) : null,
      links.length ? el('div', { class: 'st-linkrow' }, ...links) : null,
      admin() && sec && sec.note ? el('p', { class: 'st-note' }, el('strong', {}, 'Your note: '), sec.note) : null,
      admin() ? el('div', { class: 'st-btns' },
        el('button', { type: 'button', class: 'mini', onclick: () => { startQuest(q, c); render(); } }, 'Change'),
        q.revealed ? el('button', { type: 'button', class: 'mini', onclick: () => questSet(id, q, { revealed: false }) }, 'Hide') : el('button', { type: 'button', class: 'mini', onclick: () => questSet(id, q, { revealed: true }) }, 'Reveal'),
        q.status === 'open'
          ? [el('button', { type: 'button', class: 'mini', onclick: () => questSet(id, q, { status: 'done', done_at: new Date().toISOString() }) }, 'Done'),
            el('button', { type: 'button', class: 'mini', onclick: () => questSet(id, q, { status: 'failed', done_at: new Date().toISOString() }) }, 'Failed')]
          : el('button', { type: 'button', class: 'mini', onclick: () => questSet(id, q, { status: 'open', done_at: null }) }, 'Reopen'),
        el('button', { type: 'button', class: 'mini danger', onclick: async () => { if (!confirm(`Delete “${q.title}” for good?`)) return; await sb().from('quests').delete().eq('id', q.id); await load(id, true); } }, 'Delete')) : null);
  }
  function questsView(id, c) {
    const open = c.quests.filter(q => q.status === 'open'), closed = c.quests.filter(q => q.status !== 'open');
    return el('div', {},
      admin() && !qEdit ? el('div', { class: 'st-btns' }, el('button', { type: 'button', class: 'btn small primary', onclick: () => { startQuest(null, c); render(); } }, '+ New quest')) : null,
      admin() && qEdit ? questEditor(id, c) : null,
      !c.quests.length ? el('div', { class: 'empty' }, el('strong', {}, 'No quests yet'), admin() ? 'Write the party’s open threads here and reveal them as they learn of them.' : 'As your party takes on quests, the DM adds them here.') : null,
      ...open.map(q => questCard(id, c, q)),
      closed.length ? el('details', { class: 'st-closed' }, el('summary', {}, `Finished · ${closed.length}`), ...closed.map(q => questCard(id, c, q))) : null);
  }
  // the home page: the open quests the party knows about
  function homeLine(id) {
    const vote = H.moment && H.moment() && id ? H.moment().voteCard(id) : null;   // the moment of the night (moment.js)
    const q = questLine(id);
    return vote && q ? [vote, q] : vote || q;
  }
  function questLine(id) {
    const c = C[id];
    if (!c || !c.at) { if (id && user()) load(id); return null; }
    const open = c.quests.filter(q => q.status === 'open' && q.revealed);
    if (!open.length) return null;
    return el('div', { class: 'hm-quests' }, el('span', { class: 'k' }, 'Open quests'),
      ...open.slice(0, 4).map(q => el('a', { href: '#tab=story&pick=quests', class: 'st-chip' }, q.title)), open.length > 4 ? el('span', { class: 'bs-fine' }, ` and ${open.length - 4} more`) : null);
  }

  /* ---------------- timeline ---------------- */

  const EV = { fight: 'Fights', reveal: 'Discovered', coin: 'Coin', item: 'Handed out', level: 'Levels', handout: 'Handouts', contract: 'Contracts' };
  function timelineView(id, c) {
    if (!c.sessions.length) return el('div', { class: 'empty' }, el('strong', {}, 'No sessions yet'), 'Each session the DM posts a recap for appears here, with what happened in it.');
    const isDm = p => { const x = c.people.get(p); return x && x.is_admin; };
    return el('ol', { class: 'st-time' }, ...c.sessions.map(s => {
      const st = s.story || {};
      const recaps = c.notes.filter(n => n.session_id === s.id && isDm(n.author_id));
      const others = c.notes.filter(n => n.session_id === s.id && !isDm(n.author_id)).length;
      const groups = {};
      for (const e of st.events || []) (groups[e.kind] = groups[e.kind] || []).push(e.text);
      const date = Calendar && st.day != null && Calendar.dateText ? Calendar.dateText(st.day) : '';
      return el('li', { class: 'st-sess' },
        el('div', { class: 'st-dot', 'aria-hidden': 'true' }),
        el('header', {}, el('h3', {}, `Session ${s.number}${s.title ? ': ' + s.title : ''}`),
          el('span', { class: 'bs-fine' }, [fmtDate(s.played_on || s.created_at), date].filter(Boolean).join(' · '))),
        ...recaps.map(n => el('div', { class: 'prose st-recap', html: linkedMd(n.body) })),
        Object.keys(groups).length ? el('dl', { class: 'st-ev' }, ...Object.entries(groups).flatMap(([k, xs]) => [el('dt', {}, EV[k] || k), el('dd', {}, xs.join('; '))])) : null,
        (st.quests || []).length ? el('p', { class: 'st-qdone' }, el('strong', {}, 'Quests: '), st.quests.map(q => `${q.title} (${q.status === 'done' ? 'done' : 'failed'})`).join('; ')) : null,
        st.tally && (st.tally.dealt || (st.tally.downed || []).length) ? el('p', { class: 'bs-fine' }, [st.tally.dealt ? `${st.tally.dealt} damage dealt to monsters` : '', (st.tally.downed || []).length ? `${st.tally.downed.length} downed (${st.tally.downed.slice(0, 8).join(', ')}${st.tally.downed.length > 8 ? '…' : ''})` : ''].filter(Boolean).join(' · ')) : null,
        st.moment && st.moment.text ? el('p', { class: 'st-moment' }, el('strong', {}, 'Moment of the night: '), st.moment.text, st.moment.of ? el('span', { class: 'bs-fine' }, ` (${st.moment.votes} of ${st.moment.of} vote${st.moment.of === 1 ? '' : 's'})`) : null) : null,
        awardList(st.awards || []),
        others ? el('a', { class: 'bs-fine', href: `#tab=notes&ses=${s.id}` }, `${others} note${others === 1 ? '' : 's'} from the party`) : null);
    }));
  }

  /* ---------------- dice luck for the whole campaign ---------------- */

  function luckView(id, c) {
    if (!c.luck && !c.luckBusy) { c.luckBusy = true; rollsSince(id, null).then(rows => { c.luck = statsOf(rows); c.luckBusy = false; render(); }); }
    if (!c.luck) return el('p', { class: 'd-note' }, 'Counting every roll in the campaign…');
    const aw = awardsOf(c.luck);
    return el('div', {}, el('p', { class: 'd-note' }, `${c.luck.rolls} roll${c.luck.rolls === 1 ? '' : 's'} in this campaign’s dice log (secret rolls aren’t counted). The average d20 is 10.5.`),
      luckTable(c.luck), aw.length ? el('h3', { class: 'cc-h3' }, 'Over the whole campaign') : null, awardList(aw));
  }

  /* ---------------- Hall of heroes ---------------- */

  let heroOpen = '';
  const cardLine = data => { const k = Creator && Creator.cardOf ? Creator.cardOf(data) : null; return k ? { line: [k.race, (k.classes || []).map(x => x.c).join(' / ')].filter(Boolean).join(' '), level: k.level } : null; };
  function heroesView(id, c) {
    if (!c.heroes.length) return el('div', { class: 'empty' }, el('strong', {}, 'The hall is empty'), 'When a character retires or falls, its player or the DM can give it a place here from the character’s sheet (the ⋯ menu). Its last sheet is kept.');
    return el('div', { class: 'st-heroes' }, ...c.heroes.map(h => {
      const card = cardLine(h.data);
      const who = c.people && c.people.get(h.owner_id);
      return el('article', { class: 'st-hero ' + h.fate },
        el('header', {}, el('h3', {}, h.name), el('span', { class: 'st-badge ' + h.fate }, h.fate === 'fallen' ? 'Fallen' : 'Retired')),
        el('p', { class: 'st-hline' }, [card && card.line, card && card.level != null ? `Level ${card.level}` : '', who ? `played by ${who.display_name}` : '', fmtDate(h.at)].filter(Boolean).join(' · ')),
        h.note ? el('blockquote', { class: 'st-epitaph' }, h.note) : null,
        el('div', { class: 'st-btns' },
          el('button', { type: 'button', class: 'mini', 'aria-expanded': String(heroOpen === h.id), onclick: () => { heroOpen = heroOpen === h.id ? '' : h.id; render(); } }, heroOpen === h.id ? 'Hide their last sheet' : 'Their last sheet'),
          Creator && Creator.sagaOf ? el('button', { type: 'button', class: 'mini', 'aria-expanded': String(heroOpen === 'saga:' + h.id), onclick: () => { heroOpen = heroOpen === 'saga:' + h.id ? '' : 'saga:' + h.id; render(); } }, heroOpen === 'saga:' + h.id ? 'Hide their saga' : 'Their saga') : null,
          admin() ? el('button', { type: 'button', class: 'mini danger', onclick: async () => { if (!confirm(`Take ${h.name} out of the hall? The character itself isn’t touched.`)) return; await sb().from('heroes').delete().eq('id', h.id); await load(id, true); } }, 'Remove') : null),
        heroOpen === h.id && Creator && Creator.sheetOf ? el('div', { class: 'st-sheet' }, Creator.sheetOf(h.data)) : null,
        heroOpen === 'saga:' + h.id && Creator && Creator.sagaOf ? el('div', { class: 'st-sheet' }, Creator.sagaOf(h.data, h.character_id, id)) : null);
    }));
  }

  /* ---------------- export for Obsidian (a .zip of markdown files, made in the browser) ---------------- */

  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files) {
    const enc = new TextEncoder(), parts = [], dir = [];
    let off = 0;
    const u16 = n => [n & 255, (n >>> 8) & 255], u32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
    for (const f of files) {
      const name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
      const head = [0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)];
      parts.push(new Uint8Array(head), name, data);
      dir.push([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)], name);
      off += head.length + name.length + data.length;
    }
    let dsize = 0;
    for (const d of dir) { const a = d instanceof Uint8Array ? d : new Uint8Array(d); parts.push(a); dsize += a.length; }
    parts.push(new Uint8Array([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length), ...u32(dsize), ...u32(off), 0, 0]));
    return new Blob(parts, { type: 'application/zip' });
  }
  const safe = s => String(s || 'Untitled').replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled';
  async function exportVault(id, campName) {
    const c = C[id];
    busy = true; msg = 'Gathering…'; render();
    try {
      if (Atlas && Atlas.api && !Atlas.api.rows()) await Atlas.api.load();
      const atlasRows = ((Atlas && Atlas.api && Atlas.api.rows()) || []).filter(r => r.revealed && (!r.campaign_id || r.campaign_id === id));
      const files = [], root = safe(campName || 'Campaign');
      const isDm = p => { const x = c.people.get(p); return x && x.is_admin; };
      for (const s of c.sessions.slice().reverse()) {
        const st = s.story || {}, ns = c.notes.filter(n => n.session_id === s.id);
        const date = Calendar && st.day != null && Calendar.dateText ? Calendar.dateText(st.day) : '';
        const lines = [`---`, `session: ${s.number}`, s.played_on ? `played: ${s.played_on}` : null, date ? `in-world: "${date}"` : null, `tags: [session]`, `---`, '',
          `# Session ${s.number}${s.title ? ': ' + s.title : ''}`, ''];
        for (const n of ns) lines.push(isDm(n.author_id) ? '## Recap' : `## Notes from ${(c.people.get(n.author_id) || {}).display_name || 'a player'}`, '', n.body, '');
        const groups = {}; for (const e of st.events || []) (groups[e.kind] = groups[e.kind] || []).push(e.text);
        if (Object.keys(groups).length) { lines.push('## What happened', ''); for (const [k, xs] of Object.entries(groups)) lines.push(`- **${EV[k] || k}:** ${xs.join('; ')}`); lines.push(''); }
        if ((st.awards || []).length) lines.push(awardsMd(st.awards), '');
        if (st.moment && st.moment.text) lines.push(`**Moment of the night:** ${st.moment.text}`, '');
        files.push({ name: `${root}/Sessions/Session ${String(s.number).padStart(3, '0')}.md`, text: lines.filter(x => x !== null).join('\n') });
      }
      for (const q of c.quests.filter(x => x.revealed)) {
        const lines = ['---', `status: ${q.status}`, 'tags: [quest]', '---', '', `# ${q.title}`, '', q.summary || '', ''];
        if ((q.objectives || []).length) { lines.push('## Objectives', ''); for (const o of q.objectives) lines.push(`- [${o.done ? 'x' : ' '}] ${o.text}`); lines.push(''); }
        const al = ((q.links && q.links.atlas) || []).map(x => atlasRows.find(a => a.id === x)).filter(Boolean);
        if (al.length) lines.push('## Linked', '', ...al.map(a => `- [[${safe(a.name)}]]`), '');
        files.push({ name: `${root}/Quests/${safe(q.title)}.md`, text: lines.join('\n') });
      }
      for (const a of atlasRows) {
        files.push({ name: `${root}/Atlas/${safe(a.name)}.md`, text: ['---', `kind: ${a.kind}`, a.region ? `region: "${a.region}"` : null, `tags: [atlas, ${a.kind}]`, '---', '', `# ${a.name}`, '', a.summary || ''].filter(x => x !== null).join('\n') });
      }
      for (const h of c.heroes) {
        const card = cardLine(h.data);
        files.push({ name: `${root}/Hall of heroes/${safe(h.name)}.md`, text: ['---', `fate: ${h.fate}`, 'tags: [hero]', '---', '', `# ${h.name}`, '', card ? `${card.line || ''} · Level ${card.level}` : '', '', h.note ? `> ${h.note}` : ''].join('\n') });
      }
      files.push({ name: `${root}/${root}.md`, text: [`# ${campName || 'Campaign'}`, '', `Exported from the Player's Handbook on ${fmtDate(new Date())}.`, '',
        '## Sessions', ...c.sessions.slice().reverse().map(s => `- [[Session ${String(s.number).padStart(3, '0')}]]`), '',
        '## Quests', ...c.quests.filter(x => x.revealed).map(q => `- [[${safe(q.title)}]]${q.status !== 'open' ? ` (${q.status})` : ''}`), '',
        '## Atlas', ...atlasRows.map(a => `- [[${safe(a.name)}]]`)].join('\n') });
      const blob = zip(files);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `${root} (Obsidian).zip`;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      msg = `Downloaded ${files.length} files. Unzip the folder into your Obsidian vault.`;
    } catch (e) { msg = friendly(e); }
    busy = false; render();
  }

  /* ---------------- the page ---------------- */

  function page(box, meta, ctx) {
    meta.textContent = '';
    if (!ctx.gate(box, 'The story so far', 'Your campaign’s quests, sessions, dice luck and hall of heroes. Sign in to read it.')) return;
    const id = ctx.campId(), camp = (ctx.camps() || []).find(x => x.id === id);
    if (!C[id] || !C[id].at) { load(id); box.replaceChildren(el('div', { class: 'empty' }, 'Opening the story so far…')); return; }
    load(id);
    const c = C[id];
    const view = VIEWS.some(([k]) => k === state.pick) ? state.pick : 'quests';
    const body = view === 'timeline' ? timelineView(id, c) : view === 'luck' ? luckView(id, c) : view === 'heroes' ? heroesView(id, c) : questsView(id, c);
    box.replaceChildren(el('div', { class: 'st' },
      el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'The story so far'), ctx.campSel()),
      c.missing ? el('p', { class: 'notes-msg' }, admin() ? 'Run the latest supabase/setup.sql to switch on quests, the timeline and the hall of heroes.' : 'The DM hasn’t switched this on yet.') : null,
      el('div', { class: 'st-views', role: 'group', 'aria-label': 'What to show' }, ...VIEWS.map(([k, t]) =>
        el('button', { type: 'button', class: 'chip', 'aria-pressed': String(view === k), onclick: () => { qEdit = null; msg = ''; go({ pick: k }, false); } }, t))),
      msg ? el('p', { class: 'notes-msg', role: 'status' }, msg) : null,
      H.moment && H.moment() ? H.moment().voteCard(id) : null,   // the moment of the night, while a vote is open (moment.js)
      body,
      el('div', { class: 'st-export' }, el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: () => exportVault(id, camp && camp.name) }, 'Download for Obsidian'),
        el('span', { class: 'bs-fine' }, 'Recaps, notes, quests, revealed Atlas entries and the hall of heroes as markdown, with [[links]] that work in Obsidian.'))));
    document.title = 'The story so far · Player’s Handbook';
  }

  return { page, load, homeLine, tonight, tonightCard, storyFor, awardsMd, statsOf, awardsOf, zip };
};
