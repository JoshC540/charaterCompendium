/* Editing the handbook on the site (DM only). An edit is kept in Supabase (content_edits) and laid over the files
   in content/ as the site loads them, so everyone sees it straight away without a new zip. Each edit replaces,
   removes or adds one entry: a race, class, subclass, rules or gods section (a "## Name" block under its "# Group"),
   one spell (a "- Name | … " line under "## Tier N" in its school), or one item in items.json.
   Download the edited files puts the edits into copies of the files, ready to go into the repo; after that the
   edits can be cleared. Everyone can read the edits; only the DM can make them (supabase/setup.sql). */
window.HandbookEditor = function (H) {
  'use strict';
  const { el, md, Notes } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missing = e => /does not exist|schema cache|relation .* not|could not find the function/i.test(String((e && e.message) || e || ''));
  const SETUP = 'Run the latest supabase/setup.sql in the Supabase SQL editor, then reload.';
  const lsGet = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* this visit only */ } };
  const CACHE = 'hb-content-edits';
  // what can be edited, and the file it lives in
  const KINDS = {
    race: { label: 'Race', file: 'content/races.md', unit: 'Race' },
    class: { label: 'Class', file: 'content/classes.md', unit: 'Class' },
    subclass: { label: 'Subclass', file: 'content/subclasses.md', unit: 'Subclass' },
    spell: { label: 'Spell', file: 'content/spells.md', unit: 'Spell' },
    adv: { label: 'Rules section', file: 'content/advancement.md', unit: 'Section' },
    god: { label: 'God', file: 'content/gods.md', unit: 'Section' },
    item: { label: 'Item', file: 'content/items.json', unit: 'Item' },
  };

  let EDITS = [];      // [{ id, file, grp, head, line, body, updated_at }]
  let RAW = {};        // the files as they came from content/, by kind
  const keyOf = e => [e.file, e.grp || '', e.head || '', e.line || ''].join('\u0001');

  /* ---------- loading the edits (before the site is built, so no sign-in or library needed) ---------- */
  async function load() {
    const cached = (() => { try { return JSON.parse(lsGet(CACHE) || '[]'); } catch (e) { return []; } })();
    if (window.__MOCK_DATA) { EDITS = (window.__MOCK_DATA.tables.content_edits || []).slice(); return EDITS; }
    if (!Notes || !Notes.url || !Notes.key) { EDITS = cached; return EDITS; }
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 2500);
      const r = await fetch(`${Notes.url}/rest/v1/content_edits?select=id,file,grp,head,line,body,updated_at&order=updated_at`, { headers: { apikey: Notes.key, Authorization: `Bearer ${Notes.key}` }, signal: ctl.signal, cache: 'no-store' });
      clearTimeout(t);
      if (!r.ok) throw new Error(String(r.status));
      EDITS = await r.json();
      lsSet(CACHE, JSON.stringify(EDITS));
    } catch (e) { EDITS = cached; }   // offline, or the table isn't there yet: the last edits this device saw
    return EDITS;
  }

  /* ---------- laying the edits over the files ---------- */
  // where the "# Group" and "## Entry" headings are (skipping <!-- comments -->)
  function index(lines) {
    const groups = [];
    let g = null, e = null, inC = false;
    lines.forEach((ln, i) => {
      const was = inC;
      if (!inC && ln.includes('<!--')) inC = !ln.includes('-->', ln.indexOf('<!--'));
      else if (inC && ln.includes('-->')) inC = false;
      if (was || /^\s*<!--/.test(ln)) return;
      let m;
      if ((m = ln.match(/^# (.+?)\s*$/))) { if (e) e.end = i; if (g) g.end = i; g = { title: m[1], start: i, entries: [] }; groups.push(g); e = null; }
      else if ((m = ln.match(/^## (.+?)\s*$/)) && g) { if (e) e.end = i; e = { title: m[1], start: i }; g.entries.push(e); }
    });
    if (e) e.end = lines.length;
    if (g) g.end = lines.length;
    return groups;
  }
  const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const spellRe = name => new RegExp('^\\s*[-*]\\s+' + String(name).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\|', 'i');
  const tidy = s => String(s || '').replace(/\r/g, '').replace(/\s+$/, '');
  function applyOne(lines, ed, kind) {
    const G = index(lines), g = G.find(x => same(x.title, ed.grp));
    const body = ed.body == null ? null : tidy(ed.body).split('\n');
    if (kind === 'spell') {
      if (!g) { if (body) lines.push('', `# ${ed.grp}`, '', `## ${ed.head}`, ...body); return; }
      const t = g.entries.find(x => same(x.title, ed.head));
      if (!t) { if (body) lines.splice(g.end, 0, `## ${ed.head}`, ...body, ''); return; }
      let at = -1, last = t.start;
      for (let i = t.start + 1; i < t.end; i++) { if (/^\s*[-*]\s+/.test(lines[i])) last = i; if (at < 0 && ed.line && spellRe(ed.line).test(lines[i])) at = i; }
      if (at >= 0) { if (body) lines.splice(at, 1, ...body); else lines.splice(at, 1); }
      else if (body) lines.splice(last + 1, 0, ...body);
      return;
    }
    if (!g) { if (body) lines.push('', `# ${ed.grp}`, '', ...body, ''); return; }
    const e = ed.head ? g.entries.find(x => same(x.title, ed.head)) : null;
    if (e) { if (body) lines.splice(e.start, e.end - e.start, ...body, ''); else lines.splice(e.start, e.end - e.start); }
    else if (body) {
      let at = g.end; while (at > g.start + 1 && !lines[at - 1].trim()) at--;
      lines.splice(at, 0, '', ...body, '');
    }
  }
  function applyText(kind, text) {
    const mine = EDITS.filter(e => e.file === kind);
    if (!mine.length) return text;
    const lines = String(text).split(/\r?\n/);
    for (const ed of mine) { try { applyOne(lines, ed, kind); } catch (e) { console.warn('An edit could not be applied', ed, e); } }
    return lines.join('\n');
  }
  // the content files as loaded (kind → text): the same with the edits laid over them
  function apply(texts) {
    RAW = { ...RAW, ...texts };
    const out = { ...texts };
    for (const k of Object.keys(out)) if (KINDS[k] && k !== 'item') out[k] = applyText(k, out[k]);
    return out;
  }
  function applyItems(j) {
    const mine = EDITS.filter(e => e.file === 'item');
    if (!mine.length || !j || !Array.isArray(j.items)) return j;
    const items = j.items.slice();
    for (const ed of mine) {
      const i = items.findIndex(x => x.id === ed.head);
      let v = null;
      if (ed.body != null) { try { v = JSON.parse(ed.body); } catch (e) { continue; } }
      if (i >= 0) { if (v) items[i] = v; else items.splice(i, 1); } else if (v) items.push(v);
    }
    return { ...j, items };
  }
  let itemsP = null;
  // the item list with its edits (craft.js, creator.js, rolls.js and table.js ask for it this way)
  function items() {
    if (!itemsP) itemsP = fetch('content/items.json').then(r => r.json()).then(j => { RAW.item = j; return applyItems(j); });
    return itemsP.then(j => JSON.parse(JSON.stringify(j)));
  }

  /* ---------- what an entry looks like now ---------- */
  function current(k) {
    if (k.file === 'item') return items().then(j => { const it = (j.items || []).find(x => x.id === k.head); return it ? JSON.stringify(it, null, 2) : ''; });
    const text = applyText(k.file, RAW[k.file] || '');
    const lines = text.split(/\r?\n/), g = index(lines).find(x => same(x.title, k.grp));
    if (!g) return Promise.resolve('');
    const e = g.entries.find(x => same(x.title, k.head));
    if (!e) return Promise.resolve('');
    if (k.file === 'spell') { const ln = lines.slice(e.start + 1, e.end).find(l => spellRe(k.line).test(l)); return Promise.resolve(ln || ''); }
    return Promise.resolve(tidy(lines.slice(e.start, e.end).join('\n')));
  }
  // the edit key for something in the handbook (null if it can't be edited here)
  function keyFor(i) {
    if (!i) return null;
    if (i.type === 'race') return { file: 'race', grp: i.group, head: i.name };
    if (i.type === 'class') return { file: 'class', grp: i.category, head: i.name };
    if (i.type === 'subclass') return { file: 'subclass', grp: i.group.title, head: i.name };
    if (i.type === 'spell') return { file: 'spell', grp: i.school, head: `Tier ${i.tier}`, line: i.name };
    if ((i.type === 'adv' || i.type === 'god') && i.name !== i.chapter) return { file: i.type, grp: i.chapter, head: i.name };
    return null;
  }
  const encode = k => JSON.stringify([k.file, k.grp || '', k.head || '', k.line || '', k.isNew ? 1 : 0]);
  const decode = s => { try { const a = JSON.parse(s); return { file: a[0], grp: a[1], head: a[2], line: a[3], isNew: !!a[4] }; } catch (e) { return null; } };
  const editOf = k => EDITS.find(e => keyOf(e) === keyOf(k));

  /* ---------- saving ---------- */
  async function save(k, body) {
    const row = { file: k.file, grp: k.grp || '', head: k.head || '', line: k.line || '', body, updated_at: new Date().toISOString() };
    const r = await sb().from('content_edits').upsert(row, { onConflict: 'file,grp,head,line' });
    if (r.error) return missing(r.error) ? SETUP : friendly(r.error);
    return '';
  }
  async function revert(k) {
    const r = await sb().from('content_edits').delete().eq('file', k.file).eq('grp', k.grp || '').eq('head', k.head || '').eq('line', k.line || '');
    if (r.error) return missing(r.error) ? SETUP : friendly(r.error);
    return '';
  }
  // after a change, the site loads again so every page sees it
  const reloadTo = hash => { lsSet(CACHE, ''); location.hash = hash; location.reload(); };

  /* ---------- checks before saving ---------- */
  function check(k, text) {
    const t = tidy(text);
    if (!t) return 'There’s nothing to save. To take it out of the handbook, use Remove.';
    if (k.file === 'item') { try { const v = JSON.parse(t); if (!v || typeof v !== 'object' || !v.id || !v.name) return 'An item needs at least an "id" and a "name".'; if (!k.isNew && v.id !== k.head) return `Keep the id as "${k.head}" (it’s how characters find the item).`; } catch (e) { return 'That isn’t valid JSON: ' + e.message; } return ''; }
    if (k.file === 'spell') {
      const ls = t.split('\n').filter(l => l.trim());
      if (ls.length !== 1 || !/^\s*-\s+[^|]+\|[^|]*\|[^|]*\|.+$/.test(ls[0])) return 'A spell is one line: - Name | dice or effect | source | description (leave a part empty with nothing between the bars).';
      return '';
    }
    const first = t.split('\n')[0];
    if (!/^## \S/.test(first)) return 'Start with the heading: ## Name';
    if (/^# /m.test(t)) return 'Only one entry at a time: a line starting with a single # would start a new group.';
    if (/^## /m.test(t.split('\n').slice(1).join('\n'))) return 'Only one entry at a time: there’s a second ## heading in it.';
    return '';
  }
  const titleOf = (k, text) => k.file === 'item' ? ((() => { try { return JSON.parse(text).name; } catch (e) { return ''; } })() || k.head)
    : k.file === 'spell' ? ((String(text).match(/^\s*-\s+([^|]+)/) || [])[1] || k.line || '').trim() : ((String(text).match(/^## (.+)$/m) || [])[1] || k.head || '').trim();
  const TEMPLATE = {
    race: n => `## ${n}\nhp: 5\nimp: 2\nlanguages: Common\n\nA line or two about them.\n\n### First trait\nWhat it does.\n\n### Second trait\nWhat it does.\n\n### Feat 3: Name\n**Unlock:** How it's unlocked.\n\nWhat it does.\n\n### Feat 4: Name\n**Unlock:** How it's unlocked.\n\nWhat it does.`,
    class: n => `## ${n}\nhp: 10\nhit die: d8\ndefence: 10\nweapons: Simple weapons\n\nWhat the class is about.`,
    subclass: n => `## ${n}\n\nWhat the path is about, then its abilities.`,
    spell: n => `- ${n} | 1d6 | | What the spell does.`,
    adv: n => `## ${n}\n\nThe rule.`,
    god: n => `## ${n}\n\nWho they are.`,
    item: n => JSON.stringify({ id: n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), name: n, cat: 'gear', cp: 100, kg: 1 }, null, 2),
  };

  /* ---------- the wording check (B14): undefined terms and vague phrases ---------- */
  // each rule: what to look for, and what to write instead. `skip` leaves out matches that are already right
  const WORDING = [
    { id: 'stat', label: 'Stats in small letters', say: 'Write the stat in capitals: “DEX save”, “WIS check”.',
      re: /\b(?:str|dex|int|wis|per|cha|strength|dexterity|intelligence|wisdom|perception|charisma) (?:saves?|checks?|rolls?)\b/gi, skip: m => /^(?:STR|DEX|INT|WIS|PER|CHA) /.test(m) },
    { id: 'hp', label: '“hp” in small letters', say: 'Write HP.', re: /\bhp\b/gi, skip: m => m === 'HP' },
    { id: 'dnd', label: 'Points to D&D', say: 'State the handbook’s own rule (Core rules or Rules of play).', re: /\bas in (?:D&D|the core rules|5e)\b/gi },
    { id: 'dndword', label: 'D&D words with no rule here', say: 'The handbook has no such rule: use its own words (a daily spell use, a tier, Defence, a save against your stat, binding with I.M.P.).',
      re: /\bspell slots?\b|\bspell levels?\b|\bsaving throws?\b|\barmou?r class\b|\bDC ?\d*\b|\bproficien(?:cy|t)\b|\bcantrips?\b|\battun(?:e|ed|ement)\b|\bability scores?\b/gi },
    { id: 'metres', label: 'Metres', say: 'Distances are in feet (1 m is about 3 ft).', re: /\b\d+(?:\.\d+)?\s?m\b(?![\w'’])/g },
    { id: 'dmgout', label: '“Damage out” and “damage in”', say: 'Clearer as “the damage you deal” and “the damage you take”.', re: /\bdamage out\b|\bdamage in\b(?=[ ,.]+(?:is|are|halved|doubled|tripled|quartered)\b|[.,])|\bdamage received\b/gi },
    { id: 'fight', label: '“Per fight”', say: 'Use the keyword: “per combat”.', re: /\b(?:per|once a|twice a|times a|each) fight\b/gi },
    { id: 'vague', label: 'No number given', say: 'Give a number: turns, minutes, feet or uses.', re: /\b(?:a few|a while|for a time|a short time|briefly|some time)\b/gi },
    { id: 'difficulty', label: '“Difficulty”', say: 'Saves are against the roller’s own stat: say how much harder, as −N to the roll.', re: /\bdifficulty\b/gi },
    { id: 'cool', label: '“Rule of cool”', say: 'Say what happens, or that the DM decides.', re: /\brule of cool\b/gi },
  ];
  function wordingHits(text) {
    const out = [];
    const t = String(text || '').replace(/<!--[\s\S]*?-->/g, '').replace(/^[a-z][a-z ]{0,20}:.*$/gm, '');   // not the key: value lines (hp: 10)
    for (const w of WORDING) {
      for (const m of t.matchAll(w.re)) {
        if (w.skip && w.skip(m[0])) continue;
        const a = Math.max(0, m.index - 40), b = Math.min(t.length, m.index + m[0].length + 40);
        out.push({ w, text: m[0], near: (a ? '…' : '') + t.slice(a, b).replace(/\s+/g, ' ').trim() + (b < t.length ? '…' : '') });
      }
    }
    return out;
  }
  // every entry of the handbook that can be edited here, as [key, text]
  function allEntries() {
    const out = [];
    for (const kind of ['race', 'class', 'subclass', 'adv', 'spell']) {
      const lines = applyText(kind, RAW[kind] || '').split(/\r?\n/);
      for (const g of index(lines)) for (const e of g.entries) {
        if (kind === 'spell') {
          for (let i = e.start + 1; i < e.end; i++) { const m = lines[i].match(/^\s*[-*]\s+([^|]+?)\s*\|/); if (m) out.push([{ file: kind, grp: g.title, head: e.title, line: m[1] }, lines[i]]); }
        } else out.push([{ file: kind, grp: g.title, head: e.title }, lines.slice(e.start, e.end).join('\n')]);
      }
    }
    return out;
  }
  const DRAFT_RE = /^\|\s*\*\*Draft[^|\n]*\|\s*$/m;
  let WCHECK = null;   // { rules: [{ w, rows: [{ k, near }] }], drafts: [{ k, text }] } once worked out
  function runCheck() {
    const by = new Map(WORDING.map(w => [w.id, { w, rows: [] }]));
    const drafts = [];
    for (const [k, text] of allEntries()) {
      for (const h of wordingHits(k.file === 'spell' ? text : text.replace(/^## .+\n?/, ''))) by.get(h.w.id).rows.push({ k, near: h.near });
      if (k.file !== 'spell' && DRAFT_RE.test(text)) drafts.push({ k, text });
    }
    WCHECK = { rules: [...by.values()].filter(r => r.rows.length), drafts };
  }
  const where = k => `${k.file === 'spell' ? k.line : k.head}${k.grp ? ' · ' + k.grp : ''}`;
  function checkView(ctx, redraw) {
    const openBtn = k => el('button', { class: 'mini', onclick: () => { P.draft = null; ctx.go({ ed: encode(k) }); } }, 'Open');
    const approve = d => el('button', { class: 'mini', title: 'Takes the Draft note out, as an edit you can undo', onclick: async ev => {
      if (!ev.currentTarget.dataset.sure) { ev.currentTarget.dataset.sure = '1'; ev.currentTarget.textContent = 'Approve and take the note out?'; return; }
      const body = tidy(d.text.split('\n').filter(l => !/^\|\s*\*\*Draft/.test(l)).join('\n').replace(/\n{3,}/g, '\n\n'));
      const m = await save(d.k, body); if (m) { P.msg = m; redraw(); } else reloadTo('#tab=edit'); } }, 'Approve');
    return [
      el('h2', { class: 'section-head' }, 'Drafts waiting for sign-off'),
      !WCHECK ? el('p', {}, el('button', { class: 'btn small', onclick: () => { runCheck(); redraw(); } }, 'Find drafts and check the wording')) : null,
      WCHECK ? (WCHECK.drafts.length ? el('div', { class: 'ed-list ed-drafts' }, el('ul', {}, ...WCHECK.drafts.map(d => el('li', {},
        el('span', { class: 'ed-what' }, where(d.k), el('span', { class: 'bs-fine' }, ' · ' + plainDraft(d.text))), openBtn(d.k), approve(d)))))
        : el('p', { class: 'd-note' }, 'No rules or class guides are marked Draft.')) : null,
      el('h2', { class: 'section-head' }, 'Wording check'),
      el('p', {}, 'Phrases the rules don’t define, or that leave a number out, across races, classes, subclasses, rules and spells. Nothing is changed: open an entry to fix it.'),
      WCHECK ? (WCHECK.rules.length ? el('div', { class: 'ed-check' }, ...WCHECK.rules.map(r => el('details', { class: 'ed-rule' },
        el('summary', {}, el('strong', {}, r.w.label), ` · ${r.rows.length}`, el('span', { class: 'bs-fine' }, ' · ' + r.w.say)),
        el('ul', {}, ...r.rows.slice(0, 200).map(x => el('li', {}, el('span', { class: 'ed-what' }, el('strong', {}, where(x.k)), el('span', { class: 'bs-fine ed-near' }, x.near)), openBtn(x.k))),
          r.rows.length > 200 ? el('li', { class: 'bs-fine' }, `and ${r.rows.length - 200} more`) : null))))
        : el('p', { class: 'd-note' }, 'Nothing to flag.')) : null,
      WCHECK ? el('p', {}, el('button', { class: 'mini', onclick: () => { runCheck(); redraw(); } }, 'Check again')) : null,
    ];
  }
  const plainDraft = t => ((t.match(DRAFT_RE) || [''])[0]).replace(/^\|\s*|\s*\|$/g, '').replace(/\*\*/g, '').slice(0, 160);
  // under the editor's preview: what the check finds in the text being written
  function wordingNote(text) {
    const hits = wordingHits(String(text).replace(/^## .+\n?/, ''));
    if (!hits.length) return el('div', { class: 'ed-warn', hidden: true });
    const seen = new Map(); for (const h of hits) if (!seen.has(h.w.id)) seen.set(h.w.id, { w: h.w, eg: [] }); for (const h of hits) { const x = seen.get(h.w.id); if (x.eg.length < 3 && !x.eg.includes(h.text)) x.eg.push(h.text); }
    return el('div', { class: 'ed-warn', role: 'note' }, el('strong', {}, 'Wording check'),
      el('ul', {}, ...[...seen.values()].map(x => el('li', {}, `“${x.eg.join('”, “')}”: ${x.w.say}`))));
  }

  /* ---------- the page (DM: Edit content) ---------- */
  const P = { draft: null, draftFor: '', msg: '', busy: false, add: { kind: 'race', grp: '', tier: 1, name: '' }, preview: true };
  function groupsOf(kind) {
    if (kind === 'item') return [];
    const text = applyText(kind, RAW[kind] || '');
    return index(text.split(/\r?\n/)).map(g => g.title).filter(t => t && t !== 'Introduction');
  }
  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Edit content · Player’s Handbook';
    if (!admin()) { box.replaceChildren(el('div', { class: 'empty' }, el('strong', {}, 'For the DM'), 'Only the DM can edit the handbook.')); return; }
    const k = ctx.ed ? decode(ctx.ed) : null;
    box.replaceChildren(el('div', { class: 'ed-page' }, ...(k ? editorView(k, ctx, box, meta) : listView(ctx, box, meta))));
  }
  function listView(ctx, box, meta) {
    const redraw = () => page(box, meta, ctx);
    const byFile = Object.keys(KINDS).map(f => [f, EDITS.filter(e => e.file === f)]).filter(([, xs]) => xs.length);
    const A = P.add;
    const grps = groupsOf(A.kind);
    if (A.kind !== 'item' && !grps.some(g => same(g, A.grp))) A.grp = grps[0] || '';
    const start = () => {
      const n = A.name.trim();
      if (!n) { P.msg = 'Give it a name first.'; redraw(); return; }
      const k = A.kind === 'item' ? { file: 'item', grp: '', head: TEMPLATE.item(n) && JSON.parse(TEMPLATE.item(n)).id, isNew: true }
        : A.kind === 'spell' ? { file: 'spell', grp: A.grp, head: `Tier ${A.tier}`, line: n, isNew: true }
        : { file: A.kind, grp: A.grp, head: n, isNew: true };
      P.draft = TEMPLATE[A.kind](n); P.draftFor = encode(k); P.msg = '';
      ctx.go({ ed: encode(k) });
    };
    return [
      el('h1', {}, 'Edit content'),
      el('p', {}, 'Change races, classes, subclasses, spells, rules, gods and items here. Edits show for everyone as soon as you save, laid over the files in content/. Open anything in the handbook and press ', el('strong', {}, 'Edit'), ' to change it.'),
      el('h2', { class: 'section-head' }, 'Add something new'),
      el('div', { class: 'ed-add' },
        el('label', { class: 'bm-lab col' }, 'What', el('select', { class: 'select', onchange: e => { A.kind = e.target.value; A.grp = ''; redraw(); } }, ...Object.entries(KINDS).map(([kk, v]) => el('option', { value: kk, selected: A.kind === kk }, v.label)))),
        A.kind !== 'item' ? el('label', { class: 'bm-lab col' }, A.kind === 'spell' ? 'School' : A.kind === 'subclass' ? 'Class path' : 'Under', el('select', { class: 'select', onchange: e => { A.grp = e.target.value; } }, ...grps.map(g => el('option', { value: g, selected: same(g, A.grp) }, g)))) : null,
        A.kind === 'spell' ? el('label', { class: 'bm-lab col' }, 'Tier', el('select', { class: 'select', onchange: e => { A.tier = +e.target.value; } }, ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(t => el('option', { value: String(t), selected: A.tier === t }, `Tier ${t}`)))) : null,
        el('label', { class: 'bm-lab col' }, 'Name', el('input', { type: 'text', maxlength: 80, value: A.name, oninput: e => { A.name = e.target.value; }, onkeydown: e => { if (e.key === 'Enter') start(); } })),
        el('button', { class: 'btn small primary', onclick: start }, 'Start writing')),
      el('h2', { class: 'section-head' }, `Your edits (${EDITS.length})`),
      EDITS.length ? el('div', { class: 'ed-list' }, ...byFile.map(([f, xs]) => el('section', {},
        el('h3', { class: 'pl-h' }, `${KINDS[f].label}s · ${KINDS[f].file.replace('content/', '')}`),
        el('ul', {}, ...xs.map(e => el('li', {},
          el('span', { class: 'ed-what' + (e.body == null ? ' gone' : '') }, e.body == null ? 'Removed: ' : '', titleOf(e, e.body || '') || e.line || e.head, e.grp ? el('span', { class: 'bs-fine' }, ` · ${e.grp}${f === 'spell' ? ', ' + e.head : ''}`) : null),
          el('span', { class: 'bs-fine' }, new Date(e.updated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })),
          e.body != null ? el('button', { class: 'mini', onclick: () => { P.draft = null; ctx.go({ ed: encode(e) }); } }, 'Open') : null,
          el('button', { class: 'mini', onclick: async ev => { if (!ev.currentTarget.dataset.sure) { ev.currentTarget.dataset.sure = '1'; ev.currentTarget.textContent = 'Undo this edit?'; return; } const m = await revert(e); if (m) { P.msg = m; redraw(); } else reloadTo('#tab=edit'); } }, 'Undo'))))))) : el('p', { class: 'd-note' }, 'No edits yet: the handbook is exactly the files in content/.'),
      EDITS.length ? el('h2', { class: 'section-head' }, 'Put the edits into the files') : null,
      EDITS.length ? el('p', {}, 'Download the edited files and put them in content/ in the repo (replacing the old ones). Once they’re live, ', el('strong', {}, 'Clear the edits'), ' so they aren’t laid over the files twice.') : null,
      EDITS.length ? el('div', { class: 'ed-dl' }, ...byFile.map(([f]) => el('button', { class: 'btn small', onclick: () => download(f) }, `Download ${KINDS[f].file.replace('content/', '')}`)),
        el('button', { class: 'mini danger', onclick: async ev => { if (!ev.currentTarget.dataset.sure) { ev.currentTarget.dataset.sure = '1'; ev.currentTarget.textContent = 'Clear every edit? (Download first)'; return; } const r = await sb().from('content_edits').delete().neq('file', ''); if (r.error) { P.msg = friendly(r.error); redraw(); } else reloadTo('#tab=edit'); } }, 'Clear the edits')) : null,
      ...checkView(ctx, redraw),
      P.msg ? el('p', { class: 'notes-msg', role: 'status' }, P.msg) : null,
    ];
  }
  async function download(f) {
    let text, name = KINDS[f].file.replace('content/', '');
    if (f === 'item') { const j = await items(); text = JSON.stringify(j, null, 2) + '\n'; }
    else text = applyText(f, RAW[f] || '');
    const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: f === 'item' ? 'application/json' : 'text/markdown' })), download: name });
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function editorView(k, ctx, box, meta) {
    const redraw = () => page(box, meta, ctx);
    const id = encode(k);
    if (P.draftFor !== id) { P.draftFor = id; P.draft = null; P.msg = ''; current(k).then(t => { if (P.draftFor === id && P.draft === null) { P.draft = t; redraw(); } }); }
    const ed = editOf(k), isNew = k.isNew && !ed;
    const label = `${KINDS[k.file].label}${k.grp ? ` · ${k.grp}` : ''}${k.file === 'spell' ? `, ${k.head}` : ''}`;
    if (P.draft === null) return [el('p', { class: 'd-note' }, 'Opening…')];
    const ta = el('textarea', { class: 'ed-text', spellcheck: 'true', 'aria-label': 'The entry, as it is in the file', rows: Math.min(40, Math.max(k.file === 'spell' ? 3 : 14, P.draft.split('\n').length + 2)),
      oninput: e => { P.draft = e.target.value; const pv = box.querySelector('.ed-preview'); if (pv) pv.replaceWith(preview(k, P.draft)); const wn = box.querySelector('.ed-warn'); if (wn && k.file !== 'item') wn.replaceWith(wordingNote(P.draft)); } }, P.draft);
    const err = el('p', { class: 'notes-msg ed-msg', role: 'status' }, P.msg);
    const doSave = async () => {
      const bad = check(k, P.draft); if (bad) { err.textContent = bad; return; }
      err.textContent = 'Saving…';
      // a new entry is keyed by its own name; an existing one keeps its original key, even if renamed
      const key = k.isNew && !ed ? (k.file === 'spell' ? { ...k, line: titleOf(k, P.draft) } : k.file === 'item' ? { ...k, head: JSON.parse(P.draft).id } : { ...k, head: titleOf(k, P.draft) }) : k;
      const m = await save(key, tidy(P.draft));
      if (m) { err.textContent = m; return; }
      reloadTo(ctx.backHash(key, titleOf(k, P.draft)));
    };
    return [
      el('p', {}, el('button', { class: 'back', onclick: () => ctx.go({ ed: '' }) }, '← All edits')),
      el('div', { class: 'd-kicker' }, el('span', { class: 'badge' }, isNew ? 'New' : ed ? 'Edited' : 'From the file'), label),
      el('h1', {}, titleOf(k, P.draft) || (isNew ? 'New entry' : k.head)),
      el('p', { class: 'bs-fine' }, k.file === 'spell' ? 'One line: - Name | dice or effect | source (class or subclass, empty for school spells) | description.'
        : k.file === 'item' ? 'The item as JSON, as in items.json. Keep its "id".'
        : 'As in the file: the ## heading, then "key: value" lines, a blank line, and the text. ### starts a trait, feat or ability. **bold** and *italic* work.'),
      el('div', { class: 'ed-split' }, ta, k.file === 'item' ? null : preview(k, P.draft)),
      k.file === 'item' ? null : wordingNote(P.draft),
      el('div', { class: 'ed-btns' },
        el('button', { class: 'btn small primary', onclick: doSave }, 'Save for everyone'),
        el('button', { class: 'btn small', onclick: () => ctx.go({ ed: '' }) }, 'Cancel'),
        ed ? el('button', { class: 'mini', onclick: async ev => { if (!ev.currentTarget.dataset.sure) { ev.currentTarget.dataset.sure = '1'; ev.currentTarget.textContent = 'Go back to the file’s version?'; return; } const m = await revert(k); if (m) err.textContent = m; else reloadTo(ctx.backHash(k, k.line || k.head)); } }, 'Undo my edit') : null,
        !isNew && !(ed && ed.body == null) ? el('button', { class: 'mini danger', onclick: async ev => { if (!ev.currentTarget.dataset.sure) { ev.currentTarget.dataset.sure = '1'; ev.currentTarget.textContent = 'Take it out of the handbook?'; return; } const m = await save(k, null); if (m) err.textContent = m; else reloadTo('#tab=edit'); } }, 'Remove from the handbook') : null),
      err,
    ];
  }
  function preview(k, text) {
    let html = '';
    if (k.file === 'spell') { const p = String(text).replace(/^\s*-\s+/, '').split('|').map(s => s.trim()); html = `<p><strong>${esc(p[0] || '')}</strong>${p[1] ? ' · ' + esc(p[1]) : ''}${p[2] ? ' · <em>' + esc(p[2]) + '</em>' : ''}</p>${md(p.slice(3).join(' | '))}`; }
    else html = md(String(text).replace(/^## .+\n?/, '').replace(/^([a-z][a-z ]{0,20}):\s*(.*)$/gm, '- **$1:** $2'));
    return el('div', { class: 'ed-preview prose', 'aria-label': 'Preview', html });
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  return { load, apply, items, keyFor, encode, page, wordingHits, count: () => EDITS.length, edited: i => { const k = keyFor(i); return !!(k && editOf(k)); } };
};
