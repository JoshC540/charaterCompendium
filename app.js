/* Character Compendium — loads the markdown files in /content, then provides search, filters and detail views. */
(() => {
  'use strict';

  const FILES = {
    race: 'content/races.md',
    class: 'content/classes.md',
    subclass: 'content/subclasses.md',
    spell: 'content/spells.md',
    adv: 'content/advancement.md',
    god: 'content/gods.md',
    patch: 'content/patch-notes.md',
  };
  const TYPES = ['race', 'class', 'subclass', 'spell', 'adv', 'god', 'patch'];
  const DOC_TYPES = ['adv', 'god', 'patch'];
  const TYPE_LABEL = { all: 'All', race: 'Races', class: 'Classes', subclass: 'Subclasses', spell: 'Spells', adv: 'Rules', god: 'Gods', notes: 'Notes', chars: 'Characters', bank: 'Party money', craft: 'Crafting', atlas: 'Atlas', patch: 'Patch Notes', settings: 'Settings', beast: 'Volume I', vol2: 'Volume II', vol3: 'Volume III', vol4: 'Volume IV', named: 'Named monsters', forge: 'Dragons & elementals', encounter: 'Encounters', fight: 'Combat tracker', lab: 'Balance lab', brules: 'Monster rules', session: 'Session', party: 'The party', shops: 'Shops', jobs: 'Contracts', stand: 'Standing', down: 'Downtime', hold: 'Holdings', cards: 'Card games', journal: 'Monster journal', zero: 'Session zero', letters: 'Letters', rivals: 'Rivals', shelf: 'One-shots', tables: 'Roll tables', clocks: 'Clocks', players: 'Player tracker', rumours: 'Rumours', villains: 'Villains', dmscreen: 'DM screen', dungeon: 'Dungeons', embers: 'Embers', fates: 'Fates', masks: 'Masks', cal: 'Calendar', story: 'Story', screen: 'Table screen', finals: 'Final classes', mapmaker: 'Map maker', legend: 'Legendary forge', fx: 'Effects', edit: 'Edit content', book: 'Print the handbook' };
  const DM_TABS = ['session', 'beast', 'vol2', 'vol3', 'vol4', 'named', 'forge', 'encounter', 'fight', 'lab', 'brules', 'mapmaker', 'legend', 'fx'];
  const TYPE_ONE = { race: 'Race', class: 'Class', subclass: 'Subclass', spell: 'Spell', adv: 'Advancement', god: 'Book of Gods', patch: 'Patch notes' };
  // the new layout (ux.js) is on while <html data-layout="new">; with the old layout none of it is made and every line here runs as before
  const NEWUX = () => document.documentElement.dataset.layout === 'new';
  let UX = null, UXT = null;

  const $ = (sel, root = document) => root.querySelector(sel);
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'html') n.innerHTML = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid.nodeType ? kid : document.createTextNode(kid));
    return n;
  };
  const LOCK_SVG = '<svg class="lock" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="8" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke-width="1.6"/></svg>';
  const lockBadge = (cls, label) => el('span', { class: `badge ${cls}`, title: 'Locked', html: LOCK_SVG + esc(label) });
  const slug = s => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const norm = s => (s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/['’]/g, '').replace(/[^a-z0-9+]+/g, ' ').trim();
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------------- markdown ---------------- */

  function parseDoc(text) {
    text = text.replace(/<!--[\s\S]*?-->/g, '');
    const groups = [];
    let g = null, e = null, metaMode = false;
    const target = () => e || g;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.replace(/\s+$/, '');
      let m;
      if ((m = line.match(/^# (.+)$/))) {
        g = { title: m[1].trim(), meta: {}, body: [], entries: [] };
        groups.push(g); e = null; metaMode = true; continue;
      }
      if ((m = line.match(/^## (.+)$/))) {
        if (!g) { g = { title: '', meta: {}, body: [], entries: [] }; groups.push(g); }
        e = { title: m[1].trim(), meta: {}, body: [] };
        g.entries.push(e); metaMode = true; continue;
      }
      if (metaMode && (m = line.match(/^([a-z][a-z ]{0,20}):\s*(.*)$/))) {
        target().meta[m[1].trim()] = m[2].trim(); continue;
      }
      metaMode = false;
      if (target()) target().body.push(line);
    }
    const tidy = arr => arr.join('\n').replace(/^\n+|\n+$/g, '');
    for (const grp of groups) {
      grp.body = tidy(grp.body);
      for (const en of grp.entries) en.body = tidy(en.body);
    }
    return groups;
  }

  function inline(s) {
    return esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, '$1<em>$2</em>')
      .replace(/`(.+?)`/g, '<code>$1</code>');
  }

  function table(rows) {
    rows = rows.filter(r => !/^[\s|:-]+$/.test(r));   // ignore markdown separator rows like | --- |
    const cells = rows.map(r => r.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map(c => c.trim()));
    const cols = Math.max(...cells.map(r => r.length));
    if (cols === 1) return `<div class="callout">${cells.map(r => `<p>${inline(r[0])}</p>`).join('')}</div>`;
    const [head, ...body] = cells;
    const narrow = Array.from({ length: cols }, (_, k) => body.length > 0 && body.every(r => plain(r[k] || '').length <= 6));
    const lab = k => tag => tag === 'td' ? ` data-label="${esc(plain(head[k] || ''))}"` : '';
    const tr = (r, tag) => `<tr>${Array.from({ length: cols }, (_, k) => `<${tag}${narrow[k] ? ' class="nar"' : ''}${lab(k)(tag)}>${inline(r[k] || '')}</${tag}>`).join('')}</tr>`;
    // size columns by how much text they hold, so long descriptions get the room
    const wts = Array.from({ length: cols }, (_, k) => narrow[k] ? 0 : Math.sqrt(Math.max(8, body.reduce((n, r) => n + plain(r[k] || '').length, 0) / Math.max(1, body.length))));
    const total = wts.reduce((a, b) => a + b, 0) || 1;
    const colgroup = `<colgroup>${wts.map(w => `<col style="width:${w ? Math.round(w / total * 100) : 1}%">`).join('')}</colgroup>`;
    const noHead = head.every(c => !c);
    return `<div class="table-wrap"><table${cols >= 3 && !noHead ? ' class="stack"' : ''}>${colgroup}${noHead ? '' : `<thead>${tr(head, 'th')}</thead>`}<tbody>${body.map(r => tr(r, 'td')).join('')}</tbody></table></div>`;
  }

  // Status effects: one list (content/statuses.json) for the Core rules page, the Monster rules page and the combat tracker
  function statusMd(j) {
    if (!j || !j.statuses) return 'The status effects list didn’t load. Reload the page to try again.';
    const cell = t => String(t || '').replace(/\|/g, '/');
    const rows = j.statuses.map(s => `| **${s.name}** | ${cell(s.effect)} | ${cell(s.max)} | ${cell(s.ends)} |`);
    const ex = j.statuses.find(s => s.levels);
    return [
      `${j.rules} Effects that happen each turn happen at the start of the affected creature's turn.`, '',
      '| Status | Effect | Max | How it ends |', ...rows,
      ...(ex ? ['', `### ${ex.name}`, '', '| Level | Effect |', ...ex.levels.map((t, i) => `| **${i + 1}** | ${cell(t)} |`)] : []),
    ].join('\n');
  }
  let STATUSES = null;

  function md(src) {
    if (!src) return '';
    const out = [];
    let para = [];
    let rows = [];
    const stack = []; // open lists: { depth, tag }
    const flushPara = () => {
      if (!para.length) return;
      const txt = para.join(' ');
      const cls = /^\*\*Unlock:\*\*/.test(txt) ? ' class="unlock"' : '';
      out.push(`<p${cls}>${inline(txt)}</p>`);
      para = [];
    };
    const closeLists = (depth = -1) => {
      while (stack.length && stack[stack.length - 1].depth > depth) { out.push(`</li></${stack.pop().tag}>`); }
    };
    const flushTable = () => { if (rows.length) { out.push(table(rows)); rows = []; } };
    for (const line of src.split('\n')) {
      let m;
      if (/^\s*\|/.test(line)) { flushPara(); closeLists(); rows.push(line); continue; }
      flushTable();
      if (!line.trim()) { flushPara(); closeLists(); continue; }
      if ((m = line.match(/^(#{3,4}) (.+)$/))) {
        flushPara(); closeLists();
        const lvl = m[1].length;
        out.push(`<h${lvl} id="h-${slug(m[2])}">${inline(m[2])}</h${lvl}>`);
        continue;
      }
      if ((m = line.match(/^(\s*)(?:([-*])|\d+\.) (.+)$/))) {
        flushPara();
        const depth = Math.floor(m[1].length / 2);
        const tag = m[2] ? 'ul' : 'ol';
        const top = stack.length ? stack[stack.length - 1].depth : -1;
        if (depth > top) { out.push(`<${tag}><li>`); stack.push({ depth, tag }); }
        else {
          closeLists(depth);
          if (stack.length && stack[stack.length - 1].tag !== tag) { out.push(`</li></${stack.pop().tag}><${tag}><li>`); stack.push({ depth, tag }); }
          else out.push('</li><li>');
        }
        out.push(inline(m[3]));
        continue;
      }
      if (stack.length) { out.push(' ' + inline(line.trim())); continue; }
      para.push(line.trim());
    }
    flushTable(); flushPara(); closeLists();
    return out.join('');
  }

  const plain = s => (s || '').replace(/^#+ /gm, '').replace(/^\s*(?:[-*]|\d+\.) /gm, '').replace(/\|/g, ' ').replace(/\*\*|\*|`/g, '').replace(/\s+/g, ' ').trim();

  /* ---------------- data ---------------- */

  const DB = { items: [], byId: new Map(), raceIntros: {}, subGroups: [], schools: [], sourceIndex: new Map(), classOrder: [], docs: { adv: [], god: [], patch: [] } };

  // first readable paragraph of a body: skips tables, headings and lists
  const firstPara = body => {
    for (const block of (body || '').split(/\n\s*\n/)) {
      const b = block.trim();
      if (!b || /^(\||#|\s*[-*] |\d+\. )/.test(b)) continue;
      return plain(b);
    }
    return '';
  };

  function uniqueId(base) {
    let id = base, i = 2;
    while (DB.byId.has(id)) id = `${base}-${i++}`;
    return id;
  }
  function add(item) {
    item.id = uniqueId(item.id);
    item.order = DB.items.length;
    DB.items.push(item);
    DB.byId.set(item.id, item);
    item._name = norm(item.name);
    item._meta = norm(item.metaText || '');
    // the full text for search is worked out the first time anyone searches, not while the page is opening
    let body = null;
    Object.defineProperty(item, '_body', { get: () => body === null ? (body = norm(plain(item.bodyText || ''))) : body, configurable: true });
    return item;
  }

  function build(raw) {
    // Races
    for (const g of parseDoc(raw.race)) {
      if (g.body) DB.raceIntros[g.title] = g.body;
      const isPrime = /prime/i.test(g.title);
      for (const e of g.entries) {
        add({
          type: 'race', id: `race/${slug(e.title)}`, name: e.title, meta: e.meta, body: e.body, group: g.title,
          prime: isPrime, base: e.meta.base || null,
          metaText: `race ${g.title} ${isPrime ? 'prime primal alpha variant' : ''} ${Object.values(e.meta).join(' ')}`, bodyText: e.body,
          snippet: plain(e.body.split('\n\n')[0]),
        });
      }
    }
    for (const r of DB.items) if (r.type === 'race' && r.prime && r.base) {
      const b = DB.byId.get(`race/${slug(r.base)}`);
      if (b) { b.primeId = r.id; r.baseId = b.id; }
    }
    // Classes
    for (const g of parseDoc(raw.class)) {
      for (const e of g.entries) {
        DB.classOrder.push(e.title);
        add({
          type: 'class', id: `class/${slug(e.title)}`, name: e.title, category: g.title, meta: e.meta, body: e.body,
          metaText: `class ${g.title} ${Object.values(e.meta).join(' ')}`, bodyText: e.body,
          snippet: plain(e.body.split('\n\n')[0]),
        });
      }
    }
    // Subclasses
    for (const g of parseDoc(raw.subclass)) {
      const group = {
        title: g.title, key: slug(g.title), className: g.meta.class || g.title,
        spellsTag: g.meta.spells || null, intro: g.body, items: [],
        // "school spells: pick 12 from Fire Magic, Water Magic, …": the path builds its own list instead of taking one school's
        schoolPick: (() => { const m = String(g.meta['school spells'] || '').match(/pick\s+(\d+)\s+from\s+(.+)/i); return m ? { n: +m[1], schools: m[2].split(',').map(s => s.trim()).filter(Boolean) } : null; })(),
      };
      DB.subGroups.push(group);
      if (group.spellsTag) DB.sourceIndex.set(group.spellsTag, { classId: `class/${slug(group.className)}`, group });
      for (const e of g.entries) {
        const upcoming = e.meta.status === 'upcoming';
        const sixth = e.meta.sixth === 'yes';
        const it = add({
          type: 'subclass', id: `subclass/${group.key}/${slug(e.title)}`, name: e.title, group, className: group.className,
          upcoming, sixth, spellsTag: e.meta.spells || null, body: e.body,
          metaText: `subclass ${group.title} ${group.className} ${e.meta.spells || ''} ${sixth ? 'sixth locked' : ''}`, bodyText: e.body,
          snippet: upcoming ? (e.body ? plain(e.body) + ' · ' : '') + 'Details not released yet' : plain(e.body.split('\n\n')[0]),
        });
        group.items.push(it);
        if (it.spellsTag) DB.sourceIndex.set(it.spellsTag, { subId: it.id, group });
      }
    }
    // Handbook chapters (Advancement, Gods): every # chapter intro and ## section becomes a readable entry
    for (const t of DOC_TYPES) {
      for (const g of parseDoc(raw[t])) {
        const mk = (name, body, isIntro) => {
          const heads = [...body.matchAll(/^###+ (.+)$/gm)].map(m => m[1]);
          const it = add({
            type: t, id: `${t}/${slug(g.title)}${isIntro ? '' : '/' + slug(name)}`, name, chapter: g.title, body, heads,
            metaText: `${TYPE_LABEL[t]} ${g.title} ${heads.join(' ')}`, bodyText: body,
            snippet: t === 'patch'
              ? plain(((body.match(/^\s*[-*] (.+)$/m) || [])[1]) || firstPara(body))
              : firstPara(body) || (heads.length ? heads.join(' · ') : ''),
          });
          DB.docs[t].push(it);
        };
        if (g.body && g.title !== 'Introduction') mk(g.title, g.body, true);
        for (const e of g.entries) mk(e.title, e.body, false);
      }
    }
    // Spells
    for (const g of parseDoc(raw.spell)) {
      DB.schools.push(g.title);
      for (const e of g.entries) {
        const tier = parseInt((e.title.match(/\d+/) || [0])[0], 10);
        for (const line of e.body.split('\n')) {
          const m = line.match(/^\s*[-*]\s+(.*)$/);
          if (!m) continue;
          const parts = m[1].split('|').map(s => s.trim());
          if (parts.length < 4) { console.warn('Spell line needs 4 fields:', line); continue; }
          const [name, dice, source, ...rest] = parts;
          const desc = rest.join(' | ');
          const sources = source ? source.split(';').map(s => s.trim()).filter(Boolean) : [];
          add({
            type: 'spell', id: `spell/${slug(g.title)}/${tier}/${slug(name)}`, name, school: g.title, tier, dice, sources, desc,
            metaText: `spell ${g.title} tier ${tier} t${tier} ${dice} ${sources.join(' ')}`, bodyText: desc,
            snippet: desc,
          });
        }
      }
    }
    // a spell shared by subclasses of two elements (Mage (Earth) – Sand under Air Magic) is listed under both schools
    for (const i of DB.items) if (i.type === 'spell') {
      i.alsoSchools = [...new Set(i.sources.map(src => { const m = src.match(/\(([^)]+)\)/); return m ? `${m[1]} Magic` : null; }))]
        .filter(sc => sc && sc !== i.school && DB.schools.includes(sc));
    }
  }
  const inSchool = (i, sc) => i.school === sc || (i.alsoSchools || []).includes(sc);
  // the other school(s) a shared spell belongs to, from where it's being viewed
  const sharedWith = (i, here) => [i.school, ...(i.alsoSchools || [])].filter(sc => sc !== (here || i.school));

  const classItem = name => DB.byId.get(`class/${slug(name)}`);
  const spellsFor = tag => DB.items.filter(i => i.type === 'spell' && i.sources.includes(tag));
  const counts = () => {
    const c = { all: DB.items.length };
    for (const t of TYPES) c[t] = DB.items.filter(i => i.type === t).length;
    return c;
  };
  function schoolsForClass(cls) {
    const magic = (cls.meta.magic || '');
    if (!magic) return [];
    const found = [];
    for (const s of DB.schools) {
      const base = s.replace(/ Magic.*$/, '');
      if (magic.includes(s) || new RegExp(`\\b${base}\\b`).test(magic)) found.push(s);
    }
    if (/Elemental/.test(magic)) for (const s of ['Fire Magic', 'Water Magic', 'Earth Magic', 'Air Magic']) if (DB.schools.includes(s) && !found.includes(s)) found.push(s);
    return found;
  }

  /* ---------------- state ---------------- */

  const state = {
    tab: 'all', q: '', qin: '', sel: null, ses: '', char: '', camp: '', acct: '', ent: '', pick: '',
    classCat: '', classCx: '', subClass: '', view: 'rules', showUpcoming: true, school: '', tier: 0, source: '', kind: '', cmp: '',
  };

  function readHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    state.tab = TYPE_LABEL[p.get('tab')] ? p.get('tab') : 'all';
    // Embers, Fates and Masks had tabs of their own before; they're in Card games now
    const oldGame = ['embers', 'fates', 'masks'].includes(state.tab) ? state.tab : '';
    if (oldGame) { state.tab = 'cards'; setTimeout(() => history.replaceState(null, '', hashFor()), 0); }
    state.q = p.get('q') || '';
    state.qin = state.tab === 'all' && state.q ? (p.get('in') || '') : '';
    state.sel = p.get('item') && DB.byId.has(p.get('item')) ? p.get('item') : null;
    state.classCat = p.get('cat') || '';
    state.classCx = /^[123]$/.test(p.get('cx') || '') ? p.get('cx') : '';
    state.view = p.get('view') === 'lore' ? 'lore' : 'rules';
    state.subClass = p.get('class') || '';
    state.school = p.get('school') || '';
    state.tier = parseInt(p.get('tier') || '0', 10) || 0;
    state.source = p.get('source') || '';
    state.kind = state.tab === 'spell' ? (p.get('kind') || '') : '';
    state.cmp = state.tab === 'spell' ? (p.get('cmp') || '') : '';
    state.showUpcoming = p.get('announced') !== '0';
    state.ses = state.tab === 'notes' ? (p.get('ses') || '') : '';
    state.char = state.tab === 'chars' ? (p.get('char') || '') : '';
    state.camp = state.tab === 'bank' ? (p.get('camp') || '') : '';
    state.acct = state.tab === 'bank' ? (p.get('acct') || '') : '';
    state.ent = state.tab === 'atlas' ? (p.get('ent') || '') : '';
    state.pick = ['shops', 'jobs', 'finals', 'story', 'stand', 'cards'].includes(state.tab) ? (p.get('pick') || oldGame) : '';
    state.ed = state.tab === 'edit' ? (p.get('ed') || '') : '';
    if (Beast) Beast.readHash(p);
  }
  function hashFor(s = state) {
    const p = new URLSearchParams();
    if (s.tab !== 'all') p.set('tab', s.tab);
    if (s.q) p.set('q', s.q);
    if (s.tab === 'all' && s.q && s.qin) p.set('in', s.qin);
    if (s.classCat) p.set('cat', s.classCat);
    if (s.classCx) p.set('cx', s.classCx);
    if (s.subClass) p.set('class', s.subClass);
    if (s.school) p.set('school', s.school);
    if (s.tier) p.set('tier', s.tier);
    if (s.source) p.set('source', s.source);
    if (s.tab === 'spell' && s.kind) p.set('kind', s.kind);
    if (s.tab === 'spell' && s.cmp) p.set('cmp', s.cmp);
    if (!s.showUpcoming) p.set('announced', '0');
    if (s.sel) p.set('item', s.sel);
    if (s.sel && s.view === 'lore' && /^race\//.test(s.sel)) p.set('view', 'lore');
    if (s.tab === 'notes' && s.ses) p.set('ses', s.ses);
    if (s.tab === 'chars' && s.char) p.set('char', s.char);
    if (s.tab === 'bank' && s.camp) p.set('camp', s.camp);
    if (s.tab === 'bank' && s.acct) p.set('acct', s.acct);
    if (s.tab === 'atlas' && s.ent) p.set('ent', s.ent);
    if (['shops', 'jobs', 'finals', 'story', 'stand', 'cards'].includes(s.tab) && s.pick) p.set('pick', s.pick);
    if (s.tab === 'edit' && s.ed) p.set('ed', s.ed);
    if (Beast) Beast.writeHash(p);
    const h = p.toString();
    return h ? '#' + h : location.pathname + location.search;
  }
  function commit(push) {
    const h = hashFor();
    if (h !== (location.hash || location.pathname + location.search)) history[push ? 'pushState' : 'replaceState'](null, '', h);
    render();
  }
  function go(patch, push = true) {
    Object.assign(state, patch);
    commit(push);
  }
  function openItem(id) {
    if (NEWUX() && UX && UX.openItem(id)) return;   // new layout: a link inside the rules drawer opens in the drawer
    go({ sel: id }, true);
    const pane = $('#detail');
    pane.scrollTop = 0;
    const i = DB.byId.get(id);
    const tokens = norm(state.q).split(' ').filter(Boolean);
    if (i && i.heads && tokens.length && !tokens.every(t => i._name.includes(t))) {
      const h = i.heads.find(x => tokens.every(t => norm(x).includes(t)));
      if (h) jumpTo(h, false);
    }
  }
  function jumpTo(head, smooth = true) {
    const t = document.getElementById('h-' + slug(head));
    if (!t) return;
    t.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
    t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash');
  }
  function showSpells(filters) {
    go({ tab: 'spell', q: '', school: '', tier: 0, source: '', kind: '', cmp: '', sel: null, ...filters }, true);
    window.scrollTo({ top: 0 });
  }

  /* ---------------- search ---------------- */

  function searchScore(item, qn, tokens) {
    let score = 0;
    for (const t of tokens) {
      const inName = item._name.includes(t);
      const inMeta = item._meta.includes(t);
      const inBody = item._body.includes(t);
      if (!inName && !inMeta && !inBody) return -1;
      if (item._name.startsWith(t)) score += 30;
      else if (new RegExp(`\\b${t.replace(/[+]/g, '\\+')}`).test(item._name)) score += 20;
      else if (inName) score += 10;
      if (inMeta) score += 4;
      if (inBody) score += 1;
    }
    if (item._name === qn) score += 200;
    else if (item._name.includes(qn)) score += 40;
    if (item.type === 'subclass' && item.upcoming) score -= 3;
    if (item.type === 'patch') score -= 6;   // rules first, change logs after
    if (item.heads && item.heads.some(h => norm(h).includes(qn))) score += 25;
    return score;
  }

  /* typos: "gorgonbood" or "hibernl" still find the page. A word that appears nowhere is swapped for the closest word
     in an entry's name (or, failing that, its details), within 1 letter for short words and 2 for longer ones. */
  let vocab = null, vocabFor = null;
  function vocabOf() {
    if (vocabFor === DB.items && vocab) return vocab;
    vocabFor = DB.items;
    const name = new Map(), meta = new Map();
    for (const it of DB.items) {
      for (const w of it._name.split(' ')) if (w.length > 2) name.set(w, (name.get(w) || 0) + 1);
      for (const w of String(it._meta || '').split(' ')) if (w.length > 3 && !/\d/.test(w)) meta.set(w, (meta.get(w) || 0) + 1);
    }
    return (vocab = { name, meta });
  }
  // edit distance with swapped neighbours counted as one (Damerau, optimal string alignment), giving up past max
  function editDist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let low = i;
      for (let j = 1; j <= b.length; j++) {
        let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
        cur.push(v); if (v < low) low = v;
      }
      if (low > max) return max + 1;
      prev2 = prev; prev = cur;
    }
    return prev[b.length];
  }
  function closestWord(t) {
    if (t.length < 4) return null;
    const lim = t.length <= 5 ? 1 : 2, V = vocabOf();
    for (const pool of [V.name, V.meta]) {
      let best = null, bd = lim + 1, bn = 0;
      for (const [w, n] of pool) {
        const d = editDist(t, w, lim);
        if (d < bd || (d === bd && n > bn)) { best = w; bd = d; bn = n; }
      }
      if (best && bd <= lim) return best;
    }
    return null;
  }
  // the names nearest to the whole search, for "Did you mean"
  function nearNames(qn, n = 3) {
    if (qn.length < 3) return [];
    const lim = Math.max(2, Math.round(qn.length / 3));
    return DB.items.filter(i => i.type !== 'patch').map(i => [editDist(qn, i._name, lim), i]).filter(([d]) => d <= lim)
      .sort((a, b) => a[0] - b[0] || a[1].order - b[1].order).slice(0, n).map(x => x[1]);
  }

  function filtered() {
    let items = DB.items;
    if (state.tab !== 'all') items = items.filter(i => i.type === state.tab);
    if (state.tab === 'class' && state.classCat) items = items.filter(i => i.category === state.classCat);
    if (state.tab === 'class' && state.classCx) items = items.filter(i => String(i.meta.complexity || '') === state.classCx);
    if (state.tab === 'subclass') {
      if (state.subClass) items = items.filter(i => i.className === state.subClass);
      if (!state.showUpcoming) items = items.filter(i => !i.upcoming);
    }
    if (state.tab === 'spell') {
      // a school's list runs tier by tier, its own spells first, then the ones it shares
      if (state.school) items = items.filter(i => inSchool(i, state.school)).map((i, n) => [i, n]).sort((a, b) => a[0].tier - b[0].tier || (a[0].school !== state.school) - (b[0].school !== state.school) || a[1] - b[1]).map(x => x[0]);
      if (state.tier) items = items.filter(i => i.tier === state.tier);
      if (state.source === '__general') items = items.filter(i => !i.sources.length);
      else if (state.source.startsWith('=')) items = items.filter(i => i.sources.includes(state.source.slice(1)));
      else if (state.source) items = items.filter(i => i.sources.some(s => s === state.source || s.startsWith(state.source + ' –')));
      if (state.kind && Spellbook) items = items.filter(i => Spellbook.kinds(i).has(state.kind));
    }
    const qn = norm(state.q);
    if (!qn) return { items, ranked: false };
    const tokens = qn.split(' ').filter(Boolean);
    const scored = [];
    for (const it of items) {
      const s = searchScore(it, qn, tokens);
      if (s >= 0) scored.push([s, it]);
    }
    let corrected = '';
    if (!scored.length) {
      const known = t => DB.items.some(i => i._name.includes(t) || i._meta.includes(t) || i._body.includes(t));
      const fixed = tokens.map(t => known(t) ? t : closestWord(t) || t);
      if (fixed.some((t, k) => t !== tokens[k])) {
        const q2 = fixed.join(' ');
        for (const it of items) { const s2 = searchScore(it, q2, fixed); if (s2 >= 0) scored.push([s2, it]); }
        if (scored.length) { corrected = q2; tokens.splice(0, tokens.length, ...fixed); }
      }
    }
    scored.sort((a, b) => b[0] - a[0] || a[1].order - b[1].order);
    return { items: scored.map(x => x[1]), ranked: true, tokens, corrected };
  }

  function highlight(text, tokens) {
    let html = esc(text);
    if (!tokens || !tokens.length) return html;
    const pats = tokens.filter(t => t.length > 1).map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!pats.length) return html;
    return html.replace(new RegExp(`(${pats.join('|')})`, 'gi'), '<mark>$1</mark>');
  }

  /* ---------------- rendering ---------------- */

  // Top-level groups; the active group shows its own sections in a second row.
  const GROUPS = [
    // five places, by what people do: home, your character, the book, the party's shared things, and the DM's tools
    { key: 'home', label: 'Home', tabs: ['all'] },
    { key: 'character', label: 'Character', tabs: ['chars'] },
    { key: 'handbook', label: 'Handbook', tabs: ['race', 'class', 'subclass', 'spell', 'finals', 'adv', 'god', 'craft'] },
    { key: 'party', label: 'Party', tabs: ['party', 'bank', 'shops', 'jobs', 'stand', 'down', 'hold', 'cards', 'story', 'journal', 'letters', 'rumours', 'rivals', 'cal', 'notes', 'atlas', 'zero', 'screen'] },
    { key: 'dm', label: 'DM', tabs: [...DM_TABS, 'edit', 'shelf', 'tables', 'clocks', 'players', 'dmscreen', 'villains', 'dungeon'], dm: true },
  ];
  const lastInGroup = {};
  let lastVol = 'beast';
  let lastTurn = '';
  const groupFor = t => GROUPS.find(g => g.tabs.includes(t)) || null;

  function renderTabs() {
    const c = counts();
    const nav = $('#tabs'), sub = $('#subtabs');
    const cur = groupFor(state.tab);
    if (cur) lastInGroup[cur.key] = state.tab;
    const shownGroups = GROUPS.filter(g => !g.dm || g === cur || (Beast && Beast.isAdmin()));
    nav.replaceChildren(...shownGroups.map(g => el('button', {
      class: 'tab', role: 'tab', 'aria-selected': String(cur === g), 'data-g': g.key,
      onclick: () => {
        if (g.key === 'home') { go({ tab: 'all', q: '', sel: null }, true); window.scrollTo(0, 0); return; }
        const t = lastInGroup[g.key] || g.tabs[0]; go({ tab: t, sel: state.tab === t ? state.sel : null }, true);
      },
    }, g.label)));
    // Final classes only show for the DM and the players the DM has let see them
    const subTabs = cur ? (cur.tabs.length > 1 ? cur.tabs.filter(t => t !== 'finals' || t === state.tab || (Finals && Finals.visible())).filter(t => t !== 'cards' || t === state.tab || !!(Notes && Notes.user && Notes.user())) : []) : ['patch', 'settings', 'book'].includes(state.tab) ? [state.tab] : [];
    sub.hidden = !subTabs.length;
    const subBtn = (t, label, on, to) => el('button', {
      class: 'subtab', 'aria-current': on ? 'page' : null,
      onclick: () => go(state.tab === (to || t) ? { tab: to || t } : { tab: to || t, sel: null, mon: '', tpl: '', rs: '' }, true),
    }, label || TYPE_LABEL[t], !label && c[t] != null && !DOC_TYPES.includes(t) ? el('span', { class: 'n' }, String(c[t])) : null);
    sub.classList.toggle('dm', !!(cur && cur.key === 'dm'));
    if (cur && cur.key === 'dm') {
      // the DM's pages in two groups: running the session, and preparing for it. The bestiary's volumes are one page.
      const VOL = ['beast', 'vol2', 'vol3', 'vol4', 'named'];
      if (VOL.includes(state.tab)) lastVol = state.tab;
      const grp = (label, ...btns) => [el('span', { class: 'subtab-grp', 'aria-hidden': 'true' }, label), ...btns];
      sub.replaceChildren(
        ...grp('Run', subBtn('session', null, state.tab === 'session'), subBtn('dmscreen', null, state.tab === 'dmscreen'), subBtn('fight', null, state.tab === 'fight'), subBtn('tables', null, state.tab === 'tables'), subBtn('players', null, state.tab === 'players'), subBtn('clocks', null, state.tab === 'clocks')),
        ...grp('Prep', subBtn('beast', 'Bestiary', VOL.includes(state.tab), lastVol), subBtn('forge', null, state.tab === 'forge'),
          subBtn('encounter', null, state.tab === 'encounter'), subBtn('dungeon', null, state.tab === 'dungeon'), subBtn('villains', null, state.tab === 'villains'), subBtn('lab', null, state.tab === 'lab'), subBtn('brules', null, state.tab === 'brules'), subBtn('mapmaker', null, state.tab === 'mapmaker'), subBtn('legend', null, state.tab === 'legend'), subBtn('shelf', null, state.tab === 'shelf')),
        // the players' things live with the players; these take the DM straight there
        // characters and grants are under the Character tab above, so only the site-wide settings sit here
        ...grp('Site', subBtn('fx', null, state.tab === 'fx'), subBtn('edit', null, state.tab === 'edit'),
          Finals ? el('button', { class: 'subtab', onclick: () => go({ tab: 'finals', pick: 'access', sel: null }, true) }, 'Final class access') : null));
    } else sub.replaceChildren(...subTabs.map(t => subBtn(t, null, state.tab === t)));
    const more = $('#sub-more');
    const edge = () => {
      const right = !sub.hidden && sub.scrollLeft + sub.clientWidth < sub.scrollWidth - 4;
      sub.classList.toggle('more-right', right); sub.classList.toggle('more-left', sub.scrollLeft > 4);
      // a visible arrow on the right edge when the row scrolls, so it's clear there are more pages
      if (more) { more.hidden = !right; if (right) more.style.height = sub.offsetHeight + 'px'; }
    };
    if (more && !more._on) { more._on = true; more.addEventListener('click', () => sub.scrollBy({ left: Math.max(120, sub.clientWidth * 0.6), behavior: 'smooth' })); }
    if (!sub._edge) { sub._edge = true; sub.addEventListener('scroll', edge, { passive: true }); window.addEventListener('resize', edge); }
    const gear = $('#gear');
    if (gear) gear.setAttribute('aria-current', state.tab === 'settings' ? 'page' : 'false');
    // sizes are read after the browser lays the page out once, not in the middle of drawing it (much faster on phones)
    cancelAnimationFrame(renderTabs._raf);
    renderTabs._raf = requestAnimationFrame(() => {
      edge();
      const on = sub.querySelector('[aria-current="page"]');
      if (on && (on.offsetLeft < sub.scrollLeft || on.offsetLeft + on.offsetWidth > sub.scrollLeft + sub.clientWidth)) sub.scrollLeft = Math.max(0, on.offsetLeft - 40);
      const head = $('.top');
      if (head) { const h = head.offsetHeight + 'px'; if (document.documentElement.style.getPropertyValue('--head-h') !== h) document.documentElement.style.setProperty('--head-h', h); }
    });
  }

  function renderFoot() {
    const f = $('#foot');
    if (!f) return;
    const latest = (DB.docs.patch || []).find(x => x.name !== x.chapter);
    f.replaceChildren(el('div', { class: 'foot-inner' },
      el('span', { class: 'foot-brand' }, 'Player’s Handbook'),
      el('button', { class: 'foot-link', onclick: () => { go({ tab: 'patch', sel: latest ? latest.id : null, q: '' }, true); window.scrollTo(0, 0); } }, 'Patch notes', latest ? el('span', { class: 'n' }, ` · latest ${latest.name}`) : null),
      el('button', { class: 'foot-link', onclick: () => { go({ tab: 'book', sel: null, q: '' }, true); window.scrollTo(0, 0); } }, 'Print the handbook'),
      el('button', { class: 'foot-link', onclick: openSettings }, 'Settings')));
  }

  function select(options, value, onchange, label) {
    const s = el('select', { class: 'select', 'aria-label': label, onchange: e => onchange(e.target.value) });
    for (const o of options) {
      if (o.group) {
        const og = el('optgroup', { label: o.group });
        for (const x of o.items) og.append(el('option', { value: x.value, selected: x.value === value }, x.label));
        s.append(og);
      } else s.append(el('option', { value: o.value, selected: o.value === value }, o.label));
    }
    return s;
  }

  function renderFilters() {
    const f = $('#filters');
    const kids = [];
    if (state.tab === 'fx' || state.tab === 'mapmaker' || state.tab === 'legend' || state.tab === 'edit' || state.tab === 'shelf' || state.tab === 'tables') { f.replaceChildren(); return; }
    if (DM_TABS.includes(state.tab)) { if (Beast) Beast.renderFilters(f); else f.replaceChildren(); return; }
    if (['notes', 'chars', 'bank', 'craft', 'atlas', 'settings', 'book', 'finals', 'party', 'down', 'stand', 'hold', 'cards', 'embers', 'fates', 'masks', 'journal', 'zero', 'letters', 'rivals', 'clocks', 'players', 'rumours', 'villains', 'dmscreen', 'dungeon'].includes(state.tab)) { f.replaceChildren(); return; }
    if (state.tab === 'class') {
      for (const cat of ['', 'Melee', 'Ranged', 'Magic', 'Other']) {
        kids.push(el('button', { class: 'chip' + (state.classCat === cat ? ' on' : ''), onclick: () => go({ classCat: cat }, false) }, cat || 'All'));
      }
      if (DB.items.some(i => i.type === 'class' && i.meta.complexity)) kids.push(select([{ value: '', label: 'Any complexity' }, ...['1', '2', '3'].map(v => ({ value: v, label: `${v} · ${CX_NAME[v]}` }))], state.classCx, v => go({ classCx: v }, false), 'Complexity'));
    }
    if (state.tab === 'subclass') {
      const classes = DB.classOrder.filter(c => DB.subGroups.some(g => g.className === c));
      kids.push(select([{ value: '', label: 'All classes' }, ...classes.map(c => ({ value: c, label: c }))], state.subClass, v => go({ subClass: v }, false), 'Class'));
      kids.push(el('label', { class: 'toggle' },
        el('input', { type: 'checkbox', checked: state.showUpcoming, onchange: e => go({ showUpcoming: e.target.checked }, false) }),
        'Show announced (no details yet)'));
    }
    if (state.tab === 'spell') {
      kids.push(select([{ value: '', label: 'All schools' }, ...DB.schools.map(s => ({ value: s, label: s }))], state.school, v => go({ school: v }, false), 'School'));
      if (!state.cmp) kids.push(select(sourceOptions(), state.source, v => go({ source: v }, false), 'Available to'));
      if (Spellbook) {
        // what a spell does, read from its own text: damage, healing, control, utility, reactions, bonus actions
        const kinds = Spellbook.KINDS.filter(([k]) => k !== 'fresh');
        kids.push(select([{ value: '', label: 'Any type' }, ...kinds.map(([k, label]) => ({ value: k, label }))], state.kind === 'fresh' ? '' : state.kind, v => go({ kind: v }, false), 'Type of spell'));
      }
      if (Spellbook && Spellbook.activeLabel())
        kids.push(el('button', { class: 'chip fresh' + (state.kind === 'fresh' ? ' on' : ''), 'aria-pressed': String(state.kind === 'fresh'), onclick: () => go({ kind: state.kind === 'fresh' ? '' : 'fresh' }, false) }, 'New & changed'));
      // the tiers as one compact switch: Tier  All 1 2 3 4 5 6
      kids.push(el('div', { class: 'tseg-row', role: 'group', 'aria-label': 'Tier' }, el('span', { class: 'tseg-lbl', 'aria-hidden': 'true' }, 'Tier'),
        el('div', { class: 'tseg' }, ...[0, 1, 2, 3, 4, 5, 6].map(t =>
          el('button', { class: 'tseg-b' + (state.tier === t ? ' on' : ''), 'aria-pressed': String(state.tier === t), 'aria-label': t ? `Tier ${t}` : 'All tiers', onclick: () => go({ tier: t }, false) }, t ? String(t) : 'All')))));
    }
    f.replaceChildren(...kids);
  }

  // a class-wide spell tag ("Mage (Mind)"): the starter spells every member of that group gets with the
  // class-wide benefits, before choosing a subclass
  const starterGroup = tag => { const r = DB.sourceIndex.get(tag); return r && !r.subId && r.group ? r.group : null; };
  const sourceText = tag => starterGroup(tag) ? `${tag} starter` : tag;

  function sourceOptions() {
    const all = new Set();
    for (const i of DB.items) if (i.type === 'spell') i.sources.forEach(s => all.add(s));
    const heads = [...new Set([...all].map(s => s.split(' – ')[0]))];
    const opts = [{ value: '', label: 'Anyone / any source' }, { value: '__general', label: 'School spells only (every caster of the school)' }];
    for (const h of heads) {
      const subs = [...all].filter(s => s.startsWith(h + ' – ')).map(s => ({ value: s, label: s.split(' – ')[1] }));
      opts.push({ group: h, items: [{ value: h, label: `All ${h} spells` }, ...(all.has(h) && starterGroup(h) ? [{ value: '=' + h, label: 'Starter spells (no subclass needed)' }] : []), ...subs] });
    }
    return opts;
  }

  // ---------- every school of magic has its own colour and sigil ----------
  // l = the colour on parchment (light), d = on the dark theme; p = the sigil's strokes, f = any filled part
  const SCHOOL_LOOK = {
    'Air Magic': { l: '#2a6578', d: '#8ccbe0', p: 'M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h8' },
    'Angelic Magic': { l: '#7d5e0f', d: '#e6c766', p: 'M8 4.5a4 1.5 0 1 0 8 0a4 1.5 0 1 0-8 0M12 9v12M12 12c-3-3-7-3-9-1 2 3 5 4 9 3M12 12c3-3 7-3 9-1-2 3-5 4-9 3' },
    'Augury Magic': { l: '#3a4f96', d: '#a7b6f0', p: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M12 2v1.5M12 20.5V22' },
    'Blood Magic (Rites)': { l: '#8f1d1d', d: '#e88070', p: 'M12 3c3 5 6 8 6 12a6 6 0 0 1-12 0c0-4 3-7 6-12zM9.5 15a2.5 2.5 0 0 0 2.5 2.5' },
    'Creation and Destruction Magic': { l: '#9b3d12', d: '#ffab6b', p: 'M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3M12 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7' },
    'Dawn Magic': { l: '#8c540a', d: '#f3c06a', p: 'M3 18h18M6 18a6 6 0 0 1 12 0M12 6v3M5.5 9.5l2 2M18.5 9.5l-2 2M2 14h2M20 14h2M8 21h8' },
    'Dusk Magic': { l: '#46377a', d: '#b3a2ea', p: 'M15 4a8 8 0 1 0 5 13A7 7 0 0 1 15 4zM19 3l.6 1.6L21 5l-1.4.5L19 7l-.6-1.5L17 5l1.4-.4z' },
    'Earth Magic': { l: '#6b5226', d: '#d4b27a', p: 'M2 20l7-12 4 6 3-4 6 10zM9 8l2.2 3.4M4 20l3-3' },
    'Enhancement Magic': { l: '#2f6a66', d: '#85cbc4', p: 'M6 13l6-6 6 6M6 19l6-6 6 6M12 2.5v2' },
    'Fire Magic': { l: '#b0301a', d: '#ff8a66', p: 'M12 3c1 4 5 6 5 11a5 5 0 0 1-10 0c0-3 2-4 2-7 1 1 2 2 2 4 1-2 1-5 1-8z' },
    // a sun (left half, rayed) and a crescent moon (right half) on one disc, with a star by the moon
    'Light and Dark Magic': { l: '#4b4760', d: '#d8d2ea', p: 'M12 5.5a6.5 6.5 0 0 0 0 13M4.0 12.0L2.0 12.0M5.4 16.5L3.8 17.7M5.4 7.4L3.8 6.2M9.0 19.4L8.2 21.2M9.0 4.5L8.2 2.7M8.7 6.3L9.2 6.1L9.7 5.8L10.3 5.7L10.8 5.6L11.4 5.5L12.0 5.5L12.5 5.5L13.1 5.6L13.6 5.7L14.2 5.8L14.7 6.1L15.2 6.3L15.7 6.6L16.1 7.0L16.6 7.4L16.9 7.8L17.3 8.2L17.6 8.7L17.8 9.2L18.1 9.7L18.2 10.3L18.4 10.8L18.4 11.4L18.5 12.0L18.4 12.5L18.4 13.1L18.2 13.6L18.1 14.2L17.8 14.7L17.6 15.2L17.3 15.7L16.9 16.1L16.6 16.6L16.1 16.9L15.7 17.3L15.2 17.6L14.7 17.8L14.2 18.1L13.6 18.2L13.1 18.4L12.5 18.4L12.0 18.5L11.4 18.4L10.8 18.4L10.3 18.2L9.7 18.1L9.2 17.8L8.7 17.6L8.7 17.5L9.2 17.6L9.6 17.5L10.1 17.5L10.6 17.4L11.1 17.2L11.5 17.0L12.0 16.8L12.4 16.5L12.8 16.2L13.1 15.9L13.4 15.6L13.7 15.2L14.0 14.8L14.2 14.3L14.4 13.9L14.6 13.4L14.7 12.9L14.7 12.4L14.8 12.0L14.7 11.5L14.7 11.0L14.6 10.5L14.4 10.0L14.2 9.6L14.0 9.2L13.7 8.7L13.4 8.4L13.1 8.0L12.8 7.7L12.4 7.4L12.0 7.1L11.5 6.9L11.1 6.7L10.6 6.5L10.1 6.4L9.6 6.4L9.2 6.4L8.7 6.4z', f: 'M8.7 6.3L9.2 6.1L9.7 5.8L10.3 5.7L10.8 5.6L11.4 5.5L12.0 5.5L12.5 5.5L13.1 5.6L13.6 5.7L14.2 5.8L14.7 6.1L15.2 6.3L15.7 6.6L16.1 7.0L16.6 7.4L16.9 7.8L17.3 8.2L17.6 8.7L17.8 9.2L18.1 9.7L18.2 10.3L18.4 10.8L18.4 11.4L18.5 12.0L18.4 12.5L18.4 13.1L18.2 13.6L18.1 14.2L17.8 14.7L17.6 15.2L17.3 15.7L16.9 16.1L16.6 16.6L16.1 16.9L15.7 17.3L15.2 17.6L14.7 17.8L14.2 18.1L13.6 18.2L13.1 18.4L12.5 18.4L12.0 18.5L11.4 18.4L10.8 18.4L10.3 18.2L9.7 18.1L9.2 17.8L8.7 17.6L8.7 17.5L9.2 17.6L9.6 17.5L10.1 17.5L10.6 17.4L11.1 17.2L11.5 17.0L12.0 16.8L12.4 16.5L12.8 16.2L13.1 15.9L13.4 15.6L13.7 15.2L14.0 14.8L14.2 14.3L14.4 13.9L14.6 13.4L14.7 12.9L14.7 12.4L14.8 12.0L14.7 11.5L14.7 11.0L14.6 10.5L14.4 10.0L14.2 9.6L14.0 9.2L13.7 8.7L13.4 8.4L13.1 8.0L12.8 7.7L12.4 7.4L12.0 7.1L11.5 6.9L11.1 6.7L10.6 6.5L10.1 6.4L9.6 6.4L9.2 6.4L8.7 6.4zM19.6 2.9l0.5 1.0 1.0 0.5-1.0 0.5-0.5 1.0-0.5-1.0-1.0-0.5 1.0-0.5z' },
    'Mind Magic': { l: '#74358f', d: '#d29be8', p: 'M12 12a1 1 0 0 1 2 0a2 2 0 0 1-4 0a3 3 0 0 1 6 0a4 4 0 0 1-8 0a5 5 0 0 1 10 0a6 6 0 0 1-12 0' },
    'Natural Magic': { l: '#5c6a1f', d: '#c6d47a', p: 'M12 21v-8M12 13c0-4 3-7 8-7 0 5-3 7-8 7zM12 15.5c0-3-2-5-6-5 0 4 2 5 6 5zM8 21h8' },
    'Nature Magic': { l: '#2f6b34', d: '#8fd08f', p: 'M12 3l6 8h-3l4 6H5l4-6H6zM12 17v4' },
    'Shaman Magic': { l: '#7a4422', d: '#e0a77a', p: 'M20 4C12 4 6 10 6 18l-2 2M6 18c6 0 12-6 14-14M9 13h5M11.5 9.5h5' },
    'Summoning Magic': { l: '#1d6b5a', d: '#7fd4bd', p: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 4.5l4.4 13.4L5 9.6h14L7.6 17.9z' },
    'Warlock Magic': { l: '#6d2350', d: '#e090c4', p: 'M5 3.5c0 4 3 6 7 6s7-2 7-6M3 15s4-5 9-5 9 5 9 5-4 5-9 5-9-5-9-5zM12 13a2 2 0 1 0 0 4a2 2 0 1 0 0-4' },
    'Water Magic': { l: '#1e5a8c', d: '#86bfee', p: 'M2 8c3 0 3-3 6-3s3 3 6 3 3-3 6-3M2 14c3 0 3-3 6-3s3 3 6 3 3-3 6-3M2 20c3 0 3-3 6-3s3 3 6 3 3-3 6-3' },
  };
  const NO_LOOK = { l: '#7a5a1f', d: '#c9a24e', p: 'M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 16.8l-6.2 4.5 2.4-7.4L2 9.4h7.6z' };
  const lookOf = school => SCHOOL_LOOK[school] || NO_LOOK;
  // style for anything drawn in a school's colours (CSS picks the light or dark one: .sch)
  const schoolStyle = school => { const L = lookOf(school); return `--sc-l:${L.l};--sc-d:${L.d}`; };
  const sigil = (school, cls) => { const L = lookOf(school); return el('span', { class: 'sigil' + (cls ? ' ' + cls : ''), 'aria-hidden': 'true',
    html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${L.f ? `<path d="${L.f}" fill="currentColor" stroke="none" opacity=".85"/>` : ''}<path d="${L.p}"/></svg>` }); };
  // ---------- class pins (pins.js): each class's enamel pin, its picture set by the leading subclass ----------
  // a pin is { c: class name, p: path (the part in brackets of "Mage (Fire)"), sp: { subclass name: SP spent } }
  const PINS = window.HandbookPins ? window.HandbookPins({ lookOf }) : null;
  const pinPath = g => { const m = g && /\(([^)]+)\)\s*$/.exec(g.title); return m ? m[1] : undefined; };
  // sizes: xs and sm are the small pin (picture and colour only); md and lg have the rim and the leading mark
  function classPin(p, size = 'md', title) {
    if (!PINS || !p || !PINS.has(p.c)) return null;
    return el('span', { class: 'cpin ' + size, 'aria-hidden': 'true', title: title || null, html: PINS.svg(p.c, { path: p.p, sp: p.sp, small: size === 'xs' || size === 'sm' }) });
  }
  // a subclass's own pin: its class's, with that subclass leading
  const subPin = (i, size) => classPin({ c: i.className, p: pinPath(i.group), sp: { [i.name]: 1 } }, size);
  // the school a subclass's spells come from, so its page takes that school's colours
  // a character's seal colour: their first class's school of magic, else its kind (site effects: character seals)
  const KIND_SEAL = { Melee: '#8e2a1c', Ranged: '#4f6b2e', Other: '#7a5a1f', Magic: '#3a4f96' };
  function sealStyle(c) {
    const k = c && Array.isArray(c.classes) && c.classes[0]; if (!k) return null;
    const g = k.groupKey && DB.subGroups.find(x => x.key === k.groupKey);
    const sp = g && g.spellsTag && spellsFor(g.spellsTag)[0];
    if (sp && SCHOOL_LOOK[sp.school]) return `--seal-c:${SCHOOL_LOOK[sp.school].l}`;
    const cls = DB.byId.get(k.classId);
    return cls && KIND_SEAL[cls.category] ? `--seal-c:${KIND_SEAL[cls.category]}` : null;
  }
  // a god's heraldry (site effects): their sacred colours and a charge from what they hold
  const COLOUR_WORDS = { amber: '#c08a2a', silver: '#aab0ba', gold: '#c9a24e', golden: '#c9a24e', black: '#2a2420', white: '#efe8dc', red: '#9a2a1f', crimson: '#8f1d1d', scarlet: '#b0301a', blue: '#2c4f8a', azure: '#3a7ab8', green: '#2f6b34', grey: '#7a7670', gray: '#7a7670', purple: '#5b3a7c', violet: '#6e3a8a', brown: '#6b4a2e', bronze: '#8c6a33', copper: '#a3582a', orange: '#c0641e', yellow: '#c9a43a', indigo: '#3a2f6a', teal: '#1f6f6a', rose: '#b05a72', pink: '#c27a90', ivory: '#e8dcc0', bone: '#ddd2b8', ash: '#8a8580', iron: '#5a5a60', steel: '#7c8590', jade: '#2f7a5f', emerald: '#2f7a4a', sapphire: '#2a4f9a', ruby: '#9a1f3a', obsidian: '#1e1a1a', pearl: '#e6e0d4', sea: '#2a6f7a', blood: '#7a1010', rust: '#8a4a22',
    'sea-green': '#2e7a6a', 'sky-blue': '#6fa8dc', 'ink-black': '#141012', 'lamp-gold': '#d9a933', 'wheat-gold': '#d8b04a', 'granite-grey': '#7d7a76', 'cold blue': '#5d8fc0', 'warm brown': '#7a4e2c', 'deep blue': '#1f3a6e' };
  const CHARGES = {
    sword: 'M12 2.5l1.6 2.4V15h-3.2V4.9zM7.5 15h9M12 15v4.5M10.5 21h3',
    crown: 'M4 17h16l1-9-5 4-4-7-4 7-5-4zM4 20h16',
    eye: 'M2.5 12s4-6.5 9.5-6.5S21.5 12 21.5 12 17.5 18.5 12 18.5 2.5 12 2.5 12zM12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5',
    skull: 'M12 3.5a7 7 0 0 0-7 7c0 2.6 1.3 4 3 5v3h8v-3c1.7-1 3-2.4 3-5a7 7 0 0 0-7-7zM9 11.5h.01M15 11.5h.01M10.5 18.5v-2M13.5 18.5v-2',
    wave: 'M2 10c2.5 0 2.5-3 5-3s2.5 3 5 3 2.5-3 5-3 2.5 3 5 3M2 16c2.5 0 2.5-3 5-3s2.5 3 5 3 2.5-3 5-3 2.5 3 5 3',
    sun: 'M12 7.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M19.1 4.9l-1.8 1.8M6.7 17.3l-1.8 1.8',
    moon: 'M15.5 3.5a8.5 8.5 0 1 0 5 15A7.5 7.5 0 0 1 15.5 3.5z',
    star: 'M12 2.5l2.6 6.3 6.9.6-5.2 4.5 1.6 6.7L12 17l-5.9 3.6 1.6-6.7-5.2-4.5 6.9-.6z',
    tree: 'M12 21v-5M12 3c-4 0-7 3-7 6.5S8 16 12 16s7-3 7-6.5S16 3 12 3z',
    flame: 'M12 2.5c1 4 5 6 5 11a5 5 0 0 1-10 0c0-3 2-4 2-7 1 1 2 2 2 4 1-2 1-5 1-8z',
    scale: 'M12 3v17M7 21h10M4 7h16M6.5 7l-3 6.5a3 3 0 0 0 6 0zM17.5 7l-3 6.5a3 3 0 0 0 6 0z',
    book: 'M4 5.5A2 2 0 0 1 6 3.5h6v17H6a2 2 0 0 0-2 2zM20 5.5a2 2 0 0 0-2-2h-6v17h6a2 2 0 0 1 2 2z',
    hourglass: 'M6 3h12M6 21h12M7 3c0 5 10 6 10 9s-10 4-10 9M17 3c0 5-10 6-10 9s10 4 10 9',
    bolt: 'M13.5 2.5L5 13.5h6l-1.5 8L19 10.5h-6z',
    key: 'M8 8.5a4 4 0 1 0 0 .01M11.5 10.5L21 20M17.5 16.5l2-2M15 14l2-2',
    rose: 'M12 21v-8M12 13c-3.5 0-5-2.5-5-5 2 0 3 .5 5 2 2-1.5 3-2 5-2 0 2.5-1.5 5-5 5zM12 10c-1.5-1.5-1.5-4 0-6.5 1.5 2.5 1.5 5 0 6.5M9 17c-2 0-3.5-1-4-2.5 2 0 3 .5 4 1.5',
    hammer: 'M4 8.5l5-5 3 3-5 5zM9.5 9l10.5 10.5-1.5 1.5L8 10.5',
    mask: 'M4 5c5-1.5 11-1.5 16 0v6c0 5-3.5 9-8 9s-8-4-8-9zM8 10.5h3M13 10.5h3M9 15c2 1.5 4 1.5 6 0',
  };
  const CHARGE_WORDS = [['skull', /death|dead|underworld|grave|ledger|decay|plague|bone/], ['hourglass', /\btime\b|hours?\b|age|ages/], ['sword', /war\b|battle|might|blade|warrior|conquest|valou?r/],
    ['scale', /harmony|balance|justice|judg|vengeance|revenge/], ['crown', /order|law|rule|king|queen|throne/], ['eye', /wisdom|knowledge|secret|mind|truth|sight/],
    ['wave', /\bsea\b|ocean|tide|river|water|flood/], ['bolt', /sky|storm|thunder|lightning|wind|weather/], ['sun', /\bsun\b|dawn|day\b|light\b/], ['moon', /moon|night|dream|sleep|dusk/],
    ['tree', /nature|forest|harvest|growth|earth|grain|beast|hunt/], ['flame', /fire|flame|forge|smith|ember/], ['rose', /love|beauty|desire|art|song|music/],
    ['key', /door|path|travel|road|thres|lock|journey/], ['book', /writing|word|name|story|lore|scholar/], ['mask', /trick|lies|luck|chance|chaos|madness|jest/], ['hammer', /craft|build|stone|mountain/]];
  const EMB = window.HandbookEmblems || null;
  function heraldryOf(i) {
    if (!i || i.type !== 'god' || i.name === i.chapter) return null;
    const emb = EMB && EMB.forName(i.name), sacred = /\*\*Sacred things\.\*\*/.test(i.body || '');
    if (!emb && !sacred) return null;
    const line = ((i.body.match(/\*\*Sacred things\.\*\*([^\n]*)/) || [])[1] || '');
    const cw = ((line.match(/Colou?rs?:\s*([^.]*)/i) || [])[1] || '').toLowerCase();
    // "sea-green and grey": each phrase is one colour, by its full name if known, else its last colour word
    const cols = cw.split(/,|\band\b/).map(ph => ph.trim()).filter(Boolean).map(ph => COLOUR_WORDS[ph] || [...ph.matchAll(/[a-z]+/g)].map(m => COLOUR_WORDS[m[0]]).filter(Boolean).pop()).filter(Boolean);
    let h = 0; for (const ch of i.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const pal = Object.values(COLOUR_WORDS);
    const set = emb && emb.colours;
    const a = cols[0] || (set && set[0]) || pal[h % pal.length], b = cols[1] || (set && set[1]) || pal[(h >> 5) % pal.length];
    const about = (i.name + ' ' + (i.body.match(/\*\*Titles\.\*\*([^\n]*)/) || [])[1]).toLowerCase();
    const charge = (CHARGE_WORDS.find(([, re]) => re.test(about)) || ['star'])[0];
    return { a, b, charge, emb };
  }
  function banner(i, cls) {
    const hz = heraldryOf(i); if (!hz) return null;
    const id = 'gb-' + slug(i.name);
    if (hz.emb) {
      // the Thrones and above: a standard on a crossbar, with their own emblem in a roundel
      const shape = 'M8 7H56V68L32 82L8 68z', dash = hz.emb.dashed ? ' stroke-dasharray="3 2.2"' : '';
      return el('span', { class: 'god-banner high' + (cls ? ' ' + cls : ''), 'aria-hidden': 'true',
        html: `<svg viewBox="0 0 64 88"><defs><clipPath id="${id}"><path d="${shape}"/></clipPath></defs>` +
          `<path d="M3 5.5H61" stroke="#a88437" stroke-width="2.4" stroke-linecap="round"/><circle cx="3" cy="5.5" r="2.4" fill="#c9a24e"/><circle cx="61" cy="5.5" r="2.4" fill="#c9a24e"/>` +
          `<g clip-path="url(#${id})"><rect width="32" height="88" fill="${hz.a}"/><rect x="32" width="32" height="88" fill="${hz.b}"/>` +
          `<path d="M8 7H56V68L32 82L8 68z" fill="none" stroke="rgba(255,240,200,.35)" stroke-width="5"/></g>` +
          `<path d="${shape}" fill="none" stroke="#c9a24e" stroke-width="1.6"${dash}/>` +
          `<path d="M32 82V85.5" stroke="#c9a24e" stroke-width="1.2"/><path d="M30.2 85.2h3.6l-.6 2.6h-2.4z" fill="#c9a24e"/>` +
          `<circle cx="32" cy="40" r="24.5" fill="#1a120b" stroke="#c9a24e" stroke-width="1.8"${dash}/><circle cx="32" cy="40" r="22.4" fill="none" stroke="#c9a24e" stroke-width=".5" opacity=".6"/>` +
          `<g transform="translate(11.2 19.2) scale(.65)">${hz.emb.svg}</g></svg>` });
    }
    return el('span', { class: 'god-banner' + (cls ? ' ' + cls : ''), 'aria-hidden': 'true',
      html: `<svg viewBox="0 0 40 52"><defs><clipPath id="${id}"><path d="M2 2h36v34L20 50 2 36z"/></clipPath></defs><g clip-path="url(#${id})"><rect width="20" height="52" fill="${hz.a}"/><rect x="20" width="20" height="52" fill="${hz.b}"/></g><path d="M2 2h36v34L20 50 2 36z" fill="none" stroke="#a88437" stroke-width="1.5"/><g transform="translate(9 10) scale(.92)" fill="none" stroke="#fbf3df" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="filter:drop-shadow(0 0 1.5px rgba(0,0,0,.55))"><path d="${CHARGES[hz.charge]}"/></g></svg>` });
  }

  const schoolOfSub = i => { const sp = (i.spellsTag && spellsFor(i.spellsTag)[0]) || (i.group && i.group.spellsTag && spellsFor(i.group.spellsTag)[0]); return sp ? sp.school : null; };

  function cardSub(i) {
    switch (i.type) {
      case 'race': return i.prime ? `Prime variant of ${i.base}` : [i.meta.hp && `HP ${i.meta.hp}`, i.meta.imp && `I.M.P. ${i.meta.imp}`].filter(Boolean).join(' · ');
      case 'class': return [i.category, i.meta.role, CX_NAME[i.meta.complexity], i.meta.hp && `HP ${i.meta.hp}`, i.meta['hit die'] && `${i.meta['hit die']} hit die`].filter(Boolean).join(' · ');
      case 'subclass': return i.group.title;
      case 'spell': return `Tier ${i.tier} · ${i.school}${i.sources.length ? ' · ' + i.sources.map(sourceText).join(', ') : ''}`;
      case 'adv': case 'god': case 'patch': return i.name === i.chapter ? '' : i.chapter;
    }
    return '';
  }

  function card(i, tokens, showType) {
    if (DOC_TYPES.includes(i.type) && !tokens && !showType) {
      return el('button', { class: 'card toc' + (state.sel === i.id ? ' sel' : ''), 'data-id': i.id, onclick: () => openItem(i.id) },
        el('span', { class: 'badge ' + i.type, hidden: true }),
        i.type === 'god' ? banner(i, 'sm') : null,
        el('span', { class: 'card-name' }, i.name === i.chapter ? 'Overview' : i.name),
        i.heads.length && i.type !== 'patch' ? el('span', { class: 'card-sub' }, `${i.heads.length} ${i.heads.length === 1 ? 'entry' : 'entries'}`) : null);
    }
    const sp = i.type === 'spell';
    return el('button', {
      class: 'card' + (state.sel === i.id ? ' sel' : '') + (i.upcoming ? ' dim' : '') + (sp ? ' sch sp-card' : '') + (sp && i.tier === 6 ? ' t6' : ''),
      style: sp ? schoolStyle(i.school) : null,
      'data-id': i.id, onclick: () => openItem(i.id),
    },
      el('div', { class: 'card-top' },
        sp ? sigil(i.school, 'sm') : null,
        i.type === 'class' ? classPin({ c: i.name }, 'xs') : i.type === 'subclass' ? subPin(i, 'xs') : null,
        showType ? el('span', { class: `badge ${i.type}` }, TYPE_ONE[i.type]) : null,
        el('span', { class: 'card-name', html: highlight(i.name, tokens) }),
        i.type === 'spell' && i.dice ? el('span', { class: 'dice' }, i.dice) : null,
        sp && i.conc ? el('span', { class: 'badge conc', title: 'Needs concentration' }, 'Concentration') : null,
        sp && Spellbook ? Spellbook.seal(i) : null,
        sp && i.alsoSchools && i.alsoSchools.length ? el('span', { class: 'sh-with' }, 'Shared with ' + sharedWith(i, state.tab === 'spell' && state.school).map(x => x.replace(/ Magic$/, '')).join(', ')) : null,
        i.upcoming ? el('span', { class: 'badge soon' }, 'Coming soon') : null,
        i.sixth ? lockBadge('sixth', 'Sixth') : null,
        i.prime ? lockBadge('prime', 'Prime') : null,
        el('span', { class: 'card-sub' }, cardSub(i))),
      i.snippet ? el('div', { class: 'card-snip' }, i.snippet) : null,
      sp && i.tier === 6 ? gildOrn() : null,
      tokens && i.heads && i.heads.length ? (() => {
        const hits = i.heads.filter(h => tokens.every(t => norm(h).includes(t)));
        return hits.length ? el('div', { class: 'card-hits', html: 'Includes ' + hits.slice(0, 4).map(h => highlight(h, tokens)).join(' · ') }) : null;
      })() : null);
  }

  // the corner flourish on a tier 6 spell (site effects: gilded tier 6)
  const gildOrn = () => el('span', { class: 'gild-orn', 'aria-hidden': 'true', html: '<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"><path d="M38 2H14Q2 2 2 14v24"/><path d="M33 7H17Q7 7 7 17v16" opacity=".55"/><path d="M26 12q-7-3-11 2t3 9q6 1 6-5" opacity=".9"/><circle cx="38" cy="2" r="1.6" fill="currentColor"/><circle cx="2" cy="38" r="1.6" fill="currentColor"/><path d="M12 12l-5-5" opacity=".6"/></svg>' });

  function sectionKey(i) {
    switch (i.type) {
      case 'race': return i.group;
      case 'class': return i.category;
      case 'subclass': return i.group.title;
      case 'spell': return `${state.school || i.school} · Tier ${i.tier}`;
      case 'adv': case 'god': case 'patch': return i.chapter;
    }
    return '';
  }

  /* Signed in, the front page starts with your table: your characters with their live HP, anything waiting for you,
     the newest note from your campaigns, and atlas entries revealed lately. */
  let homeNote = null, homeNoteAt = 0, homeAtlasAsked = false;
  function yourTable() {
    if (!Notes || !Notes.user || !Notes.user()) return null;
    const mine = Creator && Creator.mine ? Creator.mine() : null;
    if (Date.now() - homeNoteAt > 60000) {
      homeNoteAt = Date.now();
      const sb = Notes.client();
      Promise.all([sb.from('notes').select('id, body, created_at, session_id').order('created_at', { ascending: false }).limit(1), sb.from('sessions').select('id, number, title, campaign_id')])
        .then(([n, ss]) => { const x = n && n.data && n.data[0]; homeNote = x ? { ...x, ses: ((ss && ss.data) || []).find(s => s.id === x.session_id) || null } : false; if (state.tab === 'all' && !state.q) render(); }).catch(() => {});
    }
    // live HP from play mode; before the character has been played, their full HP from the sheet
    const live = r => { const L = (Play && Play.get(r.id)) || {}; const max = L.max || (Creator && Creator.maxHp ? Creator.maxHp(r.data) : 0) || 0; return { ...L, max, hp: L.hp == null ? max : L.hp }; };
    if (mine && mine.length && Play) Play.load(mine.map(r => r.id));
    const flags = (r, L) => {
      const lvl = (r.data && r.data.level) | 0, owed = (L.levelTo | 0) > lvl, inbox = Array.isArray(L.inbox) && L.inbox.length;
      return owed || inbox ? el('span', { class: 'yt-flag' }, [owed ? `Level ${L.levelTo} to take` : null, inbox ? 'Something from the party stash' : null].filter(Boolean).join(' · ')) : null;
    };
    // your first character, large, with what you need at the table
    let hero = null;
    if (mine && mine.length) {
      const r = mine[0], L = live(r);
      const F = Creator.fightStats ? Creator.fightStats(r.data) : null;
      const stat = (k, v, sub) => el('div', { class: 'hm-stat' }, el('span', { class: 'k' }, k), el('span', { class: 'v' }, v), sub || null);
      hero = el('section', { class: 'hm-char framed', 'aria-label': 'Your character' },
        el('div', { class: 'hm-who' },
          (() => {
            const pin = Creator.pinsOf ? classPin(Creator.pinsOf(r.data)[0], 'md') : null;
            const seal = pin || el('span', { class: 'hm-seal', 'aria-hidden': 'true', style: sealStyle(r.data) }, (r.name || '?').trim().charAt(0).toUpperCase());
            return Portraits ? Portraits.badged(r.id, r.name, 'md', Creator.pinsOf ? classPin(Creator.pinsOf(r.data)[0], 'xs') : null, seal) : seal;
          })(),
          el('div', { class: 'hm-name' }, el('h2', {}, r.name || 'Unnamed'), el('p', {}, r.summary || '')),
          el('div', { class: 'hm-acts' },
            Creator.openPlay ? el('button', { class: 'btn primary', onclick: () => Creator.openPlay(r.id) }, 'Play mode') : null,
            el('button', { class: 'btn', onclick: () => go({ tab: 'chars', char: r.id }, true) }, 'Open sheet'))),
        el('div', { class: 'hm-stats' },
          L.max ? stat('Hit points', el('span', {}, String(L.hp), el('small', {}, ` / ${L.max}`)), el('span', { class: 'ft-bar pc yt-bar', 'aria-hidden': 'true' }, el('span', { style: `width:${Math.max(0, Math.min(100, Math.round(L.hp / L.max * 100)))}%` }))) : null,
          F && F.thp ? stat('Temp HP from armour', String(L.temp != null ? L.temp : F.thp), el('span', { class: 'sub' }, 'back on a long rest')) : null,
          F ? stat('Defence', `+${F.defence | 0}`, F.minHit ? el('span', { class: 'sub' }, `Min hit ${F.minHit}`) : null) : null,
          F ? stat('Level', String(F.level | 0)) : null),
        flags(r, L));
    }
    const others = (mine || []).slice(1, 6).map(r => { const L = live(r); return el('button', { class: 'yt-char', onclick: () => go({ tab: 'chars', char: r.id }, true) },
      el('span', { class: 'nm' }, r.name || 'Unnamed'), el('span', { class: 'sub' }, r.summary || ''),
      L.max ? el('span', { class: 'hp' }, `${L.hp} / ${L.max} HP`) : null, flags(r, L)); });
    const A = Atlas && Atlas.api ? Atlas.api.rows() : null;
    if (A === null && Atlas && Atlas.api && !homeAtlasAsked) { homeAtlasAsked = true; Atlas.api.load(); }
    const fresh = (A || []).filter(x => x.revealed && x.revealed_at && Date.now() - Date.parse(x.revealed_at) < 30 * 86400000).sort((a, b) => Date.parse(b.revealed_at) - Date.parse(a.revealed_at)).slice(0, 4);
    const next = Table ? Table.nextCard(null, true) : null;
    const news = [
      WhatsNew ? WhatsNew.card() : null,
      ...(Table ? Table.homeLines().filter(x => !x.classList.contains('ns')) : []),
      Story && Table && Table.campaign && Table.campaign() ? Story.homeLine(Table.campaign().id) : null,
      Letters && Table && Table.campaign && Table.campaign() ? Letters.homeLine(Table.campaign().id) : null,
      Downtime && Table && Table.campaign && Table.campaign() ? Downtime.homeLine(Table.campaign().id) : null,
      homeNote ? el('button', { class: 'yt-line', onclick: () => go({ tab: 'notes', ses: homeNote.session_id }, true) },
        el('span', { class: 'k' }, 'Latest note' + (homeNote.ses ? ` · Session ${homeNote.ses.number}${homeNote.ses.title ? ': ' + homeNote.ses.title : ''}` : '')),
        el('span', { class: 'v' }, plain(homeNote.body).slice(0, 140) + (homeNote.body.length > 140 ? '…' : ''))) : null,
      fresh.length ? el('div', { class: 'yt-line yt-atlas' }, el('span', { class: 'k' }, 'New in the atlas'),
        el('span', { class: 'v' }, ...fresh.map((x, i) => [i ? ', ' : '', el('a', { class: 'at-link', href: `#tab=atlas&ent=${encodeURIComponent(x.id)}` }, x.name)]))) : null,
      Beast && Beast.isAdmin() ? el('button', { class: 'yt-line', onclick: () => go({ tab: 'session' }, true) }, el('span', { class: 'k' }, 'DM'), el('span', { class: 'v' }, 'Open the session screen →')) : null,
    ].filter(Boolean);
    const camp = Table && Table.campaign ? Table.campaign() : null;
    const start = !hero && mine && !mine.length ? el('button', { class: 'home-notes chars', onclick: () => go({ tab: 'chars', char: 'new' }, true) }, el('span', { class: 'lbl' }, 'Make your character'), el('span', { class: 'hint' }, 'You haven’t saved one yet.'), el('span', { class: 'go' }, 'Start →')) : null;
    return el('section', { class: 'hm' },
      el('div', { class: 'hm-head' }, el('p', { class: 'kick' }, 'Your table'), el('h1', {}, camp ? camp.name : 'Welcome back'), camp && Calendar ? Calendar.homeDate(camp.id) : null, el('span', { class: 'orn', 'aria-hidden': 'true' })),
      el('div', { class: 'hm-grid' },
        el('div', { class: 'hm-main' }, hero || start || (mine === null ? el('p', { class: 'hint' }, 'Opening your characters…') : null),
          others.length ? el('div', { class: 'yt-chars' }, ...others) : null,
          news.length ? el('section', { class: 'hm-news' }, el('h2', { class: 'section-head' }, 'Since last session'), ...news) : null),
        next ? el('div', { class: 'hm-side' }, next) : null));
  }

  // signed in: the handbook as one strip under your table, rather than the welcome page
  function handbookStrip() {
    const c = counts();
    const link = (t, n) => el('button', { class: 'hm-cat', onclick: () => go({ tab: t, sel: null }, true) }, TYPE_LABEL[t], n != null ? el('span', { class: 'n' }, String(n)) : null);
    const latest = DB.docs.patch.length ? (DB.docs.patch.find(x => x.name !== x.chapter) || DB.docs.patch[0]) : null;
    return el('section', { class: 'hm-book' },
      el('h2', { class: 'section-head' }, 'The Handbook'),
      el('div', { class: 'hm-cats' }, link('race', c.race), link('class', c.class), link('subclass', c.subclass), link('spell', c.spell), link('adv'), link('god'), link('craft')),
      latest ? el('button', { class: 'hm-patch', onclick: () => go({ tab: 'patch', sel: latest.id }, true) }, `Latest update · ${latest.name} →`) : null,
      el('p', { class: 'home-tips', html: 'Press <code>/</code> to search for a race, class, spell or rule.' }));
  }

  function renderHome() {
    const c = counts();
    const tile = (t, hint) => el('button', { class: `home-tile ${t}`, onclick: () => go({ tab: t, sel: null }, true) },
      DOC_TYPES.includes(t)
        ? el('span', { class: 'big' }, String(new Set(DB.docs[t].map(x => x.chapter)).size), el('small', {}, ' chapters'))
        : el('span', { class: 'big' }, String(c[t])),
      el('span', { class: 'lbl' }, TYPE_LABEL[t]), el('span', { class: 'hint' }, hint));
    // new layout: while a session runs, home is Tonight at the table (ux-table.js)
    const tonight = NEWUX() && UXT ? UXT.home() : null;
    if (tonight) { document.body.classList.add('hm-wide'); return [tonight, handbookStrip()]; }
    const yt = yourTable();
    document.body.classList.toggle('hm-wide', !!yt);
    if (yt) return [yt, handbookStrip()];
    return [
      el('div', { class: 'home-intro' },
        el('h1', {}, 'The Player’s Handbook'),
        el('p', {}, 'Everything you need to build and grow your character: races, classes, subclasses, spells, advancement and the gods. Search for anything, or open a chapter.')),
      el('div', { class: 'home-grid' },
        tile('race', 'Traits and unlockable feats'),
        tile('class', 'HP, weapons and class traits'),
        tile('subclass', 'Paths, oaths and specialisations'),
        tile('spell', `Across ${DB.schools.length} schools of magic`),
        tile('adv', 'Levelling, soft skills, feats and traits'),
        tile('god', 'The pantheon, courts and faith in play')),
      DB.docs.patch.length ? (() => {
        const latest = DB.docs.patch.find(x => x.name !== x.chapter) || DB.docs.patch[0];
        return el('button', { class: 'home-notes patch', onclick: () => go({ tab: 'patch', sel: latest.id }, true) },
          el('span', { class: 'lbl' }, 'Latest update · ' + latest.name),
          el('span', { class: 'hint' }, (() => { const n = (latest.body.match(/^- /gm) || []).length; return n ? `${n} change${n === 1 ? '' : 's'}. See what’s new.` : 'See what’s changed in the handbook.'; })()),
          el('span', { class: 'go' }, 'Patch notes →'));
      })() : null,
      el('button', { class: 'home-notes chars', onclick: () => go({ tab: 'chars', sel: null }, true) },
        el('span', { class: 'lbl' }, 'Character builder'),
        el('span', { class: 'hint' }, 'Roll stats, pick a race and class, spend SP, and download a sheet.'),
        el('span', { class: 'go' }, 'Build →')),
      el('button', { class: 'home-notes', onclick: () => go({ tab: 'notes', sel: null }, true) },
        el('span', { class: 'lbl' }, 'Session notes'),
        el('span', { class: 'hint' }, 'The party’s shared notebook, by campaign and session. Sign in to read and write.'),
        el('span', { class: 'go' }, 'Open →')),
      Beast && Beast.isAdmin() ? el('button', { class: 'home-notes bs', onclick: () => go({ tab: 'beast', sel: null }, true) },
        el('span', { class: 'lbl' }, 'Bestiary'),
        el('span', { class: 'hint' }, 'DM only: stat cards, templates, the dragon and elemental builder, and the encounter builder.'),
        el('span', { class: 'go' }, 'Open →')) : null,
      el('p', { class: 'home-tips', html: 'Try searching <code>fire</code>, <code>heal</code>, <code>tier 3</code>, <code>bleed</code> or a class name. Press <code>/</code> to jump to search.' }),
    ];
  }

  function renderResults() {
    renderResultsInner();
    const meta = $('#result-meta');
    if (state.q.trim() && !['all', 'notes', 'settings', ...DM_TABS].includes(state.tab) && TYPE_LABEL[state.tab]) {
      meta.append(' ', el('button', { class: 'mini', onclick: () => go({ tab: 'all', sel: null }, true) }, `Search everything for “${state.q.trim()}”`));
    }
  }
  function renderResultsInner() {
    const box = $('#results');
    // a school's spell list wears that school's colour (its tier headings)
    { const sc = state.tab === 'spell' && state.school ? state.school : null; box.classList.toggle('sch', !!sc); if (sc) { const L = lookOf(sc); box.style.setProperty('--sc-l', L.l); box.style.setProperty('--sc-d', L.d); } else { box.style.removeProperty('--sc-l'); box.style.removeProperty('--sc-d'); } }
    const meta = $('#result-meta');
    if (state.tab === 'settings') { renderSettings(box, meta); return; }
    if (state.tab === 'book') { if (Book) Book.page(box, meta); return; }
    if (state.tab === 'shelf') { if (Shelf) Shelf.page(box, meta); else { meta.textContent = ''; box.replaceChildren(el('div', { class: 'empty' }, 'shelf.js didn’t load.')); } return; }
    if (state.tab === 'tables') { if (RollTables) RollTables.page(box, meta, {}); else { meta.textContent = ''; box.replaceChildren(el('div', { class: 'empty' }, 'rolltables.js didn’t load.')); } return; }
    if (state.tab === 'chars') {
      if (Creator) Creator.renderList(box, meta);
      else { meta.textContent = ''; box.replaceChildren(el('div', { class: 'empty' }, el('strong', {}, 'The character builder is unavailable'), 'creator.js didn’t load.')); }
      return;
    }
    if (DM_TABS.includes(state.tab) && state.tab !== 'fx' && state.tab !== 'mapmaker' && state.tab !== 'legend') {
      if (Beast) Beast.renderList(box, meta);
      else { meta.textContent = ''; box.replaceChildren(el('div', { class: 'empty' }, el('strong', {}, 'The bestiary is unavailable'), 'bestiary.js didn’t load.')); }
      return;
    }
    if (state.tab === 'craft') {
      if (Craft) Craft.renderList(box, meta);
      else { meta.textContent = ''; box.replaceChildren(el('div', { class: 'empty' }, el('strong', {}, 'Crafting is unavailable'), 'craft.js didn’t load.')); }
      return;
    }
    if (state.tab === 'bank') {
      if (Bank) Bank.renderList(box, meta);
      else { meta.textContent = ''; box.replaceChildren(el('div', { class: 'empty' }, el('strong', {}, 'Party money is unavailable'), 'bank.js didn’t load.')); }
      return;
    }
    if (state.tab === 'atlas') {
      if (Atlas) Atlas.renderList(box, meta);
      else { meta.textContent = ''; box.replaceChildren(el('div', { class: 'empty' }, el('strong', {}, 'The atlas is unavailable'), 'atlas.js didn’t load.')); }
      return;
    }
    if (state.tab === 'legend') {
      if (Legend) Legend.renderList(box, meta);
      else { meta.textContent = ''; box.replaceChildren(el('div', { class: 'empty' }, 'legend.js didn’t load.')); }
      return;
    }
    if (state.tab === 'mapmaker') {
      if (MapMaker) MapMaker.renderList(box, meta);
      else { meta.textContent = ''; box.replaceChildren(el('div', { class: 'empty' }, 'mapmaker.js didn’t load.')); }
      return;
    }
    if (state.tab === 'edit') {
      if (Editor) Editor.page(box, meta, { ed: state.ed, go: patch => go({ tab: 'edit', ...patch }, true), backHash: editBack });
      else { meta.textContent = ''; box.replaceChildren(el('div', { class: 'empty' }, 'editor.js didn’t load.')); }
      return;
    }
    if (state.tab === 'fx') {
      if (FX) FX.renderList(box, meta);
      else { meta.textContent = ''; box.replaceChildren(el('div', { class: 'empty' }, 'fx.js didn’t load.')); }
      return;
    }
    if (state.tab === 'finals') {
      if (Finals) Finals.renderList(box, meta);
      else { meta.textContent = ''; box.replaceChildren(el('div', { class: 'empty' }, el('strong', {}, 'Final classes are unavailable'), 'finals.js didn’t load.')); }
      return;
    }
    if (['party', 'shops', 'jobs', 'cal', 'story', 'screen', 'down', 'stand', 'hold', 'cards', 'embers', 'fates', 'masks', 'journal', 'zero', 'letters', 'rivals', 'clocks', 'players', 'rumours', 'villains', 'dmscreen', 'dungeon'].includes(state.tab)) {
      if (Table) Table.renderList(box, meta);
      else { meta.textContent = ''; box.replaceChildren(el('div', { class: 'empty' }, el('strong', {}, 'This page is unavailable'), 'table.js didn’t load.')); }
      return;
    }
    if (state.tab === 'notes') {
      if (Notes) Notes.renderList(box, meta);
      else { meta.textContent = ''; box.replaceChildren(el('div', { class: 'empty' }, el('strong', {}, 'Notes are unavailable'), 'notes.js didn’t load.')); }
      // the next session's dates and the DM's handouts sit with the notes
      if (Table && Notes && Notes.user && Notes.user()) { const nc = Table.nextCard(); const hc = Table.handoutsCard(); if (nc) box.prepend(nc); if (hc) box.append(hc); }
      return;
    }
    if (state.tab === 'all' && !state.q) {
      meta.textContent = '';
      box.replaceChildren(...renderHome().filter(Boolean));
      return;
    }
    if (state.tab === 'spell' && state.cmp && Spellbook) {
      box.replaceChildren(Spellbook.compareView(meta));
      return;
    }
    if (state.tab === 'spell' && !state.q && !state.school && !state.tier && !state.source && !state.kind) {
      meta.textContent = 'Choose a school of magic, or use the filters above.';
      const nf = Spellbook ? Spellbook.freshCount() : 0;
      if (nf) meta.append(' ', el('button', { class: 'mini wax-btn', onclick: () => go({ kind: 'fresh' }, false) }, `${nf} spell${nf === 1 ? '' : 's'} new or changed since your last visit`));
      box.replaceChildren(el('div', { class: 'home-grid schools' }, ...DB.schools.map(sc => el('button', { class: 'home-tile spell sch sch-tile', style: schoolStyle(sc), onclick: () => go({ school: sc }, true) },
        sigil(sc, 'seal'),
        el('span', { class: 'lbl' }, sc.replace(/ Magic\b/, '')),
        el('span', { class: 'cnt' }, `${DB.items.filter(x => x.type === 'spell' && inSchool(x, sc)).length} spells`)))));
      return;
    }
    const { items: found, ranked, tokens, corrected } = filtered();
    const kids = [];
    if (corrected) kids.push(el('p', { class: 'srch-fix', role: 'status' }, 'Nothing matched “', state.q.trim(), '”, so these are for “', el('strong', {}, corrected), '”.'));
    // the All tab's search can be narrowed to one section in a tap
    const counts = {};
    if (state.tab === 'all' && ranked) for (const i of found) counts[i.type] = (counts[i.type] || 0) + 1;
    const items = state.tab === 'all' && state.qin && !['bestiary', 'atlas'].includes(state.qin) ? found.filter(i => i.type === state.qin) : ['bestiary', 'atlas'].includes(state.qin) ? [] : found;
    // the atlas joins the site search for signed-in players (only what the DM has revealed reaches them)
    const ahAll = state.tab === 'all' && state.q.trim() && Atlas ? Atlas.siteHits(state.q) : null;
    const ah = ahAll && (!state.qin || state.qin === 'atlas') ? ahAll : null;
    // DM only: the bestiary joins the site search once the DM is signed in
    const bhAll = state.tab === 'all' && state.q.trim() && Beast ? Beast.siteHits(state.q) : null;
    const bh = bhAll && (!state.qin || state.qin === 'bestiary') ? bhAll : null;
    if (state.tab === 'all' && ranked && (found.length || (bhAll && bhAll.length) || (ahAll && ahAll.length))) {
      const types = Object.keys(TYPE_LABEL).filter(t => counts[t]);
      const chip = (k, label, n) => el('button', { class: 'chip' + (state.qin === k ? ' on' : ''), 'aria-pressed': String(state.qin === k), onclick: () => go({ qin: k }, false) }, label, el('span', { class: 'chip-n' }, ` ${n}`));
      kids.push(el('div', { class: 'q-types', role: 'group', 'aria-label': 'Show results from' },
        chip('', 'Everything', found.length + (bhAll ? bhAll.length : 0) + (ahAll ? ahAll.length : 0)),
        ...types.map(t => chip(t, TYPE_LABEL[t], counts[t])),
        ahAll && ahAll.length ? chip('atlas', 'Atlas', ahAll.length) : null,
        bhAll && bhAll.length ? chip('bestiary', 'Bestiary', bhAll.length) : null));
    }
    const bestiary = bh && bh.length ? [el('div', { class: 'section-head' }, `Bestiary · DM only · ${bh.length}${bh.length >= 12 ? '+' : ''}`), ...bh.map(h => Beast.hitCard(h, state.q))] : [];
    const bestFirst = bh && bh.length && bh[0].nameHit && !(items[0] && norm(items[0].name) === norm(state.q));
    if (bestFirst) { kids.push(...bestiary); if (items.length) kids.push(el('div', { class: 'section-head' }, 'Handbook')); }
    const LIMIT = 400;
    let last = null;
    items.slice(0, LIMIT).forEach(i => {
      if (!ranked && state.tab !== 'all') {
        const k = sectionKey(i);
        if (k && k !== last) {
          kids.push(el('div', { class: 'section-head' }, k)); last = k;
          if (i.type === 'race' && DB.raceIntros[k]) kids.push(el('div', { class: 'notice prose section-intro ov-moved', html: md(DB.raceIntros[k]) }));
        }
      }
      kids.push(card(i, tokens, state.tab === 'all'));
    });
    if (ah && ah.length) kids.push(el('div', { class: 'section-head' }, `Atlas · ${ah.length}${ah.length >= 12 ? '+' : ''}`), ...ah.map(r => atlasCard(r)));
    if (!bestFirst) kids.push(...bestiary);
    if (!items.length && !bestiary.length && !(ah && ah.length)) {
      const near = state.q.trim() ? nearNames(norm(state.q)) : [];
      kids.push(el('div', { class: 'empty' }, el('strong', {}, 'Nothing found'),
        state.q ? `No ${state.tab === 'all' ? 'entries' : TYPE_LABEL[state.tab].toLowerCase()} match “${state.q}”.` : 'Try clearing a filter.',
        near.length ? el('div', { class: 'srch-near' }, 'Did you mean ', ...near.flatMap((i, k) => [k ? (k === near.length - 1 ? ' or ' : ', ') : '', el('button', { type: 'button', class: 'linkish', onclick: () => go({ tab: 'all', q: i.name, sel: i.id }, true) }, i.name)]), '?') : null));
    }
    const n = state.tab === 'all' ? found.length : items.length;
    meta.textContent = (DOC_TYPES.includes(state.tab) && !ranked) ? 'Contents' : n ? `${n} result${n === 1 ? '' : 's'}${n > LIMIT ? ` — showing the first ${LIMIT}, refine your search to see more` : ''}` : bestiary.length ? 'Only in the bestiary' : ah && ah.length ? 'Only in the atlas' : '';
    box.replaceChildren(...kids);
    if (state.tab === 'race' && state.sel && !ranked) meta.append(' ', el('button', { class: 'mini ov-back', onclick: () => go({ sel: null }, true) }, 'Races overview'));
    if (state.tab === 'spell' && state.school && state.sel && !ranked) meta.append(' ', el('button', { class: 'mini ov-back', onclick: () => go({ sel: null }, true) }, `${state.school} overview`));
    // compare this school's subclasses (shown here as well as on the overview, which phones don't see)
    if (state.tab === 'spell' && state.school && !ranked && Spellbook && Spellbook.candidates(state.school).length >= 2) meta.append(' ', el('button', { class: 'mini cmp-open', onclick: () => { go({ cmp: '1', sel: null }, true); window.scrollTo(0, 0); } }, 'Compare subclasses'));
  }

  function atlasCard(r) {
    const k = Atlas.KIND[r.kind] || { one: 'Lore' };
    const t = String(r.summary || '').replace(/\[\[([^\]|]+)(\|([^\]]+))?\]\]/g, (m, a, b, c) => c || a).replace(/[*#`|>_]+/g, ' ').replace(/(^|\n)\s*[-•]\s+/g, ' ').replace(/\s+/g, ' ').trim();
    return el('button', { type: 'button', class: 'card at-hit', onclick: () => go({ tab: 'atlas', ent: r.id, q: '', qin: '' }, true) },
      el('div', { class: 'card-top' }, el('span', { class: 'badge at-badge ' + r.kind }, `Atlas · ${k.one}`), el('span', { class: 'card-name' }, r.name), r.region ? el('span', { class: 'card-sub' }, r.region) : null),
      t ? el('div', { class: 'card-snip' }, t.length > 160 ? t.slice(0, 158).replace(/\s+\S*$/, '') + '…' : t) : null);
  }

  /* ----- detail views ----- */

  const linkBtn = (label, onclick, dim, locked) => el('button', { class: 'linkbtn' + (dim ? ' dim' : ''), onclick, html: esc(label) + (locked ? LOCK_SVG : '') });
  const section = (title, ...kids) => el('section', { class: 'd-section' }, el('h2', {}, title), ...kids);
  const stat = (k, v) => v ? el('div', { class: 'stat' }, el('span', { class: 'k' }, k), el('span', { class: 'v' }, v)) : null;

  function spellList(spells) {
    const byTier = new Map();
    for (const s of spells) { if (!byTier.has(s.tier)) byTier.set(s.tier, []); byTier.get(s.tier).push(s); }
    return [...byTier.keys()].sort((a, b) => a - b).map(t => el('div', { class: 'spell-tier' },
      el('h3', {}, `Tier ${t}`),
      ...byTier.get(t).map(s => el('div', { class: 'spell-row sch' + (s.tier === 6 ? ' t6' : ''), style: schoolStyle(s.school), role: 'button', tabindex: '0', onclick: () => openItem(s.id), onkeydown: e => { if (e.key === 'Enter' && e.target === e.currentTarget) openItem(s.id); } },
        el('div', { class: 'sr-top' }, sigil(s.school, 'xs'), el('span', { class: 'nm' }, s.name), s.dice ? el('span', { class: 'dice' }, s.dice) : null, Spellbook ? Spellbook.seal(s) : null),
        el('div', { class: 'ds' }, s.desc),
        s.tier === 6 ? gildOrn() : null))));
  }

  /* Race lore: one file per race in content/lore, loaded only when its Lore tab is opened.
     The service worker keeps a copy of each one once it has been read, so it still opens offline. */
  const LORE = { idx: null, text: new Map(), figs: new Map() };
  function loreIndex() {
    if (!LORE.idx) LORE.idx = fetch('content/lore/index.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null)
      .then(j => { if (!j) LORE.idx = null; return j; });
    return LORE.idx;
  }
  async function loreText(key) {
    if (LORE.text.has(key)) return LORE.text.get(key);
    const r = await fetch(`content/lore/${key}.md`, { cache: 'no-cache' });
    if (!r.ok) throw new Error('lore');
    const t = await r.text();
    LORE.text.set(key, t);
    return t;
  }
  function loreFigure(fig, name) {
    const put = svg => { fig.innerHTML = svg; };
    if (LORE.figs.has(name)) return put(LORE.figs.get(name));
    fetch(`content/lore/${name}.svg`, { cache: 'no-cache' }).then(r => r.ok ? r.text() : '').catch(() => '')
      .then(svg => { if (/^<svg[\s>]/.test(svg.trim())) { LORE.figs.set(name, svg); put(svg); } });
  }
  // sections come from the ## headings; a contents list at the top jumps to each
  function loreBody(src) {
    const secs = [];
    for (const line of src.split('\n')) {
      const m = line.match(/^## (.+)$/);
      if (m) secs.push({ title: m[1].trim(), lines: [] });
      else if (secs.length) secs[secs.length - 1].lines.push(line);
      else if (line.trim()) { secs.push({ title: '', lines: [line] }); }
    }
    const used = new Set();
    const idOf = t => { let b = `lore-${slug(t) || 'part'}`, id = b, n = 2; while (used.has(id)) id = `${b}-${n++}`; used.add(id); return id; };
    const nodes = secs.map(sec => {
      const kids = [];
      let buf = [];
      const flush = () => { if (buf.join('').trim()) kids.push(el('div', { class: 'prose', html: md(buf.join('\n')) })); buf = []; };
      for (const line of sec.lines) {
        const f = line.match(/^<!-- figure: ([a-z0-9-]+) -->$/);
        if (f) { flush(); const fig = el('figure', { class: 'lore-fig' }); loreFigure(fig, f[1]); kids.push(fig); }
        else buf.push(line);
      }
      flush();
      sec.id = idOf(sec.title);
      return el('section', { class: 'd-section lore-sec', id: sec.id }, sec.title ? el('h2', {}, sec.title) : null, ...kids);
    });
    const named = secs.filter(x => x.title);
    const toc = named.length > 2 ? el('nav', { class: 'lore-toc', 'aria-label': 'Contents' },
      el('div', { class: 'lore-toc-h' }, 'Contents'),
      el('ol', {}, ...named.map(x => el('li', {}, el('button', { type: 'button', onclick: () => { const t = document.getElementById(x.id); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, x.title))))) : null;
    return [toc, ...nodes];
  }
  function loreView(i) {
    const src = i.prime && i.baseId ? DB.byId.get(i.baseId) : i;
    const key = src && src.id.replace(/^race\//, '');
    const box = el('div', { class: 'lore' });
    const note = i.prime && src ? el('div', { class: 'lore-note' }, el('p', { class: 'd-note' }, 'Primes are born to ordinary parents, so they share the lore of their base race.'), el('div', { class: 'linklist' }, linkBtn(src.name, () => openItem(src.id)))) : null;
    const show = kids => box.replaceChildren(...[note, ...kids].filter(Boolean));
    const empty = msg => show([el('p', { class: 'lore-empty' }, msg)]);
    if (key && LORE.text.has(key)) { show(loreBody(LORE.text.get(key))); return box; }
    show([el('p', { class: 'd-note' }, 'Opening the lore…')]);
    loreIndex().then(async idx => {
      if (!box.isConnected) return;
      if (!idx) return empty('The lore needs a connection the first time it’s opened. Try again when you’re back online.');
      if (!key || !idx[key]) return empty('Lore to come.');
      try { const t = await loreText(key); if (box.isConnected) show(loreBody(t)); }
      catch (e) { empty('The lore needs a connection the first time it’s opened. Try again when you’re back online.'); }
    });
    return box;
  }
  function raceViewTabs() {
    const b = (v, label) => el('button', { type: 'button', class: 'cc-seg-b', role: 'tab', 'aria-selected': String(state.view === v), onclick: () => { if (state.view !== v) go({ view: v }, false); } }, label);
    return el('div', { class: 'race-views' }, el('div', { class: 'cc-seg', role: 'tablist', 'aria-label': 'Race page' }, b('rules', 'Rules'), b('lore', 'Lore')));
  }

  function detailRace(i) {
    if (state.view === 'lore') return [raceViewTabs(), loreView(i)];
    const base = i.baseId && DB.byId.get(i.baseId);
    const prime = i.primeId && DB.byId.get(i.primeId);
    return [
      raceViewTabs(),
      i.prime ? null : el('div', { class: 'stats' }, stat('HP', i.meta.hp), stat(el('abbr', { title: 'Innate Magical Potential: how many magic items you can bind to' }, 'I.M.P.'), i.meta.imp)),
      i.meta.languages || i.meta.darksight || i.meta.light ? el('dl', { class: 'kv' },
        ...(i.meta.languages ? [el('dt', {}, 'Languages'), el('dd', {}, i.meta.languages)] : []),
        ...(i.meta.darksight ? [el('dt', {}, 'Sees in the dark'), el('dd', {}, i.meta.darksight)] : []),
        ...(i.meta.light ? [el('dt', {}, 'Gives off light'), el('dd', {}, i.meta.light)] : [])) : null,
      el('div', { class: 'prose', html: md(i.body) }),
      base ? section('Base race', el('div', { class: 'linklist' }, linkBtn(base.name, () => openItem(base.id)))) : null,
      i.prime && DB.raceIntros[i.group] ? section('About Primes', el('div', { class: 'shared' }, el('div', { class: 'prose', html: md(DB.raceIntros[i.group]) }))) : null,
      prime ? section('Prime variant', el('p', { class: 'd-note' }, 'A rare, full-strength form of this race that can be born to ordinary parents.'), el('div', { class: 'linklist' }, linkBtn(prime.name, () => openItem(prime.id), false, true))) : null,
    ];
  }

  function detailClass(i) {
    const kv = el('dl', { class: 'kv' });
    for (const [k, label] of [['weapons', 'Weapons'], ['trait', 'Class trait'], ['magic', 'Magic']]) {
      if (i.meta[k]) kv.append(el('dt', {}, label), el('dd', {}, i.meta[k]));
    }
    const groups = DB.subGroups.filter(g => g.className === i.name);
    const schools = schoolsForClass(i);
    return [
      el('div', { class: 'stats' }, stat('HP', i.meta.hp), stat('Hit die', i.meta['hit die']), stat('Defence', i.meta.defence)),
      kv,
      el('div', { class: 'prose', html: md(classParts(i).rules) }),
      classParts(i).guide ? section('Guide', el('div', { class: 'prose class-guide', html: md(classParts(i).guide) })) : null,
      schools.length ? section('Spells', el('div', { class: 'linklist' }, ...schools.map(s => linkBtn(s, () => showSpells({ school: s }))))) : null,
      starterSection(groups),
      groups.length ? section('Subclasses', ...groups.map(g => el('div', { class: 'linkgroup' },
        (groups.length > 1 || g.title !== i.name) ? el('h3', { class: 'pin-h' }, classPin({ c: i.name, p: pinPath(g) }, 'sm'), g.title) : null,
        el('div', { class: 'linklist' }, ...g.items.map(s => linkBtn(s.name + (s.upcoming ? ' · soon' : ''), () => openItem(s.id), s.upcoming, s.sixth)))))) : null,
    ];
  }

  // a class's own rules, and its guide (the "### Guide" section at the end of its entry in classes.md)
  function classParts(i) {
    const b = String(i.body || ''), k = b.search(/^### Guide\s*$/m);
    return k < 0 ? { rules: b, guide: '' } : { rules: b.slice(0, k).replace(/\s+$/, ''), guide: b.slice(k).replace(/^### Guide\s*\n/, '') };
  }
  const CX_NAME = { 1: 'Simple', 2: 'Moderate', 3: 'Involved' };

  // what each path of a magic class gets before choosing a subclass: the class-wide benefits' starter spells
  function starterSection(groups) {
    const gs = groups.filter(g => g.spellsTag && spellsFor(g.spellsTag).length);
    if (!gs.length) return null;
    return section('Starter spells', el('p', { class: 'd-note' }, `Buying a path's class-wide benefits gives you its starter spells straight away, with no subclass needed, along with every spell its school gives all its casters.`),
      ...gs.map(g => { const ss = spellsFor(g.spellsTag);
        return el('details', { class: 'starter' }, el('summary', {}, el('strong', {}, g.title), el('span', { class: 'starter-names' }, ss.map(s => s.name).join(', '))), ...spellList(ss)); }));
  }

  function detailSubclass(i) {
    const g = i.group;
    const cls = classItem(i.className);
    const own = i.spellsTag ? spellsFor(i.spellsTag) : [];
    const shared = g.spellsTag ? spellsFor(g.spellsTag) : [];
    const siblings = g.items.filter(s => s !== i);
    return [
      i.upcoming
        ? el('div', { class: 'notice' }, 'This subclass has been announced but its details haven’t been released yet.', i.body ? el('div', {}, el('em', {}, plain(i.body))) : null)
        : el('div', { class: 'prose', html: md(i.body) }),
      own.length ? section(`${i.name} spells`, ...spellList(own)) : null,
      (g.intro || shared.length) ? section(`Shared by all ${g.title} subclasses`,
        el('div', { class: 'shared' },
          g.intro ? el('div', { class: 'prose', html: md(g.intro) }) : null,
          shared.length ? el('div', { class: 'starter-block' },
            el('h3', { class: 'starter-h' }, `Starter spells`),
            el('p', { class: 'd-note' }, `Every ${g.title} gets these ${shared.length} with the class-wide benefits, before choosing a subclass.`),
            ...spellList(shared)) : null)) : null,
      siblings.length ? section(`Other ${g.title} subclasses`, el('div', { class: 'linklist' }, ...siblings.map(s => linkBtn(s.name, () => openItem(s.id), s.upcoming, s.sixth))),
        compareLink(i)) : null,
      cls ? section('Class', el('div', { class: 'linklist' }, linkBtn(`${cls.name} (${cls.category})`, () => openItem(cls.id)))) : null,
    ];
  }

  // from a magic subclass's page: its school's subclasses side by side, this one first
  function compareLink(i) {
    const sc = schoolOfSub(i);
    if (!sc || !Spellbook || !i.spellsTag) return null;
    const cands = Spellbook.candidates(sc);
    if (cands.length < 2 || !cands.includes(i)) return null;
    const other = cands.find(c => c !== i);
    return el('p', { class: 'cmp-link' }, el('button', { type: 'button', class: 'linkbtn', onclick: () => { go({ tab: 'spell', school: sc, cmp: `${i.id},${other.id}`, sel: null, tier: 0, source: '', kind: '', q: '' }, true); window.scrollTo(0, 0); } }, `Compare ${g0(i)} subclasses side by side`));
  }
  const g0 = i => i.group.title;

  function detailSpell(i) {
    const avail = i.sources.map(tag => {
      const ref = DB.sourceIndex.get(tag);
      if (ref && ref.subId) return linkBtn(tag, () => openItem(ref.subId));
      if (ref && ref.classId && ref.group && ref.group.items.length) return linkBtn(`${tag}: starter spell, no subclass needed`, () => openItem(ref.group.items[0].id));
      if (ref && ref.classId && DB.byId.has(ref.classId)) return linkBtn(tag, () => openItem(ref.classId));
      return linkBtn(tag, () => showSpells({ source: tag }));
    });
    return [
      el('div', { class: 'sp-seal' }, sigil(i.school, 'lg'),
        el('div', { class: 'sp-seal-t' }, el('span', { class: 'sch-name' }, i.school),
          el('span', { class: 'pips', role: 'img', title: `Tier ${i.tier} of 9`, 'aria-label': `Tier ${i.tier}` }, ...Array.from({ length: 9 }, (_, k) => el('span', { class: k < i.tier ? 'on' : '' }))))),
      el('div', { class: 'stats' }, stat('Tier', String(i.tier)), stat('School', i.school), i.alsoSchools && i.alsoSchools.length ? stat('Shared with', i.alsoSchools.join(', ')) : null, stat('Dice / effect', i.dice)),
      el('div', { class: 'prose' }, el('p', { class: 'sp-desc' }, i.desc)),
      Spellbook ? Spellbook.rollRow(i) : null,
      section('Available to', i.sources.length
        ? el('div', { class: 'linklist' }, ...avail)
        : el('p', { class: 'notice' }, `A ${i.school} school spell: every caster of ${i.school} gets it with their class-wide benefits, no subclass needed.`)),
      section('More', el('div', { class: 'linklist' },
        linkBtn(`All ${i.school} spells`, () => showSpells({ school: i.school })),
        ...(i.alsoSchools || []).map(sc => linkBtn(`All ${sc} spells`, () => showSpells({ school: sc }))),
        linkBtn(`Tier ${i.tier} ${i.school}`, () => showSpells({ school: i.school, tier: i.tier })))),
    ];
  }

  function detailDoc(i) {
    const list = DB.docs[i.type];
    const k = list.indexOf(i);
    const prev = list[k - 1], next = list[k + 1];
    const sibs = list.filter(x => x.chapter === i.chapter && x !== i);
    return [
      i.heads.length >= 3 ? el('div', { class: 'onpage' }, el('span', { class: 'k' }, 'On this page'),
        el('div', { class: 'linklist' }, ...i.heads.map(h => linkBtn(h, () => jumpTo(h))))) : null,
      el('div', { class: 'prose doc', html: md(i.body) }),
      sibs.length ? section(`More in ${i.chapter}`, el('div', { class: 'linklist' }, ...sibs.map(s => linkBtn(s.name, () => openItem(s.id))))) : null,
      el('nav', { class: 'pager' },
        prev ? el('button', { class: 'pg prev', onclick: () => openItem(prev.id) }, el('span', { class: 'k' }, '← Previous'), el('span', { class: 'v' }, prev.name)) : el('span'),
        next ? el('button', { class: 'pg next', onclick: () => openItem(next.id) }, el('span', { class: 'k' }, 'Next →'), el('span', { class: 'v' }, next.name)) : el('span')),
    ];
  }

  function renderDetail() {
    const pane = $('#detail');
    const layout = $('.layout');
    if (state.tab !== 'chars') document.body.classList.remove('cc-open');
    layout.classList.toggle('cmp-wide', state.tab === 'spell' && !!state.cmp);
    // a spell, a school or a magic subclass tints the reading page in its school's colours
    const MG = ['--mg-ll', '--mg-lr', '--mg-dl', '--mg-dr'];
    const tint = school => {
      pane.classList.toggle('sch', !!school); pane.classList.toggle('sch-pane', !!school);
      if (school) { const L = lookOf(school); pane.style.setProperty('--sc-l', L.l); pane.style.setProperty('--sc-d', L.d); } else { pane.style.removeProperty('--sc-l'); pane.style.removeProperty('--sc-d'); }
      // the school's marginalia down both edges of the page (site effects: school marginalia)
      const mg = school && Spellbook ? Spellbook.marginStyle(school) : '';
      pane.classList.toggle('mg', !!mg);
      if (mg) for (const kv of mg.split(';')) { const k = kv.indexOf(':'); pane.style.setProperty(kv.slice(0, k), kv.slice(k + 1)); } else MG.forEach(k => pane.style.removeProperty(k));
    };
    { const it = state.sel && DB.byId.get(state.sel); pane.classList.toggle('t6-pane', !!(it && it.type === 'spell' && it.tier === 6)); tint(it && it.type === 'spell' ? it.school : it && it.type === 'subclass' ? schoolOfSub(it) : !it && state.tab === 'spell' && state.school ? state.school : null); }
    if (!DM_TABS.includes(state.tab)) document.body.classList.remove('bs-wide', 'bs-card-open');
    if (state.tab !== 'craft') document.body.classList.remove('cf-wide');
    document.body.classList.toggle('mm-wide', state.tab === 'mapmaker' || state.tab === 'legend');   // the map maker uses the full width
    if (state.tab !== 'all' || state.q) document.body.classList.remove('hm-wide');
    if (state.tab !== 'screen') document.body.classList.remove('ts-on');
    if (state.tab === 'craft') {
      layout.classList.add('no-detail');
      pane.replaceChildren();
      document.body.classList.remove('has-detail');
      return;
    }
    if (state.tab === 'fx') { pane.replaceChildren(); layout.classList.add('no-detail'); document.title = 'Site effects · Player’s Handbook'; return; }
    if (state.tab === 'edit') { pane.replaceChildren(); layout.classList.add('no-detail'); return; }
    if (state.tab === 'shelf' || state.tab === 'tables') { pane.replaceChildren(); layout.classList.add('no-detail'); document.body.classList.remove('has-detail'); return; }
    if (state.tab === 'mapmaker') { pane.replaceChildren(); layout.classList.add('no-detail'); document.title = 'Map maker · Player’s Handbook'; return; }
    if (state.tab === 'legend') { pane.replaceChildren(); layout.classList.add('no-detail'); document.title = 'Legendary forge · Player’s Handbook'; return; }
    if (DM_TABS.includes(state.tab)) {
      let shown = Beast ? Beast.renderDetail(pane) : false;
      // nothing picked yet: the list takes the full width, as elsewhere
      if (shown && pane.classList.contains('placeholder') && !document.body.classList.contains('has-detail')) { pane.replaceChildren(); shown = false; }
      layout.classList.toggle('no-detail', !shown);
      return;
    }
    if (state.tab === 'settings' || state.tab === 'book') {
      layout.classList.add('no-detail');
      pane.replaceChildren();
      document.body.classList.remove('has-detail');
      document.title = 'Settings · Player’s Handbook';
      return;
    }
    if (state.tab === 'chars') {
      const shown = Creator ? Creator.renderDetail(pane) : false;
      layout.classList.toggle('no-detail', !shown);
      if (!state.char) document.title = 'Characters · Player’s Handbook';
      return;
    }
    if (state.tab === 'bank') {
      const shown = Bank ? Bank.renderDetail(pane) : false;
      layout.classList.toggle('no-detail', !shown);
      if (!shown) document.title = 'Party money · Player’s Handbook';
      return;
    }
    if (state.tab === 'atlas') {
      const shown = Atlas ? Atlas.renderDetail(pane) : false;
      layout.classList.toggle('no-detail', !shown);
      if (!shown) document.title = 'Atlas · Player’s Handbook';
      return;
    }
    if (state.tab === 'finals') {
      pane.classList.remove('placeholder', 'overview');
      const shown = Finals ? Finals.renderDetail(pane) : false;
      if (!shown) { pane.replaceChildren(); document.body.classList.remove('has-detail'); }
      else document.body.classList.add('has-detail');
      layout.classList.toggle('no-detail', !shown);
      if (!shown) document.title = 'Final classes · Player’s Handbook';
      return;
    }
    if (['party', 'shops', 'jobs', 'cal', 'story', 'screen', 'down', 'stand', 'hold', 'cards', 'embers', 'fates', 'masks', 'journal', 'zero', 'letters', 'rivals', 'clocks', 'players', 'rumours', 'villains', 'dmscreen', 'dungeon'].includes(state.tab)) {
      const shown = Table ? Table.renderDetail(pane) : false;
      if (!shown) { pane.replaceChildren(); document.body.classList.remove('has-detail'); }
      else document.body.classList.add('has-detail');
      layout.classList.toggle('no-detail', !shown);
      if (!shown && state.tab !== 'screen') document.title = `${TYPE_LABEL[state.tab]} · Player’s Handbook`;
      return;
    }
    if (state.tab === 'notes') {
      const shown = Notes ? Notes.renderDetail(pane) : false;
      layout.classList.toggle('no-detail', !shown);
      if (!state.ses) document.title = 'Session notes · Player’s Handbook';
      return;
    }
    if (state.tab === 'spell' && state.cmp) {   // comparing subclasses: the comparison takes the full width
      pane.replaceChildren(); pane.classList.remove('overview');
      layout.classList.add('no-detail'); document.body.classList.remove('has-detail');
      document.title = 'Compare subclasses · Player’s Handbook';
      return;
    }
    const i = state.sel && DB.byId.get(state.sel);
    document.body.classList.toggle('has-detail', !!i);
    const noDetail = !i && state.tab === 'all' && !state.q;
    layout.classList.toggle('no-detail', noDetail);
    pane.classList.toggle('placeholder', !i);
    pane.classList.remove('overview');
    if (!i) {
      if (noDetail) { pane.replaceChildren(); return; }
      const ov = !state.q.trim() && overview();
      if (ov) {   // desktop: the empty reading pane shows the section's overview (hidden on phones, like the placeholder)
        pane.classList.add('overview');
        pane.replaceChildren(...ov.filter(Boolean));
        return;
      }
      // nothing open and no overview: the list takes the full width instead of sitting beside an empty page
      layout.classList.add('no-detail');
      pane.replaceChildren();
      return;
    }
    const kicker = [el('span', { class: `badge ${i.type}` }, TYPE_ONE[i.type])];
    if (i.type === 'class') kicker.push(i.category);
    if (i.type === 'race') kicker.push(i.group);
    if (i.type === 'subclass') kicker.push(i.group.title);
    if (i.type === 'spell') { kicker.push(`${i.school} · Tier ${i.tier}`); if (i.conc) kicker.push(el('span', { class: 'badge conc', title: 'Concentration: one spell at a time; taking damage calls for a WIS check (at disadvantage for a hit of half your max HP or more), and failing ends it' }, 'Concentration')); const sl = Spellbook && Spellbook.seal(i, true); if (sl) kicker.push(sl); }
    if (DOC_TYPES.includes(i.type) && i.name !== i.chapter) kicker.push(i.chapter);
    if (i.upcoming) kicker.push(el('span', { class: 'badge soon' }, 'Coming soon'));
    if (i.sixth) kicker.push(lockBadge('sixth', 'Sixth'));
    if (i.prime) kicker.push(lockBadge('prime', 'Prime variant'));
    const body = { race: detailRace, class: detailClass, subclass: detailSubclass, spell: detailSpell, adv: detailDoc, god: detailDoc, patch: detailDoc }[i.type](i);
    const gb = i.type === 'god' ? banner(i, 'lg') : i.type === 'class' ? classPin({ c: i.name }, 'lg') : i.type === 'subclass' ? subPin(i, 'lg') : null;
    const ek = Editor && Beast && Beast.isAdmin() ? Editor.keyFor(i) : null;
    if (ek && Editor.edited(i)) kicker.push(el('span', { class: 'badge ed-badge', title: 'Changed on the site (Edit content)' }, 'Edited'));
    pane.replaceChildren(
      el('button', { class: 'back', onclick: () => go({ sel: null }, true) }, '← Back to results'),
      el('div', { class: 'd-kicker' }, ...kicker, ek ? el('a', { class: 'btn small ed-open', href: '#tab=edit&ed=' + encodeURIComponent(Editor.encode(ek)) }, 'Edit') : null),
      gb ? el('div', { class: 'god-head' }, gb, el('h1', { class: 'd-title' }, i.name)) : el('h1', { class: 'd-title' }, i.name),
      ...body.filter(Boolean));
    document.title = `${i.name} · Player’s Handbook`;
    // a gentle page turn when a new entry opens (site effects)
    if (lastTurn !== i.id) { lastTurn = i.id; pane.classList.remove('fx-turning'); void pane.offsetWidth; pane.classList.add('fx-turning'); }
  }

  // what the empty reading pane shows on desktop, for sections that have an overview
  function overview() {
    if (state.tab === 'race') {
      const groups = Object.keys(DB.raceIntros);
      const races = DB.items.filter(x => x.type === 'race' && !x.prime);
      const primes = DB.items.filter(x => x.type === 'race' && x.prime);
      const first = groups.find(g => !/prime/i.test(g)) || 'Playable Races';
      const primeGroup = groups.find(g => /prime/i.test(g));
      return [
        el('div', { class: 'd-kicker' }, el('span', { class: 'badge race' }, 'Races'), 'Chapter overview'),
        el('h1', { class: 'd-title' }, first),
        DB.raceIntros[first] ? el('div', { class: 'prose', html: md(DB.raceIntros[first]) }) : null,
        section('At a glance', el('div', { class: 'prose' }, el('div', { class: 'table-wrap' }, el('table', { class: 'ov-table' },
          el('thead', {}, el('tr', {}, el('th', {}, 'Race'), el('th', { class: 'nar' }, 'HP'), el('th', { class: 'nar' }, el('abbr', { title: 'Innate Magical Potential: how many magic items you can bind to' }, 'I.M.P.')), el('th', {}, 'Languages'))),
          el('tbody', {}, ...races.map(r => el('tr', {},
            el('td', {}, el('button', { class: 'ov-link', onclick: () => openItem(r.id) }, r.name)),
            el('td', { class: 'nar' }, r.meta.hp || ''), el('td', { class: 'nar' }, r.meta.imp || ''), el('td', {}, r.meta.languages || '')))))))),
        primeGroup ? section(primeGroup,
          DB.raceIntros[primeGroup] ? el('div', { class: 'prose', html: md(DB.raceIntros[primeGroup]) }) : null,
          el('div', { class: 'linklist' }, ...primes.map(r => linkBtn(r.name, () => openItem(r.id), false, true)))) : null,
        el('p', { class: 'd-note ov-hint' }, 'Pick a race on the left to read its traits and feats.'),
      ];
    }
    if (state.tab === 'spell' && state.school) {
      const all = DB.items.filter(x => x.type === 'spell' && inSchool(x, state.school));
      if (!all.length) return null;
      const nShared = all.filter(x => x.school !== state.school || x.alsoSchools.length).length;
      const tiers = new Map();
      for (const x of all) tiers.set(x.tier, (tiers.get(x.tier) || 0) + 1);
      const src = new Map();
      const ownSchool = t => { const m = t.match(/\(([^)]+)\)/); return !m || `${m[1]} Magic` === state.school || !DB.schools.includes(`${m[1]} Magic`); };
      for (const x of all) for (const t of (x.sources.length ? x.sources : ['__general'])) if (t === '__general' || ownSchool(t)) src.set(t, (src.get(t) || 0) + 1);
      const label = t => t === '__general' ? `School spells: every ${state.school} caster` : starterGroup(t) ? `${t}: starter spells` : t;
      return [
        el('div', { class: 'd-kicker' }, el('span', { class: 'badge spell' }, 'School'), `${all.length} spells`),
        el('div', { class: 'sp-seal' }, sigil(state.school, 'lg'), el('h1', { class: 'd-title' }, state.school)),
        el('div', { class: 'stats' }, ...[...tiers.keys()].sort((a, b) => a - b).map(t => el('button', {
          class: 'stat ov-stat' + (state.tier === t ? ' on' : ''), title: `Show only tier ${t}`, onclick: () => go({ tier: state.tier === t ? 0 : t }, false),
        }, el('span', { class: 'k' }, `Tier ${t}`), el('span', { class: 'v' }, String(tiers.get(t)))))),
        section('Who learns these', el('div', { class: 'linklist' }, ...[...src.entries()].sort((a, b) => b[1] - a[1] || label(a[0]).localeCompare(label(b[0])))
          .map(([t, n]) => { const v = starterGroup(t) ? '=' + t : t; return el('button', { class: 'linkbtn' + (state.source === v ? ' on' : ''), onclick: () => go({ source: state.source === v ? '' : v }, false) }, label(t), el('span', { class: 'ov-n' }, ` ${n}`)); }))),
        nShared ? el('p', { class: 'd-note' }, `${nShared} of these are shared with another school, and are marked in the list.`) : null,
        Spellbook && Spellbook.candidates(state.school).length >= 2 ? section('Compare', el('div', { class: 'linklist' },
          linkBtn('Compare subclasses side by side', () => go({ cmp: '1' }, true)))) : null,
        (() => { const nf = Spellbook ? Spellbook.freshCount(state.school) : 0; return nf ? el('p', { class: 'd-note' }, el('button', { class: 'mini wax-btn', onclick: () => go({ kind: 'fresh' }, false) }, `${nf} new or changed since your last visit`)) : null; })(),
        el('p', { class: 'd-note ov-hint' }, 'Pick a spell on the left to read it. The tiers and names above filter the list.'),
      ];
    }
    return null;
  }

  // screen readers: every page has a top heading. Pages without a visible one get a hidden one named after the page.
  function pageHeading() {
    const ph = $('#page-h1'); if (!ph) return;
    const has = !!document.querySelector('main h1:not(#page-h1)');
    const t = has ? '' : document.title.split(' · ')[0];
    ph.hidden = has; if (ph.textContent !== t) ph.textContent = t;
  }
  function render() {
    // keyboard users keep their place: a redrawn list or tab gives focus back to the same card or tab
    const fa = document.activeElement, fid = fa && fa !== document.body && fa.closest ? (fa.closest('[data-id]') || fa.closest('[data-g]')) : null;
    const fkey = fid ? (fid.dataset.id ? `[data-id="${CSS.escape(fid.dataset.id)}"]` : `[data-g="${CSS.escape(fid.dataset.g)}"]`) : '';
    cancelAnimationFrame(render._ph); render._ph = requestAnimationFrame(() => {
      pageHeading();
      if (fkey && (document.activeElement === document.body || !document.activeElement)) { const n = document.querySelector(fkey); if (n) n.focus({ preventScroll: true }); }
    });
    if (Spellbook && state.tab === 'spell' && state.sel) Spellbook.markRead(state.sel);
    // the character a player last opened rolls their spells' dice (spellbook.js)
    if (state.tab === 'chars' && state.char && state.char !== 'new') { try { localStorage.setItem('hb-last-char', JSON.stringify(state.char)); } catch (e) { /* fine */ } }
    const input = $('#q');
    if (input.value !== state.q) input.value = state.q;
    if (!state.sel) document.title = 'Player’s Handbook';
    renderTabs();
    renderFilters();
    renderResults();
    renderDetail();
    renderFoot();
    if (Spellbook) Spellbook.decorate();
    if (NEWUX() && UX) UX.afterRender();
    if (NEWUX() && UXT) UXT.afterRender();
    if (DMScreen) DMScreen.afterRender();   // v81: Roll a table, for the DM   // new layout: the session, the table bar, the Play sheet's tabs   // new layout: side menu, bottom bar, breadcrumbs, name previews, contents bar
  }


  /* ---------------- settings ---------------- */

  const SETTINGS = window.HandbookSettings || null;
  function openSettings() { go({ tab: 'settings', sel: null, q: '' }, true); window.scrollTo(0, 0); }
  const SETTING_ROWS = [
    { group: 'Appearance', rows: [
      { key: 'theme', label: 'Theme', help: 'Candlelight is the dark theme with a warm glow that follows your pointer, when your DM has it switched on.', options: [['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark'], ['candle', 'Candlelight']] },
      { key: 'contrast', label: 'Contrast', help: 'Darker text and stronger borders.', options: [['normal', 'Standard'], ['high', 'High']] },
      { key: 'texture', label: 'Decoration', help: 'Minimal drops the paper texture, corner flourishes and drop caps.', options: [['full', 'Illuminated'], ['minimal', 'Minimal']] },
    ] },
    { group: 'Reading', rows: [
      { key: 'text', label: 'Text size', options: [['small', 'Small'], ['normal', 'Standard'], ['large', 'Large'], ['xl', 'Extra large']] },
      { key: 'font', label: 'Font', help: 'Easy-read uses Atkinson Hyperlegible, a typeface designed for low vision readers. “All” uses it for headings too.', options: [['tome', 'Tome'], ['easy', 'Easy-read'], ['easy-all', 'Easy-read all']] },
      { key: 'spacing', label: 'Line spacing', options: [['normal', 'Standard'], ['relaxed', 'Relaxed']] },
    ] },
    { group: 'Motion', rows: [
      { key: 'motion', label: 'Animations', help: 'Match device follows your system’s reduce motion setting.', options: [['system', 'Match device'], ['reduce', 'Reduce']] },
    ] },
  ];
  function renderSettings(box, meta) {
    meta.textContent = '';
    if (!SETTINGS) { box.replaceChildren(el('div', { class: 'empty' }, el('strong', {}, 'Settings are unavailable'), 'Reload the page and try again.')); return; }
    const cur = SETTINGS.get();
    const status = el('span', { class: 'set-status', role: 'status' }, 'Saved on this device.');
    const seg = row => el('fieldset', { class: 'set-row' },
      el('legend', {}, row.label),
      row.help ? el('span', { class: 'help' }, row.help) : null,
      el('div', { class: 'seg' }, ...row.options.map(([v, label]) => el('label', {},
        el('input', { type: 'radio', name: 'set-' + row.key, value: v, checked: cur[row.key] === v, onchange: () => {
          const ok = SETTINGS.set({ [row.key]: v });
          status.textContent = ok ? 'Saved on this device.' : 'Applied, but this browser won’t let the site save it, so it resets when you reload.';
          renderTabs();
        } }),
        el('span', {}, label)))));
    box.replaceChildren(el('div', { class: 'set-page' },
      el('h1', {}, 'Settings'),
      el('p', {}, 'Change how the handbook looks and reads. Changes apply straight away and are kept on this device.'),
      ...SETTING_ROWS.flatMap(g => [el('h2', { class: 'section-head' }, g.group), el('div', { class: 'set-group' }, ...g.rows.map(seg))]),
      ...(Notify ? Notify.section({ redraw: () => { if (state.tab === 'settings') renderSettings(box, meta); } }) : []),
      el('h2', { class: 'section-head' }, 'Preview'),
      el('div', { class: 'set-preview prose' },
        el('h2', {}, 'Ember Lash'),
        el('p', { html: '<strong>Tier 1 · Mage (Fire)</strong>. A whip of flame cracks out to 20ft and deals <strong>1d6 fire</strong>. On a hit the target must make a <em>strength save</em> or be pulled 10ft towards you.' })),
      el('div', { class: 'set-foot' },
        el('button', { class: 'mini', onclick: () => { SETTINGS.reset(); renderTabs(); renderSettings(box, meta); } }, 'Reset to defaults'),
        status)));
  }

  /* ---------------- boot ---------------- */

  async function boot() {
    $('#results').replaceChildren(el('div', { class: 'empty' }, 'Loading the handbook…'));
    try {
      const stP = fetch('content/statuses.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null);
      const chP = fetch('content/spell-changes.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null);
      // which spells need concentration (content/concentration.md: "- Spell name" per line)
      const coP = fetch('content/concentration.md', { cache: 'no-cache' }).then(r => r.ok ? r.text() : '').catch(() => '');
      const edP = Editor ? Editor.load().catch(() => []) : null;   // the DM's edits made on the site (editor.js)
      const entries = await Promise.all(TYPES.map(async t => {
        const r = await fetch(FILES[t], { cache: 'no-cache' });
        if (!r.ok) throw new Error(`${FILES[t]}: ${r.status}`);
        return [t, await r.text()];
      }));
      STATUSES = await stP;
      let texts = Object.fromEntries(entries);
      if (Editor) { await edP; texts = Editor.apply(texts); }
      texts.adv = texts.adv.replace('{{status-effects}}', () => statusMd(STATUSES));
      build(texts);
      // "- Spell name", or "- Spell name | School" where two schools share the name ("| School | 3" adds the tier)
      const conc = new Set(String(await coP).replace(/<!--[\s\S]*?-->/g, '').split('\n').map(l => l.match(/^\s*-\s+(.+?)\s*$/)).filter(Boolean)
        .map(m => m[1].split('|').map(x => norm(x)).filter(Boolean).join('|')));
      for (const i of DB.items) if (i.type === 'spell') {
        const k = norm(i.name), sc = norm(i.school);
        if (conc.has(k) || conc.has(k + '|' + sc) || conc.has(k + '|' + sc + '|' + i.tier)) i.conc = true;
      }
      if (Spellbook) Spellbook.loadChanges(await chP);
    } catch (err) {
      console.error(err);
      $('#results').replaceChildren(el('div', { class: 'empty' }, el('strong', {}, 'Couldn’t load the content files'),
        'If you opened index.html straight from your disk, serve the folder instead (e.g. GitHub Pages, or `python -m http.server`).'));
      return;
    }
    readHash();
    render();

    // offline copy (see sw.js): the rules still open at the table without signal
    // "Skip to the page" moves the keyboard to the page itself; the site's own address (#tab=…) is left alone
    const skip = $('.skip');
    if (skip) skip.addEventListener('click', e => { e.preventDefault(); const m = $('#main'); if (m) m.focus(); });
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      const had = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('sw.js').catch(() => {});
      // a new version took over: say so, since this page is still running the old one
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!had || document.querySelector('.sw-new')) return;
        document.body.append(el('div', { class: 'sw-new', role: 'status' }, 'The handbook has been updated. ',
          el('button', { class: 'btn small primary', onclick: () => location.reload() }, 'Reload'),
          el('button', { class: 'mini', 'aria-label': 'Not now', onclick: e => e.target.closest('.sw-new').remove() }, '×')));
      });
    }

    // back to the top, on long pages on phones
    const top = el('button', { type: 'button', class: 'to-top', 'aria-label': 'Back to the top', title: 'Back to the top',
      html: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 10 L8 5 L13 10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      onclick: () => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) });
    document.body.append(top);
    let topRaf = 0;
    window.addEventListener('scroll', () => {
      if (topRaf) return;
      topRaf = requestAnimationFrame(() => { topRaf = 0; top.classList.toggle('on', window.scrollY > window.innerHeight * 1.5); });
    }, { passive: true });

    let t;
    $('#q').addEventListener('input', e => {
      clearTimeout(t);
      const v = e.target.value;
      t = setTimeout(() => go(['chars', 'bank', 'craft', 'atlas', 'patch', 'settings', 'book', 'edit'].includes(state.tab) && v.trim() ? { q: v, tab: 'all', sel: null }
        : ['session', 'forge', 'encounter', 'fight', 'lab', 'brules'].includes(state.tab) && v.trim() ? { q: v, tab: 'beast', mon: '', tpl: '', rs: '' } : { q: v, qin: '' }, false), 80);
    });
    const gearBtn = $('#gear');
    if (gearBtn) gearBtn.addEventListener('click', openSettings);
    $('#q').addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.target.value = ''; go({ q: '' }, false); }
      if (e.key === 'Enter') { const first = $('#results .card'); if (first) first.click(); }
    });
    document.addEventListener('keydown', e => {
      if (e.key === '/' && document.activeElement !== $('#q') && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
        e.preventDefault(); $('#q').focus();
      }
      if (e.key === 'Escape' && document.activeElement !== $('#q') && !document.querySelector('dialog[open]')) {
        if (DM_TABS.includes(state.tab) && Beast && Beast.onEscape()) return;
        if (state.tab === 'atlas' && Atlas && Atlas.onEscape()) return;
        if (state.sel) go({ sel: null }, true);
        else if (state.ses && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) go({ ses: '' }, true);
        else if (state.char && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) go({ char: '' }, true);
        else if (state.acct && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) go({ acct: '' }, true);
      }
    });
    $('#home-link').addEventListener('click', e => { e.preventDefault(); go({ tab: 'all', q: '', sel: null, ses: '', classCat: '', subClass: '', school: '', tier: 0, source: '' }, true); });
    window.addEventListener('resize', () => { const h = $('.top'); if (h) document.documentElement.style.setProperty('--head-h', h.offsetHeight + 'px'); });
    if (Notes) Notes.init();
    if (Creator) Creator.init();
    if (Bank) Bank.init();
    if (Beast) Beast.init();
    if (Atlas) Atlas.init();
    if (Table) Table.init();
    if (Finals) Finals.init();
    if (FX) FX.init();
    if (Safety) Safety.init();
    if (DbVer) DbVer.init();
    window.addEventListener('popstate', () => { readHash(); render(); });
    window.addEventListener('hashchange', () => { readHash(); render(); });
  }

  const Notes = window.HandbookNotes ? window.HandbookNotes({ el, md, esc, plain, norm, highlight, state, go, render: () => render(), $, createClient: window.__mockCreateClient }) : null;
  const Portraits = window.HandbookPortraits ? window.HandbookPortraits({ el, Notes, render: () => render() }) : null;
  const Play = window.HandbookPlay ? window.HandbookPlay({ el, render: () => render(), Notes, statuses: () => STATUSES, legend: () => Legend }) : null;
  const Legend = window.HandbookLegend ? window.HandbookLegend({ el, md, go, state, render: () => render(), Notes, Play, DB, statuses: () => STATUSES }) : null;
  const Dice = window.HandbookDice ? window.HandbookDice({ el, Notes, render: () => render() }) : null;
  const Comp = window.HandbookCompanions ? window.HandbookCompanions({ el, render: () => render(), Notes, DB, statuses: () => STATUSES }) : null;
  // the class finder (finder.js)
  const Finder = window.HandbookFinder ? window.HandbookFinder({ el, DB, render: () => render() }) : null;
  // character history and undo (history.js)
  const Marks = window.HandbookMarks ? window.HandbookMarks({ el, state, render: () => render(), Notes }) : null;
  const History = window.HandbookHistory ? window.HandbookHistory({ el, Notes, Play, render: () => render(), statuses: () => STATUSES, isAdmin: () => !!(Notes && Notes.isAdmin && Notes.isAdmin()) }) : null;
  const Creator = window.HandbookCreator ? window.HandbookCreator({ el, md, esc, plain, norm, slug, state, go, render: () => render(), $, DB, Notes, Play, Legend, Dice, Comp, Portraits, saga: () => Saga, history: () => History, safety: () => Safety, finder: () => Finder, marks: () => Marks, statuses: () => STATUSES, sealStyle, classPin, pinPath, openItem: id => { const i = DB.byId.get(id); go({ tab: i ? i.type : 'all', sel: id }, true); } }) : null;
  const Spellbook = window.HandbookSpellbook ? window.HandbookSpellbook({ el, plain, state, go, render: () => render(), DB, Notes, creator: () => Creator, inSchool, schoolStyle, sigil, lookOf, statuses: () => STATUSES }) : null;
  const Craft = window.HandbookCraft ? window.HandbookCraft({ el, state, go, render: () => render(), Notes, Creator }) : null;
  const Bank = window.HandbookBank ? window.HandbookBank({ el, state, go, render: () => render(), Notes }) : null;
  const Calendar = window.HandbookCalendar ? window.HandbookCalendar({ el, render: () => render(), Notes, go }) : null;
  const Atlas = window.HandbookAtlas ? window.HandbookAtlas({ el, md, esc, norm, state, go, render: () => render(), Notes, Calendar, tables: () => RollTables, standing: () => Standing, campaign: () => (Table && Table.campaign ? Table.campaign() : null) }) : null;
  // between sessions: standing with factions, guild tiers and Renown (standing.js), and downtime (downtime.js)
  const Standing = window.HandbookStanding ? window.HandbookStanding({ el, state, go, render: () => render(), Notes, Calendar, Atlas, DB, clocks: () => Clocks }) : null;
  // a hero's saga (saga.js): a character's story so far, from the sheet, contracts, standing, downtime and the Guild
  const Saga = window.HandbookSaga ? window.HandbookSaga({ el, render: () => render(), Notes, Calendar, Standing }) : null;
  const Holdings = window.HandbookHoldings ? window.HandbookHoldings({ el, state, go, render: () => render(), Notes, Calendar, Atlas, Standing }) : null;
  const Downtime = window.HandbookDowntime ? window.HandbookDowntime({ el, state, go, render: () => render(), Notes, Calendar, Craft, Creator, Atlas }) : null;
  const Battle = window.HandbookBattle ? window.HandbookBattle({ el, render: () => render(), Notes, DB, Atlas, Play, Dice, Comp, Creator, classPin, Portraits }) : null;
  // the story so far (story.js): quests, the timeline, dice luck, the hall of heroes and the Obsidian export
  const Story = window.HandbookStory ? window.HandbookStory({ el, md, state, go, render: () => render(), Notes, Atlas, Calendar, Creator, moment: () => Moment }) : null;
  // the party's monster journal (journal.js), session zero and the X-card (safety.js), and the moment of the night (moment.js)
  const Journal = window.HandbookJournal ? window.HandbookJournal({ el, state, render: () => render(), Notes, Creator }) : null;
  const Safety = window.HandbookSafety ? window.HandbookSafety({ el, render: () => render(), Notes }) : null;
  const Moment = window.HandbookMoment ? window.HandbookMoment({ el, render: () => render(), Notes }) : null;
  // v78: the database's version check, what changed for you, the spotlight, roll tables, letters, rivals, the
  // reference cards and the one-shot shelf
  const DbVer = window.HandbookDbVersion ? window.HandbookDbVersion({ el, Notes }) : null;
  const WhatsNew = window.HandbookWhatsNew ? window.HandbookWhatsNew({ el, DB, Notes, Creator, go, render: () => render() }) : null;
  const Spotlight = window.HandbookSpotlight ? window.HandbookSpotlight({ el, Notes, render: () => render() }) : null;
  const RollTables = window.HandbookRollTables ? window.HandbookRollTables({ el, Notes, render: () => render() }) : null;
  const Letters = window.HandbookLetters ? window.HandbookLetters({ el, Notes, Calendar, Atlas, Creator, render: () => render() }) : null;
  const Rivals = window.HandbookRivals ? window.HandbookRivals({ el, Notes, Calendar, render: () => render() }) : null;
  const RefCard = window.HandbookRefCard ? window.HandbookRefCard({ md, DB, statuses: () => STATUSES }) : null;
  const Shelf = window.HandbookShelf ? window.HandbookShelf({ el, md, Notes, go, render: () => render() }) : null;
  // v79: faction clocks and the DM's player tracker
  const Clocks = window.HandbookClocks ? window.HandbookClocks({ el, Notes, Calendar, Atlas, render: () => render() }) : null;
  const Players = window.HandbookPlayers ? window.HandbookPlayers({ el, Notes, Creator, Calendar, Play, go, render: () => render() }) : null;
  // v81: the DM screen and rolling a table from anywhere, the rumour board, villains and the dungeon generator
  const DMScreen = window.HandbookDMScreen ? window.HandbookDMScreen({ el, Notes, render: () => render(), tables: () => RollTables, refcard: () => RefCard }) : null;
  if (DMScreen) window.HandbookRollActions = q => DMScreen.uxActions(q);
  const Rumours = window.HandbookRumours ? window.HandbookRumours({ el, Notes, Calendar, Atlas, render: () => render(), tables: () => RollTables }) : null;
  const Villains = window.HandbookVillains ? window.HandbookVillains({ el, Notes, Calendar, Atlas, render: () => render(), clocks: () => Clocks }) : null;
  const Dungeon = window.HandbookDungeon ? window.HandbookDungeon({ el, Notes, go, render: () => render(), bestiary: () => Beast, tables: () => RollTables }) : null;
  // the Session screen's extra cards (session.js asks for them by column) and the night's Marks for the recap
  const More = {
    sessionCards: (camp, plan, col, card) => col === 1
      ? [Spotlight ? card('Spotlight', Spotlight.body(camp, plan)) : null, Players ? card('Player tracker', Players.sessionBody(camp)) : null,
        Villains ? card('Villains', Villains.sessionBody(camp)) : null, Rumours ? card('Rumours', Rumours.sessionBody(camp)) : null].filter(Boolean)
      : [Calendar && Calendar.sessionBody ? card('Coming up', Calendar.sessionBody(camp)) : null, Sound && Sound.sessionBody ? card('Soundboard', Sound.sessionBody(camp)) : null,
        Clocks ? card('Clocks', Clocks.sessionBody(camp)) : null, RollTables ? card('Roll tables', RollTables.sessionBody()) : null,
        Table && Table.restockBody ? card('Shops', Table.restockBody(camp)) : null].filter(Boolean),
    recapMd: (camp, since) => [Marks ? Marks.recapMd(camp, since) : '', Clocks ? Clocks.recapMd(camp) : '', Rumours ? Rumours.recapMd(camp, since) : '', Villains ? Villains.recapMd(camp) : '',
      Table && Table.restockMd ? Table.restockMd(camp) : ''].filter(Boolean).join('\n\n'),
    // the recap was posted: villains' signs are old news, and the shops restock if the DM said so
    posted: camp => { if (Villains) Villains.posted(camp); if (Table && Table.restockPosted) Table.restockPosted(camp); },
    sounds: () => Sound,
  };
  // party pages from their own files, by tab (table.js draws them with the campaign picker)
  const Pages = { letters: () => Letters, rivals: () => Rivals, clocks: () => Clocks, players: () => Players, rumours: () => Rumours, villains: () => Villains, dmscreen: () => DMScreen, dungeon: () => Dungeon };
  const Sound = window.HandbookSound ? window.HandbookSound({ el, Notes, render: () => render() }) : null;
  // editing the handbook on the site (editor.js); the item list comes through it so edits show everywhere
  const Editor = window.HandbookEditor ? window.HandbookEditor({ el, md, Notes }) : null;
  window.hbItems = () => Editor ? Editor.items() : fetch('content/items.json').then(r => r.json());
  // where to land after saving an edit: the entry itself
  function editBack(k, title) {
    const t = slug(title || k.head || '');
    if (k.file === 'race') return `#tab=race&item=race/${t}`;
    if (k.file === 'class') return `#tab=class&item=class/${t}`;
    if (k.file === 'subclass') return `#tab=subclass&item=subclass/${slug(k.grp)}/${t}`;
    if (k.file === 'spell') return `#tab=spell&item=spell/${slug(k.grp)}/${parseInt(String(k.head).replace(/\D/g, ''), 10) || 0}/${slug(title || k.line)}`;
    if (k.file === 'adv' || k.file === 'god') return `#tab=${k.file}&item=${k.file}/${slug(k.grp)}/${t}`;
    return '#tab=edit';
  }
  const Notify = window.HandbookNotify ? window.HandbookNotify({ el, Notes }) : null;
  const Book = window.HandbookBook ? window.HandbookBook({ el, md, DB, render: () => render(), refcard: () => RefCard }) : null;
  const Games = window.HandbookGames ? window.HandbookGames({ el, render: () => render(), Notes }) : null;
  const Embers = window.HandbookEmbers ? window.HandbookEmbers({ el, state, go, render: () => render(), Notes, Calendar, Standing, Games }) : null;
  const Fates = window.HandbookFates ? window.HandbookFates({ el, state, go, render: () => render(), Notes, Games }) : null;
  const Masks = window.HandbookMasks ? window.HandbookMasks({ el, state, go, render: () => render(), Notes, Games }) : null;
  const Classic = window.HandbookClassic ? window.HandbookClassic({ el, render: () => render(), Notes, Games }) : null;
  const Draw = window.HandbookDraw ? window.HandbookDraw({ el, render: () => render(), Notes, Classic, Dice }) : null;
  const Cards = window.HandbookCards ? window.HandbookCards({ el, state, go, Notes, Games, Embers, Fates, Masks, Classic, Draw }) : null;
  const Table = window.HandbookTable ? window.HandbookTable({ el, state, go, render: () => render(), Notes, Calendar, Atlas, Battle, classPin, Portraits, Creator, Story, Sound, Standing, Downtime, Holdings, Embers, Fates, Masks, Cards, Journal, Safety, Pages, marks: () => Marks, rivals: () => Rivals }) : null;
  const Finals = window.HandbookFinals ? window.HandbookFinals({ el, state, go, render: () => render(), Notes }) : null;
  const FX = window.HandbookFX ? window.HandbookFX({ el, state, go, render: () => render(), Notes, isAdmin: () => !!(Beast && Beast.isAdmin()) }) : null;
  const MapMaker = window.HandbookMapMaker ? window.HandbookMapMaker({ Notes, Atlas, go, isAdmin: () => !!(Beast && Beast.isAdmin()) }) : null;
  const Beast = window.HandbookBestiary ? window.HandbookBestiary({ el, md, esc, norm, state, go, render: () => render(), Notes, $, statusMd, journal: () => Journal, moment: () => Moment, more: () => More, statuses: () => STATUSES, db: () => DB, Play, Comp, Atlas, Dice, Table, Story, Portraits, charHp: data => Creator ? Creator.maxHp(data) : 0, classPin, pinOf: data => Creator && Creator.pinsOf ? Creator.pinsOf(data)[0] || null : null, fightStats: data => Creator && Creator.fightStats ? Creator.fightStats(data) : null }) : null;
  /* the new layout (ux.js): its search box reads the handbook through uxSearch, and its rules drawer shows an entry with
     the same views as the reading page. Nothing here is made while the old layout is on. */
  function uxSearch(q) {
    const qn = norm(q); if (!qn) return { items: [], corrected: '' };
    const tokens = qn.split(' ').filter(Boolean), scored = [];
    let corrected = '';
    for (const it of DB.items) { const s = searchScore(it, qn, tokens); if (s >= 0) scored.push([s, it]); }
    if (!scored.length) {
      const known = t => DB.items.some(i => i._name.includes(t) || i._meta.includes(t) || i._body.includes(t));
      const fixed = tokens.map(t => known(t) ? t : closestWord(t) || t);
      if (fixed.some((t, k) => t !== tokens[k])) { const q2 = fixed.join(' '); for (const it of DB.items) { const s2 = searchScore(it, q2, fixed); if (s2 >= 0) scored.push([s2, it]); } if (scored.length) corrected = q2; }
    }
    scored.sort((a, b) => b[0] - a[0] || a[1].order - b[1].order);
    return { items: scored.map(x => x[1]), corrected };
  }
  // an entry's reading view for the drawer: races always show their rules there (the Rules/Lore switch belongs to the page)
  function uxDetail(i) {
    const view = state.view; state.view = 'rules';
    try { return ({ race: detailRace, class: detailClass, subclass: detailSubclass, spell: detailSpell, adv: detailDoc, god: detailDoc, patch: detailDoc }[i.type] || (() => []))(i); }
    finally { state.view = view; }
  }
  if (NEWUX() && window.HandbookUX) UX = window.HandbookUX({ el, md, esc, norm, slug, state, go, render: () => render(), DB, TYPE_LABEL, TYPE_ONE, DOC_TYPES, cardSub, sigil, schoolStyle, highlight, openSettings,
    search: uxSearch, detail: uxDetail, statuses: () => STATUSES, mods: () => ({ Notes, Creator, Play, Table, Atlas, Beast, Finals, Spellbook, Games }) });
  // the new layout's second part (ux-table.js): the session, Tonight at the table, the table bar and the Play sheet's tabs
  if (NEWUX() && UX && window.HandbookUXTable) UXT = window.HandbookUXTable({ el, state, go, render: () => render(), Notes, Play, Dice, Creator, Table, Calendar, Atlas, Story, Downtime, Legend, Beast, moment: () => Moment, safety: () => Safety, whatsnew: () => WhatsNew, letters: () => Letters,
    statuses: () => STATUSES, isAdmin: () => !!(Beast && Beast.isAdmin()) }, UX);
  boot();
})();
