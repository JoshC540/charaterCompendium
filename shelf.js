/* The one-shot shelf (DM only, DM → One-shots). Each pack is a one-shot ready to run: a summary, the DM's own
   background, the acts, people and places, quests, handouts, pregens and endings. Packs live in the database
   (oneshot_packs), not in the site's files, so their lore stays private; they come in as a JSON file (Add packs from
   a file) and go out the same way (Download). The format is in the README under "One-shot shelf".
   Run it sets a pack up in a new campaign (or one you pick): its quests and handouts, hidden until you reveal them,
   and its pregens as your own characters, ready to hand to players from their sheets. Each run is remembered
   (oneshot_runs), so Clear this run takes away what it made, ready for the next table. */
window.HandbookShelf = function (H) {
  'use strict';
  const { el, md, Notes, go } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const render = () => H.render && H.render();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missingErr = e => /oneshot|does not exist|schema cache/i.test(String((e && e.message) || e || ''));
  const SETUP = 'Run the latest supabase/setup.sql in Supabase first: it adds the one-shot shelf.';
  const uid = () => Math.random().toString(36).slice(2, 10);
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  const arr = v => Array.isArray(v) ? v : [];

  let packs = null, runs = [], camps = [], err = '', msg = '', msgOk = false, busy = false;
  let open = '', paste = '', pasteOpen = false, editText = null, runDraft = null, clearAsk = '', delAsk = false;
  const say = (t, ok) => { msg = t; msgOk = !!ok; };
  async function load() {
    if (!sb() || !admin()) return;
    busy = true;
    const [p, r, c] = await Promise.all([
      sb().from('oneshot_packs').select('*').order('name', { ascending: true }),
      sb().from('oneshot_runs').select('*').order('at', { ascending: false }).limit(50),
      sb().from('campaigns').select('id, name').order('name', { ascending: true }),
    ]);
    busy = false;
    if (p.error) { err = missingErr(p.error) ? SETUP : friendly(p.error); packs = []; render(); return; }
    err = ''; packs = p.data || []; runs = r.error ? [] : r.data || []; camps = c.error ? [] : c.data || [];
    render();
  }

  /* ---------- the pack format ---------- */
  // a pack as stored: everything optional but the name; text fields are markdown
  function clean(p) {
    const d = p && typeof p === 'object' ? p : {};
    const people = arr(d.people).map(x => ({ name: str(x.name, 120), role: str(x.role, 200), look: str(x.look, 2000), notes: str(x.notes, 4000), atlas: x.atlas === false ? false : true })).filter(x => x.name);
    return {
      key: str(d.key, 60).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || null,
      name: str(d.name, 120).trim(),
      data: {
        tagline: str(d.tagline, 300), level: str(d.level, 40), players: str(d.players, 40), length: str(d.length, 60), tone: str(d.tone, 200),
        featuring: str(d.featuring, 200), summary: str(d.summary, 6000), dm: str(d.dm, 12000), hook: str(d.hook, 6000),
        acts: arr(d.acts).map(x => ({ title: str(x.title, 120), body: str(x.body, 20000) })).filter(x => x.title || x.body),
        people,
        places: arr(d.places).map(x => ({ name: str(x.name, 120), look: str(x.look, 4000), notes: str(x.notes, 4000) })).filter(x => x.name),
        details: arr(d.details).map(x => ({ where: str(x.where, 120), items: arr(x.items).map(t => str(t, 600)).filter(Boolean) })).filter(x => x.items.length),
        quests: arr(d.quests).map(x => ({ title: str(x.title, 120), summary: str(x.summary, 4000), objectives: arr(x.objectives).map(t => str(t, 300)).filter(Boolean),
          hidden: arr(x.hidden).map(t => str(t, 300)).filter(Boolean), note: str(x.note, 4000) })).filter(x => x.title),
        handouts: arr(d.handouts).map(x => ({ title: str(x.title, 120), body: str(x.body, 5000), when: ['session', 'later'].includes(x.when) ? x.when : 'later' })).filter(x => x.title),
        pregens: arr(d.pregens).map(x => ({ name: str(x.name, 80), level: Math.max(0, Math.min(200, parseInt(x.level, 10) || 0)), concept: str(x.concept, 1000), suggest: str(x.suggest, 200),
          items: arr(x.items).map(i => typeof i === 'string' ? { name: str(i, 80), notes: '' } : { name: str(i.name, 80), notes: str(i.notes, 300) }).filter(i => i.name).slice(0, 60), notes: str(x.notes, 4000) })).filter(x => x.name),
        endings: arr(d.endings).map(x => ({ title: str(x.title, 120), body: str(x.body, 6000) })).filter(x => x.title || x.body),
        after: arr(d.after).map(x => ({ title: str(x.title, 120), body: str(x.body, 4000) })).filter(x => x.title || x.body),
        notes: str(d.notes, 12000),
      },
    };
  }
  // a file's packs: { format: "handbook-oneshots", packs: [...] }, a list, or one pack
  function packsIn(text) {
    let j; try { j = JSON.parse(text); } catch (e) { throw new Error('That isn’t a pack file (it isn’t JSON).'); }
    const list = Array.isArray(j) ? j : j && Array.isArray(j.packs) ? j.packs : j && j.name ? [j] : null;
    if (!list || !list.length) throw new Error('No packs in that file.');
    const out = list.map(clean).filter(p => p.name);
    if (!out.length) throw new Error('None of the packs in that file has a name.');
    return out;
  }
  async function importText(text) {
    let list; try { list = packsIn(text); } catch (e) { say(e.message); render(); return; }
    busy = true; render();
    let added = 0, replaced = 0;
    for (const p of list) {
      const have = p.key ? (packs || []).find(x => x.key === p.key) : (packs || []).find(x => x.name === p.name);
      const r = have ? await sb().from('oneshot_packs').update({ name: p.name, data: p.data, key: p.key || have.key }).eq('id', have.id) : await sb().from('oneshot_packs').insert(p);
      if (r.error) { busy = false; say(missingErr(r.error) ? SETUP : friendly(r.error)); render(); return; }
      if (have) replaced++; else added++;
    }
    busy = false; paste = ''; pasteOpen = false;
    say([added ? `Added ${added} pack${added === 1 ? '' : 's'}` : '', replaced ? `updated ${replaced}` : ''].filter(Boolean).join(', ') + '.', true);
    await load();
  }
  // the starter shelf: a dozen generic one-shots that come with the site (content/oneshots.json). Only the ones not
  // already on the shelf are added, so a pack the DM has changed is never overwritten.
  let starters = null;
  const loadStarters = () => { if (starters !== null) return; starters = []; fetch('content/oneshots.json').then(r => r.json()).then(j => { starters = (j && j.packs) || []; render(); }, () => { starters = []; }); };
  const missingStarters = () => (starters || []).filter(x => !(packs || []).some(p => p.key === x.key));
  async function addStarters() {
    const M = missingStarters();
    if (!M.length) return;
    await importText(JSON.stringify({ format: 'handbook-oneshots', version: 1, packs: M }));
  }
  function download(name, obj) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const a = el('a', { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const fileOf = p => ({ format: 'handbook-oneshots', version: 1, packs: [{ key: p.key || undefined, name: p.name, ...p.data }] });

  /* ---------- running a pack ---------- */
  async function run(p) {
    const R = runDraft;
    const D = p.data || {};
    busy = true; say('Setting it up…', true); render();
    const made = { quests: [], handouts: [], characters: [], atlas: [] };
    try {
      let camp = R.camp, fresh = false;
      if (camp === 'new') {
        const c = await sb().from('campaigns').insert({ name: (R.name || p.name).trim().slice(0, 80) || p.name.slice(0, 80) }).select('id').single();
        if (c.error) throw c.error;
        camp = c.data.id; fresh = true;
      }
      // quests: hidden until revealed; hidden objectives and the note in quest_secrets
      let n = 0;
      for (const q of arr(D.quests)) {
        const objs = [...q.objectives.map(t => ({ id: uid(), text: t, done: false, n: n++ }))];
        const r = await sb().from('quests').insert({ campaign_id: camp, title: q.title, summary: q.summary || '', objectives: objs, revealed: false, sort: made.quests.length }).select('id').single();
        if (r.error) throw r.error;
        made.quests.push(r.data.id);
        if (q.hidden.length || q.note) {
          const s = await sb().from('quest_secrets').upsert({ quest_id: r.data.id, note: q.note || '', objectives: q.hidden.map(t => ({ id: uid(), text: t, done: false, n: n++ })) });
          if (s.error) throw s.error;
        }
      }
      // handouts: saved, not shown (or waiting for the start of the next session)
      for (const h of arr(D.handouts)) {
        const row = { campaign_id: camp, title: h.title, body: h.body || null, shown: false, ...(h.when === 'session' ? { show_session: true } : {}) };
        let r = await sb().from('handouts').insert(row).select('id').single();
        if (r.error && h.when === 'session') r = await sb().from('handouts').insert({ campaign_id: camp, title: h.title, body: h.body || null, shown: false }).select('id').single();
        if (r.error) throw r.error;
        made.handouts.push(r.data.id);
      }
      // pregens: the DM's own characters in the campaign, to hand to players from their sheets
      for (const g of arr(D.pregens)) {
        const data = { v: 1, name: g.name, level: g.level || 0, background: g.concept || '', notes: [g.suggest ? `Suggested: ${g.suggest}.` : '', g.notes || ''].filter(Boolean).join('\n\n'),
          items: g.items.map(i => ({ id: uid(), name: i.name, qty: 1, notes: i.notes || '', on: false })), guide: { step: 0, seen: 0, done: true } };
        const r = await sb().from('characters').insert({ name: g.name, summary: (g.concept || '').slice(0, 200) || null, data, campaign_id: camp }).select('id').single();
        if (r.error) throw r.error;
        made.characters.push(r.data.id);
      }
      // people and places into the Atlas, hidden (only when asked: the Atlas is shared by every campaign)
      if (R.atlas) {
        for (const x of [...arr(D.people).filter(y => y.atlas !== false).map(y => ({ kind: 'person', name: y.name, summary: [y.role, y.look].filter(Boolean).join('\n\n'), notes: y.notes })),
          ...arr(D.places).map(y => ({ kind: 'place', name: y.name, summary: y.look || '', notes: y.notes }))]) {
          const r = await sb().from('atlas').insert({ kind: x.kind, name: x.name, summary: x.summary || '', revealed: false }).select('id').single();
          if (r.error) throw r.error;
          made.atlas.push(r.data.id);
          if (x.notes) await sb().from('atlas_dm').upsert({ id: r.data.id, notes: x.notes });
        }
      }
      const rr = await sb().from('oneshot_runs').insert({ pack_id: p.id, pack_name: p.name, campaign_id: camp, made, new_camp: fresh });
      if (rr.error) throw rr.error;
      runDraft = null;
      say(`${p.name} is set up${fresh ? ' in a new campaign' : ''}: ${[made.quests.length ? `${made.quests.length} quest${made.quests.length === 1 ? '' : 's'}` : '', made.handouts.length ? `${made.handouts.length} handout${made.handouts.length === 1 ? '' : 's'}` : '',
        made.characters.length ? `${made.characters.length} pregen${made.characters.length === 1 ? '' : 's'}` : '', made.atlas.length ? `${made.atlas.length} Atlas entr${made.atlas.length === 1 ? 'y' : 'ies'}` : ''].filter(Boolean).join(', ') || 'nothing to make'}, all hidden until you reveal them. Hand each pregen to a player from its sheet.`, true);
    } catch (e) {
      say(`It stopped part way: ${missingErr(e) ? SETUP : friendly(e)}` + (made.quests.length + made.handouts.length + made.characters.length ? ' What was made so far is in the campaign.' : ''));
    }
    busy = false;
    await load();
  }
  async function clearRun(x) {
    busy = true; render();
    const M = x.made || {};
    try {
      const me = (Notes.user() || {}).id;
      if (arr(M.characters).length) await sb().from('characters').delete().in('id', M.characters).eq('owner_id', me);   // pregens still the DM's; handed-over ones stay with their players
      if (arr(M.atlas).length) await sb().from('atlas').delete().in('id', M.atlas);
      if (x.new_camp && x.campaign_id) { const r = await sb().from('campaigns').delete().eq('id', x.campaign_id); if (r.error) throw r.error; }
      else {
        if (arr(M.quests).length) await sb().from('quests').delete().in('id', M.quests);
        if (arr(M.handouts).length) await sb().from('handouts').delete().in('id', M.handouts);
      }
      const r = await sb().from('oneshot_runs').delete().eq('id', x.id);
      if (r.error) throw r.error;
      say(`Cleared: ${x.pack_name} is ready for the next table.`, true);
    } catch (e) { say(friendly(e)); }
    clearAsk = ''; busy = false; await load();
  }
  async function saveText(p) {
    let list; try { list = packsIn(editText); } catch (e) { say(e.message); render(); return; }
    const q = list[0];
    busy = true; render();
    const r = await sb().from('oneshot_packs').update({ name: q.name, data: q.data, key: q.key || p.key }).eq('id', p.id);
    busy = false;
    if (r.error) { say(friendly(r.error)); render(); return; }
    editText = null; say('Saved.', true); await load();
  }
  async function delPack(p) {
    busy = true; render();
    const r = await sb().from('oneshot_packs').delete().eq('id', p.id);
    busy = false; delAsk = false;
    if (r.error) { say(friendly(r.error)); render(); return; }
    open = ''; say(`Took ${p.name} off the shelf.`, true); await load();
  }

  /* ---------- the page ---------- */
  const mdBox = (t, cls) => t ? el('div', { class: 'prose ' + (cls || ''), html: md(t) }) : null;
  const facts = D => [D.level ? `Level ${D.level}` : '', D.players ? `${D.players} players` : '', D.length || '', D.tone || ''].filter(Boolean).join(' · ');
  function packView(p) {
    const D = p.data || {};
    const R = runDraft && runDraft.id === p.id ? runDraft : null;
    const theirRuns = runs.filter(x => x.pack_id === p.id);
    const sec = (title, kids) => kids && (!Array.isArray(kids) || kids.length) ? el('section', { class: 'os-sec' }, el('h2', { class: 'section-head' }, title), ...(Array.isArray(kids) ? kids : [kids])) : null;
    return el('article', { class: 'os-pack' },
      el('button', { type: 'button', class: 'mini', onclick: () => { open = ''; runDraft = null; editText = null; render(); } }, '← The shelf'),
      el('h1', { class: 'tb-title' }, p.name),
      D.tagline ? el('p', { class: 'os-tag' }, D.tagline) : null,
      el('p', { class: 'bs-fine' }, [facts(D), D.featuring ? `Featuring ${D.featuring}` : ''].filter(Boolean).join(' · ')),
      el('div', { class: 'cc-row os-acts' },
        el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => { runDraft = { id: p.id, camp: 'new', name: p.name, atlas: false }; render(); } }, 'Run it'),
        el('button', { type: 'button', class: 'btn small', onclick: () => download(`${p.key || 'one-shot'}.json`, fileOf(p)) }, 'Download'),
        el('button', { type: 'button', class: 'btn small', onclick: () => { editText = JSON.stringify(fileOf(p), null, 2); render(); } }, 'Edit as text'),
        delAsk ? el('span', {}, 'Take it off the shelf for good? ', el('button', { type: 'button', class: 'mini danger', onclick: () => delPack(p) }, 'Yes, remove'), el('button', { type: 'button', class: 'mini', onclick: () => { delAsk = false; render(); } }, 'Keep it'))
          : el('button', { type: 'button', class: 'mini danger', onclick: () => { delAsk = true; render(); } }, 'Remove…')),
      R ? el('section', { class: 'os-run framed', 'aria-label': 'Run it' },
        el('h2', { class: 'section-head' }, `Run ${p.name}`),
        el('div', { class: 'tb-form' },
          el('label', {}, el('span', { class: 'k' }, 'Campaign'), el('select', { class: 'select', onchange: e => { R.camp = e.target.value; render(); } },
            el('option', { value: 'new', selected: R.camp === 'new' }, 'A new campaign'), ...camps.map(c => el('option', { value: c.id, selected: R.camp === c.id }, c.name)))),
          R.camp === 'new' ? el('label', {}, el('span', { class: 'k' }, 'Its name'), el('input', { type: 'text', maxlength: '80', value: R.name, oninput: e => { R.name = e.target.value; } })) : null,
          el('label', { class: 'toggle wide' }, el('input', { type: 'checkbox', checked: R.atlas, onchange: e => { R.atlas = e.target.checked; } }), 'Also put its people and places in the Atlas, hidden (the Atlas is shared by every campaign)'),
          el('p', { class: 'bs-fine wide' }, `Makes ${[arr(D.quests).length ? `${arr(D.quests).length} quest${arr(D.quests).length === 1 ? '' : 's'}` : '', arr(D.handouts).length ? `${arr(D.handouts).length} handout${arr(D.handouts).length === 1 ? '' : 's'}` : '', arr(D.pregens).length ? `${arr(D.pregens).length} pregen${arr(D.pregens).length === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ') || 'nothing yet'}, all hidden from players until you reveal them. Add the players to a new campaign in Notes.`),
          el('div', { class: 'tb-actions wide' },
            el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => run(p) }, 'Set it up'),
            el('button', { type: 'button', class: 'btn small', onclick: () => { runDraft = null; render(); } }, 'Cancel')))) : null,
      editText != null ? el('section', { class: 'os-edit framed' },
        el('h2', { class: 'section-head' }, 'Edit as text'),
        el('p', { class: 'bs-fine' }, 'The pack as it’s stored. Change the words and save; the format is in the README under “One-shot shelf”.'),
        el('textarea', { class: 'os-json', rows: '22', spellcheck: 'false', 'aria-label': 'The pack as text', oninput: e => { editText = e.target.value; } }, editText),
        el('div', { class: 'cc-row' }, el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => saveText(p) }, 'Save'), el('button', { type: 'button', class: 'btn small', onclick: () => { editText = null; render(); } }, 'Cancel'))) : null,
      theirRuns.length ? sec('Runs', el('ul', { class: 'os-runs' }, ...theirRuns.map(x => runRow(x)))) : null,
      sec('The one-shot', [mdBox(D.summary), D.hook ? el('h3', { class: 'cc-h3' }, 'The hook') : null, mdBox(D.hook)].filter(Boolean)),
      D.dm ? el('details', { class: 'os-sec os-dm' }, el('summary', {}, 'For you only: what’s really going on'), mdBox(D.dm)) : null,
      ...arr(D.acts).map(a => sec(a.title || 'Act', mdBox(a.body))),
      sec('People', arr(D.people).map(x => el('div', { class: 'os-who' }, el('h3', { class: 'cc-h3' }, x.name, x.role ? el('span', { class: 'bs-fine' }, ` · ${x.role}`) : null), mdBox(x.look), mdBox(x.notes)))),
      sec('Places', arr(D.places).map(x => el('div', { class: 'os-who' }, el('h3', { class: 'cc-h3' }, x.name), mdBox(x.look), mdBox(x.notes)))),
      sec('Details to seed', arr(D.details).map(x => el('div', {}, el('h3', { class: 'cc-h3' }, x.where), el('ul', {}, ...x.items.map(t => el('li', { html: md(t).replace(/^<p>|<\/p>\s*$/g, '') })))))),
      sec('Quests', arr(D.quests).map(q => el('div', { class: 'os-who' }, el('h3', { class: 'cc-h3' }, q.title), mdBox(q.summary),
        q.objectives.length || q.hidden.length ? el('ul', {}, ...q.objectives.map(t => el('li', {}, t)), ...q.hidden.map(t => el('li', {}, t, el('span', { class: 'bs-fine' }, ' (hidden)')))) : null,
        q.note ? el('p', { class: 'bs-fine' }, `Your note: ${q.note}`) : null))),
      sec('Handouts', arr(D.handouts).map(h => el('div', { class: 'os-who' }, el('h3', { class: 'cc-h3' }, h.title, h.when === 'session' ? el('span', { class: 'bs-fine' }, ' · at the start of the session') : null), mdBox(h.body)))),
      sec('Pregens', arr(D.pregens).map(g => el('div', { class: 'os-who' }, el('h3', { class: 'cc-h3' }, g.name, g.level ? el('span', { class: 'bs-fine' }, ` · level ${g.level}`) : null), mdBox(g.concept),
        g.suggest ? el('p', { class: 'bs-fine' }, `Suggested: ${g.suggest}`) : null,
        g.items.length ? el('ol', { class: 'os-items' }, ...g.items.map(i => el('li', {}, el('strong', {}, i.name), i.notes ? ` · ${i.notes}` : ''))) : null, mdBox(g.notes)))),
      sec('How it can end', arr(D.endings).map(x => el('div', { class: 'os-who' }, el('h3', { class: 'cc-h3' }, x.title), mdBox(x.body)))),
      sec('Afterwards', arr(D.after).map(x => el('div', { class: 'os-who' }, el('h3', { class: 'cc-h3' }, x.title), mdBox(x.body)))),
      D.notes ? sec('Notes', mdBox(D.notes)) : null);
  }
  function runRow(x) {
    const camp = camps.find(c => c.id === x.campaign_id);
    const M = x.made || {};
    return el('li', { class: 'os-runrow' },
      el('span', {}, el('strong', {}, camp ? camp.name : 'A campaign that’s gone'), el('span', { class: 'bs-fine' }, ` · ${new Date(x.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} · ${[arr(M.quests).length && `${arr(M.quests).length} quests`, arr(M.handouts).length && `${arr(M.handouts).length} handouts`, arr(M.characters).length && `${arr(M.characters).length} pregens`].filter(Boolean).join(', ')}`)),
      camp ? el('button', { type: 'button', class: 'mini', onclick: () => { try { localStorage.setItem('hb-session-camp', camp.id); } catch (e) { /* fine */ } go({ tab: 'session' }, true); } }, 'Open its session screen') : null,
      clearAsk === x.id ? el('span', {}, x.new_camp ? 'Delete its campaign (notes, handouts, quests and all) and the pregens still with you? ' : 'Take away its quests, handouts and the pregens still with you? ',
        el('button', { type: 'button', class: 'mini danger', disabled: busy, onclick: () => clearRun(x) }, 'Yes, clear it'), el('button', { type: 'button', class: 'mini', onclick: () => { clearAsk = ''; render(); } }, 'Keep it'))
        : el('button', { type: 'button', class: 'mini danger', onclick: () => { clearAsk = x.id; render(); } }, 'Clear this run…'));
  }
  function page(box, meta) {
    meta.textContent = '';
    document.title = 'One-shots · Player’s Handbook';
    if (!admin()) { box.replaceChildren(el('div', { class: 'empty' }, 'The one-shot shelf is the DM’s.')); return; }
    if (packs === null) { load(); box.replaceChildren(el('div', { class: 'empty' }, 'Opening the shelf…')); return; }
    const p = open ? packs.find(x => x.id === open) : null;
    const msgEl = msg ? el('p', { class: 'notes-msg' + (msgOk ? ' ok' : ''), role: 'status' }, msg) : null;
    if (p) { box.replaceChildren(el('div', { class: 'tb-list os' }, msgEl, packView(p))); return; }
    loadStarters();
    const miss = missingStarters().length;
    const fileIn = el('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'A pack file', onchange: async e => { const f = e.target.files && e.target.files[0]; if (f) importText(await f.text()); } });
    box.replaceChildren(el('div', { class: 'tb-list os' },
      el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'One-shots')),
      el('p', { class: 'd-note' }, 'Your one-shots, ready to run: the story, people, places, quests, handouts and pregens in one place. Only you see this page. Run it sets one up in a campaign, everything hidden until you reveal it.'),
      err ? el('p', { class: 'notice' }, err) : null, msgEl,
      el('div', { class: 'os-add' },
        miss ? el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: addStarters }, miss === (starters || []).length ? `Add the ${miss} starter one-shots` : `Add the ${miss} missing starter one-shot${miss === 1 ? '' : 's'}`) : null,
        el('label', { class: 'btn small' }, 'Add packs from a file', fileIn),
        el('button', { type: 'button', class: 'mini', onclick: () => { pasteOpen = !pasteOpen; render(); } }, pasteOpen ? 'Close' : 'Or paste one')),
      pasteOpen ? el('div', { class: 'os-paste' }, el('textarea', { rows: '8', spellcheck: 'false', 'aria-label': 'A pack, pasted', placeholder: '{ "format": "handbook-oneshots", "packs": [ … ] }', oninput: e => { paste = e.target.value; } }, paste),
        el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => importText(paste) }, 'Add it')) : null,
      packs.length ? el('ul', { class: 'os-list' }, ...packs.map(x => {
        const D = x.data || {}, n = runs.filter(r => r.pack_id === x.id).length;
        return el('li', {}, el('button', { type: 'button', class: 'os-card', onclick: () => { open = x.id; msg = ''; delAsk = false; window.scrollTo(0, 0); render(); } },
          el('span', { class: 'os-name' }, x.name),
          D.tagline ? el('span', { class: 'os-tag' }, D.tagline) : null,
          el('span', { class: 'bs-fine' }, [facts(D), n ? `run ${n} time${n === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · '))));
      })) : !err ? el('div', { class: 'empty' }, el('strong', {}, 'The shelf is empty'), 'Add the starter one-shots, or a pack file of your own.') : null));
  }
  return { page, load, _clean: clean, _packsIn: packsIn };
};
