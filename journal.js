/* The party's monster journal (Party → Journal). The bestiary stays the DM's; the journal is what the party has
   learned about the creatures it has met. The DM adds a creature, from the combat tracker (a box on each creature's
   card there) or on this page, and reveals what they choose: its name, what it looks like, what it's weak to, resists
   or shrugs off, and anything else (after a fight or a good lore check). Until the name is revealed the party sees
   "Unknown creature" and what it looked like. Players write their own notes on any entry they can see.
   Tables (supabase/setup.sql): monster_journal, monster_journal_refs (which bestiary creature, DM only),
   monster_journal_notes. */
window.HandbookJournal = function (H) {
  'use strict';
  const { el, state, Notes } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const render = () => H.render && H.render();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missingErr = e => /monster_journal|does not exist|schema cache/i.test(String((e && e.message) || e || ''));
  const SETUP = 'Run the latest supabase/setup.sql in Supabase first: it adds the monster journal.';
  const uid = () => Math.random().toString(36).slice(2, 10);

  // what a fact is
  const KINDS = [['kind', 'What it is'], ['weak', 'Weak to'], ['resist', 'Resists'], ['immune', 'Immune to'], ['trait', 'Known for'], ['stat', 'Numbers'], ['note', 'Also']];
  const KIND = Object.fromEntries(KINDS);

  /* ---------- data, per campaign ---------- */
  const C = {};   // campaign → { at, busy, rows, refs: Map(entry → ref), notes: Map(entry → [..]), people: Map, err, missing }
  async function load(camp, force) {
    if (!camp || !sb() || !user()) return;
    const c = C[camp] || (C[camp] = { at: 0, busy: false, rows: null, refs: new Map(), notes: new Map(), people: new Map() });
    if (c.busy || (c.at && !force)) return;
    c.busy = true;
    const [r, n, p, f] = await Promise.all([
      sb().from('monster_journal').select('id, name, seen_as, facts, shown, met, created_at, updated_at').eq('campaign_id', camp).order('updated_at', { ascending: false }),
      sb().from('monster_journal_notes').select('id, entry_id, author_id, character_id, char_name, body, created_at').order('created_at', { ascending: true }),
      sb().from('profiles').select('id, display_name'),
      admin() ? sb().from('monster_journal_refs').select('entry_id, ref').eq('campaign_id', camp) : Promise.resolve({ data: [] }),
    ]);
    c.busy = false; c.at = Date.now();
    if (r.error) { c.missing = missingErr(r.error); c.err = c.missing ? '' : friendly(r.error); c.rows = []; render(); return; }
    c.missing = false; c.err = '';
    c.rows = r.data || [];
    const ids = new Set(c.rows.map(x => x.id));
    c.notes = new Map();
    for (const x of (n && n.data) || []) if (ids.has(x.entry_id)) { if (!c.notes.has(x.entry_id)) c.notes.set(x.entry_id, []); c.notes.get(x.entry_id).push(x); }
    c.people = new Map(((p && p.data) || []).map(x => [x.id, x.display_name]));
    c.refs = new Map(((f && f.data) || []).map(x => [x.entry_id, x.ref]));
    render();
  }
  const entryOfRef = (camp, ref) => { const c = C[camp]; if (!c || !c.rows) return null; for (const [e, r] of c.refs) if (r === ref) return c.rows.find(x => x.id === e) || null; return null; };

  let msg = '', msgOk = false, busy = false;
  const say = (t, ok) => { msg = t; msgOk = !!ok; };
  async function run(p, done) {
    busy = true; render();
    let r; try { r = await p; } catch (e) { r = { error: e }; }
    busy = false;
    if (r && r.error) { say(missingErr(r.error) ? SETUP : friendly(r.error)); render(); return null; }
    if (done) say(done, true);
    return r || {};
  }

  /* ---------- DM: make, change, reveal ---------- */
  async function addEntry(camp, o) {
    const row = { campaign_id: camp, name: o.name ? String(o.name).trim().slice(0, 80) || null : null, seen_as: o.seen_as ? String(o.seen_as).trim().slice(0, 300) || null : null,
      facts: o.facts || [], shown: o.shown !== false, met: 1 };
    const r = await run(sb().from('monster_journal').insert(row).select('id').single());
    if (!r || !r.data) return null;
    if (o.ref) await sb().from('monster_journal_refs').insert({ entry_id: r.data.id, campaign_id: camp, ref: String(o.ref).slice(0, 120) });
    say(`${row.name || 'An unknown creature'} is in the party’s journal${row.shown ? '' : ' (hidden for now)'}.`, true);
    await load(camp, true);
    return r.data.id;
  }
  async function patch(camp, e, ch, done) {
    const r = await run(sb().from('monster_journal').update(ch).eq('id', e.id), done);
    if (r) await load(camp, true);
    return !!r;
  }
  const addFact = (camp, e, k, t) => {
    t = String(t || '').trim().slice(0, 200);
    if (!t) return Promise.resolve(false);
    if ((e.facts || []).some(f => f.k === k && f.t.toLowerCase() === t.toLowerCase())) { say('The party already knows that.', true); render(); return Promise.resolve(false); }
    return patch(camp, e, { facts: [...(e.facts || []), { id: uid(), k, t, at: new Date().toISOString() }] }, `Revealed: ${KIND[k]} ${t}.`);
  };
  const dropFact = (camp, e, id) => patch(camp, e, { facts: (e.facts || []).filter(f => f.id !== id) }, 'Taken out of the journal.');

  /* ---------- players: notes ---------- */
  const draft = new Map();   // entry → text
  const asWho = new Map();   // entry → character id
  async function addNote(camp, e, mine) {
    const body = (draft.get(e.id) || '').trim();
    if (!body) return;
    const cid = asWho.has(e.id) ? asWho.get(e.id) : (mine[0] ? mine[0].id : '');
    const ch = cid ? mine.find(r => r.id === cid) : null;
    const r = await run(sb().from('monster_journal_notes').insert({ entry_id: e.id, body: body.slice(0, 1000), character_id: cid || null, char_name: ch ? String(ch.name || '').slice(0, 80) || null : null }), 'Note added.');
    if (r) { draft.delete(e.id); await load(camp, true); }
  }
  async function dropNote(camp, n) {
    const r = await run(sb().from('monster_journal_notes').delete().eq('id', n.id), 'Note removed.');
    if (r) await load(camp, true);
  }

  /* ---------- the page ---------- */
  let find = '', editing = '', newOpen = false, delAsk = '';
  const NEW = { name: '', seen_as: '', shown: true };
  const factDraft = new Map();   // entry → { k, t }
  let lastShown = 0;
  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Monster journal · Player’s Handbook';
    if (!ctx.gate(box, 'Monster journal', 'What your party has learned about the creatures it has met. Sign in to see it.')) return;
    const camp = ctx.campId();
    const back = Date.now() - lastShown > 3000;
    lastShown = Date.now();
    const c = C[camp];
    if (!c || !c.at) { load(camp); box.replaceChildren(el('div', { class: 'empty' }, 'Opening the journal…')); return; }
    if (back) load(camp, true);
    const dm = admin();
    const mine = ((H.Creator && H.Creator.mine && H.Creator.mine()) || []).filter(r => r.campaign_id === camp);
    const q = find.trim().toLowerCase();
    const rows = (c.rows || []).filter(e => !q || [e.name, e.seen_as, ...(e.facts || []).map(f => f.t), ...((c.notes.get(e.id) || []).map(n => n.body))].join(' ').toLowerCase().includes(q));
    const search = el('input', { type: 'search', class: 'jr-find', placeholder: 'Find a creature, or what you noted (fire, undead…)', 'aria-label': 'Find in the journal', value: find });
    search.addEventListener('input', () => { find = search.value; const at = search.selectionStart; render(); const s2 = document.querySelector('.jr-find'); if (s2) { s2.focus(); try { s2.setSelectionRange(at, at); } catch (e) { /* fine */ } } });
    box.replaceChildren(el('div', { class: 'tb-list jr' },
      el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'Monster journal'), ctx.campSel()),
      c.missing ? el('p', { class: 'notes-msg' }, dm ? SETUP : 'Your DM hasn’t switched this on yet.') : null,
      c.err ? el('p', { class: 'notes-msg' }, c.err) : null,
      msg ? el('p', { class: 'notes-msg' + (msgOk ? ' ok' : ''), role: 'status' }, msg) : null,
      c.missing ? null : el('p', { class: 'd-note' }, dm
        ? 'What the party knows about the creatures it has met. Add one here or from its card in the combat tracker, then reveal its name, what it’s weak to, and the rest as they learn it. Players add their own notes.'
        : 'What your party knows about the creatures it has met. Your DM fills in what you learn; add your own notes to any entry.'),
      c.missing ? null : (c.rows || []).length > 3 ? search : null,
      c.missing ? null : rows.length ? el('div', { class: 'jr-list' }, ...rows.map(e => entryCard(camp, c, e, dm, mine)))
        : el('div', { class: 'empty' }, el('strong', {}, q ? 'Nothing matches' : 'No creatures yet'), q ? 'Try another word.' : dm ? 'Add one below, or from a creature’s card in the combat tracker.' : 'When your DM reveals a creature you’ve met, it shows here.'),
      dm && !c.missing ? newForm(camp) : null));
  }
  function newForm(camp) {
    if (!newOpen) return el('div', { class: 'jr-add' }, el('button', { type: 'button', class: 'btn small', onclick: () => { newOpen = true; render(); } }, '+ Add a creature'));
    return el('section', { class: 'jr-new framed', 'aria-label': 'Add a creature' },
      el('h2', { class: 'cc-h3' }, 'Add a creature'),
      el('label', { class: 'jr-f' }, el('span', { class: 'k' }, 'Name the party knows it by (leave empty for “Unknown creature”)'),
        el('input', { type: 'text', maxlength: 80, value: NEW.name, oninput: e => { NEW.name = e.target.value; } })),
      el('label', { class: 'jr-f' }, el('span', { class: 'k' }, 'What they saw'),
        el('textarea', { rows: 2, maxlength: 300, placeholder: 'A hulking grey brute that kept getting up', oninput: e => { NEW.seen_as = e.target.value; } }, NEW.seen_as)),
      el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: !NEW.shown, onchange: e => { NEW.shown = !e.target.checked; } }), 'Keep it hidden for now'),
      el('div', { class: 'jr-btns' },
        el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: async () => { const id = await addEntry(camp, NEW); if (id) { NEW.name = ''; NEW.seen_as = ''; NEW.shown = true; newOpen = false; render(); } } }, 'Add it'),
        el('button', { type: 'button', class: 'mini', onclick: () => { newOpen = false; render(); } }, 'Not now')));
  }
  function factsList(camp, e, dm) {
    const facts = e.facts || [];
    if (!facts.length) return el('p', { class: 'bs-fine' }, dm ? 'Nothing revealed yet.' : 'Nothing learned yet.');
    return el('dl', { class: 'jr-facts' }, ...KINDS.filter(([k]) => facts.some(f => f.k === k)).map(([k, label]) => [
      el('dt', { class: 'jr-k ' + k }, label),
      el('dd', {}, ...facts.filter(f => f.k === k).map((f, i) => el('span', { class: 'jr-fact' }, i ? ', ' : '', f.t,
        dm ? el('button', { type: 'button', class: 'jr-x', 'aria-label': `Take “${f.t}” out of the journal`, title: 'Take out', onclick: () => dropFact(camp, e, f.id) }, '×') : null)))]));
  }
  function factForm(camp, e) {
    const D = factDraft.get(e.id) || { k: 'weak', t: '' };
    factDraft.set(e.id, D);
    const t = el('input', { type: 'text', maxlength: 200, placeholder: 'fire', 'aria-label': 'What the party learns', value: D.t, oninput: ev => { D.t = ev.target.value; } });
    const go2 = async () => { if (await addFact(camp, e, D.k, D.t)) { D.t = ''; render(); } };
    t.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); go2(); } });
    return el('div', { class: 'jr-factform' },
      el('select', { class: 'select', 'aria-label': 'What kind of thing', onchange: ev => { D.k = ev.target.value; } }, ...KINDS.map(([k, l]) => el('option', { value: k, selected: D.k === k }, l))),
      t, el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: go2 }, 'Reveal'));
  }
  function entryCard(camp, c, e, dm, mine) {
    const notes = c.notes.get(e.id) || [];
    const ed = editing === e.id;
    const who = n => { const p = c.people.get(n.author_id) || 'Someone'; return n.char_name ? `${n.char_name} (${p})` : p; };
    const ref = c.refs.get(e.id);
    return el('article', { class: 'jr-card framed' + (e.shown ? '' : ' hidden') + (e.name ? '' : ' unknown') },
      el('header', { class: 'jr-h' },
        el('h2', { class: 'jr-name' }, e.name || 'Unknown creature'),
        el('span', { class: 'jr-met' }, e.met > 1 ? `Met ${e.met} times` : 'Met once'),
        dm && !e.shown ? el('span', { class: 'cc-tag' }, 'Hidden from players') : null,
        dm && ref ? el('span', { class: 'bs-fine' }, 'From the bestiary') : null),
      e.seen_as ? el('p', { class: 'jr-seen' }, e.seen_as) : null,
      factsList(camp, e, dm),
      dm ? el('div', { class: 'jr-dm' },
        factForm(camp, e),
        ed ? el('div', { class: 'jr-edit' },
          el('label', { class: 'jr-f' }, el('span', { class: 'k' }, 'Name (empty: Unknown creature)'), el('input', { type: 'text', maxlength: 80, value: e.name || '', 'data-jr': 'name' })),
          el('label', { class: 'jr-f' }, el('span', { class: 'k' }, 'What they saw'), el('textarea', { rows: 2, maxlength: 300, 'data-jr': 'seen' }, e.seen_as || '')),
          el('div', { class: 'jr-btns' },
            el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: ev => {
              const box = ev.target.closest('.jr-edit');
              const name = box.querySelector('[data-jr=name]').value.trim().slice(0, 80) || null, seen = box.querySelector('[data-jr=seen]').value.trim().slice(0, 300) || null;
              patch(camp, e, { name, seen_as: seen }, 'Saved.').then(ok => { if (ok) { editing = ''; render(); } });
            } }, 'Save'),
            el('button', { type: 'button', class: 'mini', onclick: () => { editing = ''; render(); } }, 'Cancel'),
            delAsk === e.id
              ? [el('span', { class: 'bs-fine' }, 'Delete it for good, with the party’s notes?'),
                el('button', { type: 'button', class: 'btn small danger', disabled: busy, onclick: () => run(sb().from('monster_journal').delete().eq('id', e.id), 'Taken out of the journal.').then(r => { delAsk = ''; if (r) { editing = ''; load(camp, true); } else render(); }) }, 'Delete'),
                el('button', { type: 'button', class: 'mini', onclick: () => { delAsk = ''; render(); } }, 'Keep')]
              : el('button', { type: 'button', class: 'mini danger', onclick: () => { delAsk = e.id; render(); } }, 'Delete…')))
          : el('div', { class: 'jr-btns' },
            el('button', { type: 'button', class: 'mini', onclick: () => { editing = e.id; render(); } }, 'Name and look'),
            el('button', { type: 'button', class: 'mini', onclick: () => patch(camp, e, { shown: !e.shown }, e.shown ? 'Hidden from the players.' : 'Shown to the players.') }, e.shown ? 'Hide' : 'Show to players'),
            el('button', { type: 'button', class: 'mini', onclick: () => patch(camp, e, { met: (e.met | 0) + 1 }, 'Met again.') }, 'Met again'))) : null,
      el('section', { class: 'jr-notes', 'aria-label': 'The party’s notes' },
        notes.length ? el('ul', {}, ...notes.map(n => el('li', {}, el('span', { class: 'jr-by' }, who(n) + ': '), n.body,
          (user() && n.author_id === user().id) || dm ? el('button', { type: 'button', class: 'jr-x', 'aria-label': 'Remove this note', title: 'Remove', onclick: () => dropNote(camp, n) }, '×') : null))) : null,
        e.shown || dm ? el('div', { class: 'jr-noteform' },
          mine.length > 1 ? el('select', { class: 'select', 'aria-label': 'Writing as', onchange: ev => asWho.set(e.id, ev.target.value) },
            ...mine.map(r => el('option', { value: r.id, selected: (asWho.get(e.id) || mine[0].id) === r.id }, r.name)), el('option', { value: '', selected: asWho.get(e.id) === '' }, 'Just me')) : null,
          el('input', { type: 'text', maxlength: 1000, placeholder: 'Add a note: what you saw, what worked', 'aria-label': 'Add a note about ' + (e.name || 'this creature'), value: draft.get(e.id) || '',
            oninput: ev => draft.set(e.id, ev.target.value), onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); addNote(camp, e, mine); } } }),
          el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: () => addNote(camp, e, mine) }, 'Add')) : null));
  }

  /* ---------- the combat tracker: a creature's box (DM) ----------
     o: { camp (the campaign following the fight), ref (bestiary id), name, type, numbers: [[label, text]] } */
  const TB = new Map();   // ref → { seen, k, t }
  function trackerBox(o) {
    if (!admin()) return null;
    if (!o.camp) return el('section', { class: 'bs-sec jr-tb' }, el('h2', {}, 'Party’s journal'),
      el('p', { class: 'bs-fine' }, 'Pick who follows this fight (Players follow it in) to add this creature to that party’s monster journal.'));
    const c = C[o.camp];
    if (!c || !c.at) { load(o.camp); return el('section', { class: 'bs-sec jr-tb' }, el('h2', {}, 'Party’s journal'), el('p', { class: 'bs-fine' }, 'Opening the journal…')); }
    if (c.missing) return el('section', { class: 'bs-sec jr-tb' }, el('h2', {}, 'Party’s journal'), el('p', { class: 'bs-fine' }, SETUP));
    const e = entryOfRef(o.camp, o.ref);
    const D = TB.get(o.ref) || { seen: '', k: 'weak', t: '' };
    TB.set(o.ref, D);
    const note = msg ? el('p', { class: 'notes-msg' + (msgOk ? ' ok' : ''), role: 'status' }, msg) : null;
    if (!e) return el('section', { class: 'bs-sec jr-tb' }, el('h2', {}, 'Party’s journal'),
      el('p', { class: 'bs-fine' }, 'The party hasn’t got this creature in its journal yet.'),
      el('div', { class: 'jr-btns' },
        el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: () => addEntry(o.camp, { ref: o.ref, name: o.name, seen_as: D.seen }) }, `Add as “${o.name}”`),
        el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: () => addEntry(o.camp, { ref: o.ref, name: null, seen_as: D.seen }) }, 'Add, name unknown')),
      el('label', { class: 'jr-f' }, el('span', { class: 'k' }, 'What they saw (optional)'), el('input', { type: 'text', maxlength: 300, value: D.seen, oninput: ev => { D.seen = ev.target.value; } })),
      note);
    const has = t => (e.facts || []).some(f => f.t.toLowerCase() === String(t).toLowerCase());
    const quick = (o.numbers || []).filter(([, t]) => t && !has(t));
    const t = el('input', { type: 'text', maxlength: 200, placeholder: 'fire', 'aria-label': 'What the party learns', value: D.t, oninput: ev => { D.t = ev.target.value; } });
    const go2 = async () => { if (await addFact(o.camp, e, D.k, D.t)) { D.t = ''; render(); } };
    t.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); go2(); } });
    return el('section', { class: 'bs-sec jr-tb' }, el('h2', {}, 'Party’s journal'),
      el('p', { class: 'bs-fine' }, `In the journal as “${e.name || 'Unknown creature'}”${e.shown ? '' : ' (hidden)'}. ${(e.facts || []).length ? 'Known: ' + e.facts.map(f => `${KIND[f.k].toLowerCase()} ${f.t}`).join('; ') + '.' : 'Nothing revealed yet.'}`),
      el('div', { class: 'jr-btns' },
        !e.name ? el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: () => patch(o.camp, e, { name: o.name.slice(0, 80) }, `Revealed: its name, ${o.name}.`) }, 'Reveal its name') : null,
        el('button', { type: 'button', class: 'mini', disabled: busy, onclick: () => patch(o.camp, e, { met: (e.met | 0) + 1 }, 'Met again.') }, 'Met again'),
        !e.shown ? el('button', { type: 'button', class: 'mini', disabled: busy, onclick: () => patch(o.camp, e, { shown: true }, 'Shown to the players.') }, 'Show to players') : null),
      quick.length ? el('div', { class: 'jr-quick' }, el('span', { class: 'k' }, 'Reveal a number'),
        ...quick.map(([label, text, k]) => el('button', { type: 'button', class: 'mini', disabled: busy, onclick: () => addFact(o.camp, e, k || 'stat', text) }, label))) : null,
      el('div', { class: 'jr-factform' },
        el('select', { class: 'select', 'aria-label': 'What kind of thing', onchange: ev => { D.k = ev.target.value; } }, ...KINDS.map(([k, l]) => el('option', { value: k, selected: D.k === k }, l))),
        t, el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: go2 }, 'Reveal')),
      note,
      el('p', { class: 'bs-fine' }, el('a', { href: '#tab=journal' }, 'Open the journal')));
  }

  return { page, trackerBox, load };
};
