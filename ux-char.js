/* The new layout: "The Living Character".
   One character page instead of Sheet and Edit: five areas (Overview, Combat, Abilities and spells, Gear, Story and
   notes), each showing the character and opening the builder's own editors in place. What is left to do shows as a
   prompt on the area it belongs to. Levelling up is a guided flow, one choice at a time, with the numbers before and
   after. Gear can be put on, taken off, swapped and bound, with what it does to the numbers shown first. The DM gets
   Compare everyone: every character in a campaign side by side.
   creator.js calls these only while <html data-layout="new">; it hands over its own state, rules and editors (API()),
   so nothing here works a rule out for itself. */
(function () {
  'use strict';

  const S = { id: undefined, open: new Set(), step: 0, card: '', find: '', note: '' };
  const AREAS = [
    { id: 'overview', title: 'Overview', secs: ['Basics', 'Race', 'Class', 'Drawbacks and quirks'] },
    { id: 'combat', title: 'Combat', secs: ['Stats', 'Attacks and armour'] },
    { id: 'abilities', title: 'Abilities and spells', secs: ['Subclass points', 'Level-ups', 'Feats', 'Soft skills', 'Custom spells and feats'] },
    { id: 'gear', title: 'Gear', secs: ['Inventory'] },
    { id: 'story', title: 'Story and notes', secs: ['Notes', 'From the DM'] },
  ];
  const areaOf = sec => AREAS.find(a => a.secs.includes(sec)) || AREAS[0];
  const areaId = id => 'cx-area-' + id;
  // friendlier names for the builder's sections, on buttons
  const SEC_LABEL = { 'Basics': 'Name, level and age', 'Race': 'Race', 'Class': 'Class and path', 'Drawbacks and quirks': 'Drawbacks and quirks', 'Stats': 'Stats',
    'Attacks and armour': 'Attacks and armour', 'Subclass points': 'Spend SP', 'Level-ups': 'Earlier levels', 'Feats': 'Feats', 'Soft skills': 'Soft skills',
    'Custom spells and feats': 'Custom spells and feats', 'Inventory': 'Add or edit items', 'Notes': 'Notes and extra HP', 'From the DM': 'From the DM' };
  // blocks of the sheet that other areas already show
  const NOT_ABILITIES = /^(At a glance|Stats|Combat stats|Attacks|Inventory|Legendary items|Background|Notes|Starting gear|Equipment|Drawbacks and quirks)$/;

  function reset(A) {
    const id = A.cur ? A.cur.id || 'new' : null;
    if (S.id !== id) { S.id = id; S.open.clear(); S.step = 0; S.card = ''; S.find = ''; S.note = ''; }
  }
  const editable = A => !!(A.cur && !A.cur.readOnly);

  /* ---------- moving about ---------- */
  function scrollTo(A, id) {
    requestAnimationFrame(() => { const t = document.getElementById(id); if (t) { A.scrollToEl(t); const f = t.querySelector('h2, h3'); if (f) { f.setAttribute('tabindex', '-1'); f.focus({ preventScroll: true }); } } });
  }
  function toArea(A, id) {
    if (A.mode !== 'sheet') { A.mode = 'sheet'; A.render(); }
    scrollTo(A, areaId(id));
  }
  function openSec(A, sec) {
    if (!editable(A)) return;
    S.open.add(sec);
    if (A.mode !== 'sheet') A.mode = 'sheet';
    A.render();
    scrollTo(A, 'cx-ed-' + A.secId(sec));
  }
  function closeSec(A, sec) {
    S.open.delete(sec); A.render();
    scrollTo(A, areaId(areaOf(sec).id));
  }

  /* ---------- the bar under the name: Character, Play, Edit all ---------- */
  function modeBar(A, c, d) {
    const { el } = A;
    const seg = (m, label, sel) => el('button', { class: 'cc-seg-b', role: 'tab', 'aria-selected': String(sel), onclick: () => { if (A.mode !== m) { if (A.lvlup && A.mode === 'levelup') A.cancelLevelUp(); A.mode = m; A.render(); A.toTop(); } } }, label);
    const onPage = A.mode === 'sheet' || A.mode === 'levelup';
    if (A.cur.readOnly) return el('div', { class: 'cc-modebar cx-modebar' },
      A.canPlay() ? el('div', { class: 'cc-seg', role: 'tablist', 'aria-label': 'View' }, seg('sheet', 'Character', onPage), seg('play', 'Play', A.mode === 'play')) : null,
      el('button', { class: 'btn small', onclick: () => A.printSheet(c) }, 'Download PDF'),
      el('button', { class: 'btn small', onclick: () => A.downloadDocx(c) }, 'Download Word'), A.admin() ? A.menu() : A.sagaButton());
    if (A.mode === 'guide') {
      return el('div', { class: 'cc-modebar cx-modebar' },
        el('span', { class: 'cc-guide-tag' }, 'New character'),
        el('button', { class: 'mini', onclick: () => { c.guide.done = true; A.mode = 'sheet'; A.changed(); A.render(); A.toTop(); } }, 'Skip to the character page'),
        A.menu());
    }
    return el('div', { class: 'cc-modebar cx-modebar' },
      el('div', { class: 'cc-seg', role: 'tablist', 'aria-label': 'View' },
        seg('sheet', 'Character', onPage), A.canPlay() ? seg('play', 'Play', A.mode === 'play') : null, seg('edit', 'Edit all', A.mode === 'edit')),
      A.lvlup || !onPage ? null : el('button', { class: 'btn small primary cx-lvbtn', onclick: () => { S.step = 0; A.startLevelUp(); } }, `Level up to ${d.L + 1}`),
      A.menu());
  }

  /* ---------- left column: the areas, with what's left to do in each ---------- */
  function counts(A, c, d) {
    const T = editable(A) ? A.todos(c, d) : [];
    const by = {};
    for (const t of T) { const a = areaOf(t.sec).id; (by[a] = by[a] || []).push(t); }
    return { T, by };
  }
  function rail(A, c, d) {
    const { el } = A;
    reset(A);
    const { T, by } = counts(A, c, d);
    const onPage = A.mode === 'sheet' || A.mode === 'levelup';
    const navItems = A.mode === 'guide' ? guideNav(A, c, d)
      : A.mode === 'edit'
      ? A.editSections(d).map(t => el('button', { type: 'button', onclick: () => A.scrollToEl(document.getElementById(A.secId(t))) }, el('span', { class: 'mk', 'aria-hidden': 'true' }, '·'), t))
      : AREAS.map(a => {
        const n = (by[a.id] || []).length;
        return el('button', { type: 'button', class: 'cx-railbtn', onclick: () => toArea(A, a.id), 'aria-label': n ? `${a.title}: ${n} to do` : a.title },
          el('span', { class: 'cx-railt' }, a.title), n ? el('span', { class: 'cx-count', 'aria-hidden': 'true' }, String(n)) : el('span', { class: 'cx-ok', 'aria-hidden': 'true' }, editable(A) ? '✓' : ''));
      });
    return el('div', { class: 'cc-rail cx-rail' },
      el('button', { class: 'mini cc-rail-back', onclick: () => A.go({ char: '' }, true) }, '← All characters'),
      el('h3', { class: 'cc-h3' }, A.mode === 'edit' ? 'Sections' : A.mode === 'guide' ? 'Steps' : 'On this page'),
      el('nav', { class: 'cc-nav cx-railnav', 'aria-label': 'Parts of the character' }, ...navItems),
      editable(A) && onPage ? el('p', { class: 'cx-railnote' }, T.length ? `${A.pl(T.length, 'thing')} still to choose. Each is marked where it belongs.` : 'Nothing left to choose.') : null,
      editable(A) ? el('div', { class: 'cc-rail-save' }, A.saveButton(), A.statusChip()) : null);
  }

  /* ---------- phone: a bar at the bottom with the next thing to do, Play and Save ---------- */
  function phoneBar(A, c, d) {
    const { el } = A;
    if (!editable(A)) return null;
    const { T } = counts(A, c, d);
    const first = T[0];
    if (A.mode === 'guide') {
      const steps = A.guideSteps(c, d), i = Math.min(c.guide.step, steps.length - 1);
      return el('div', { class: 'cc-pbar cx-pbar' }, el('div', { class: 'cc-pbar-row' },
        i < steps.length - 1 ? el('button', { class: 'btn small', onclick: () => guideGo(A, c, i + 1) }, `Next: ${steps[i + 1].title}`)
          : el('button', { class: 'btn small', onclick: () => guideFinish(A, c) }, 'Finish'),
        A.saveButton('small')));
    }
    return el('div', { class: 'cc-pbar cx-pbar' },
      el('div', { class: 'cc-pbar-row' },
        A.mode === 'sheet' && first ? el('button', { class: 'btn small', onclick: () => openSec(A, first.sec) }, `Next: ${first.text}`)
          : A.mode !== 'sheet' ? el('button', { class: 'btn small', onclick: () => { if (A.mode === 'levelup') A.cancelLevelUp(); A.mode = 'sheet'; A.render(); A.toTop(); } }, A.mode === 'levelup' ? 'Cancel level-up' : 'Character page')
          : el('span', { class: 'cc-pbar-nums' }, 'All chosen'),
        A.canPlay() && A.mode !== 'play' && A.mode !== 'levelup' ? el('button', { class: 'btn small', onclick: () => { A.mode = 'play'; A.render(); A.toTop(); } }, 'Play') : null,
        A.saveButton('small')));
  }

  /* ---------- an area of the page ---------- */
  function prompts(A, list) {
    const { el } = A;
    if (!list || !list.length) return null;
    return el('div', { class: 'cx-prompt', role: 'note' },
      el('span', { class: 'cx-prompt-k' }, 'Still to choose'),
      el('ul', {}, ...list.map(t => el('li', {}, el('button', { type: 'button', class: 'cx-prompt-b' + (t.bad ? ' bad' : ''), onclick: () => openSec(A, t.sec) }, t.text, el('span', { 'aria-hidden': 'true' }, ' →'))))));
  }
  function editors(A, c, d, area) {
    const { el } = A;
    const live = A.editSections(d);
    return area.secs.filter(s => S.open.has(s) && live.includes(s)).map(sec => el('div', { class: 'cx-editor', id: 'cx-ed-' + A.secId(sec) },
      el('div', { class: 'cx-editor-bar' }, el('span', { class: 'cx-editor-k' }, 'Changing'), el('strong', {}, SEC_LABEL[sec] || sec),
        el('button', { class: 'btn small primary', onclick: () => closeSec(A, sec) }, 'Done')),
      A.section(sec, A.SECTION_FNS[sec](c, d))));
  }
  function editButtons(A, d, area, only) {
    const { el } = A;
    if (!editable(A)) return null;
    const live = A.editSections(d);
    const secs = (only || area.secs).filter(s => live.includes(s) && !S.open.has(s));
    if (!secs.length) return null;
    return el('div', { class: 'cx-edits', role: 'group', 'aria-label': `Change ${area.title.toLowerCase()}` },
      ...secs.map(s => el('button', { type: 'button', class: 'chip cx-chip', onclick: () => openSec(A, s) }, SEC_LABEL[s] || s)));
  }
  function areaBox(A, c, d, by, area, body, extra) {
    const { el } = A;
    const todo = by[area.id] || [];
    return el('section', { class: 'cx-area', id: areaId(area.id), 'aria-labelledby': areaId(area.id) + '-h' },
      el('header', { class: 'cx-area-head' },
        el('h2', { id: areaId(area.id) + '-h' }, area.title, todo.length ? el('span', { class: 'cx-count', title: `${todo.length} to do` }, String(todo.length)) : null),
        editButtons(A, d, area, extra && extra.buttons)),
      prompts(A, todo),
      ...[].concat(body).filter(Boolean),
      ...editors(A, c, d, area));
  }
  const fact = (A, k, v, sec, sub) => A.el('div', { class: 'cx-fact' }, A.el('span', { class: 'k' }, k),
    A.el('span', { class: 'v' }, v, sub ? A.el('span', { class: 'sub' }, sub) : null),
    sec && editable(A) ? A.el('button', { class: 'linkbtn cx-fact-ed', 'aria-label': `Change ${k.toLowerCase()}`, onclick: () => openSec(A, sec) }, 'Change') : null);

  /* Overview: who they are, and the next level */
  function overview(A, c, d, by) {
    const { el } = A;
    const classes = d.slots.filter(x => x.cls).map(x => x.label).join(' / ');
    const traits = [...d.dSel.map(x => x.name), ...d.dGiven.map(x => x.name), ...d.qSel.map(x => x.name)];
    const N = d.L + 1;
    const next = A.levelGains(N);
    return areaBox(A, c, d, by, AREAS[0], [
      el('div', { class: 'cx-facts' },
        fact(A, 'Race', d.r ? (d.r2 ? `${d.r.name} / ${d.r2.name}` : d.r.name) : '—', 'Race'),
        fact(A, 'Class', classes || 'None yet', 'Class'),
        fact(A, 'Level', String(d.L), 'Basics', ` · Renown ${d.R}`),
        fact(A, 'Languages', A.langsOf(c, d) || '—'),
        fact(A, 'I.M.P.', A.whyBtn('imp', `${d.impUsed} of ${d.imp} used`, `I.M.P. ${d.impUsed} of ${d.imp} used`, null, 'cx'), null),
        fact(A, 'Renown', A.whyBtn('renown', String(d.R), `Renown ${d.R}`, null, 'cx'), null),
        c.age ? fact(A, 'Age', c.age, 'Basics') : null,
        c.god ? fact(A, 'Patron god', c.god, 'Basics') : null,
        fact(A, 'Drawbacks and quirks', traits.length ? traits.join(', ') : 'None', 'Drawbacks and quirks')),
      A.whyPanel(c, d, ['imp', 'renown'], 'cx'),
      editable(A) && !A.lvlup ? el('div', { class: 'cx-next' },
        el('div', {}, el('h3', { class: 'cc-h3' }, `Level ${N} gives`), el('ul', { class: 'cx-gains' }, ...next.map(g => el('li', {}, g)))),
        el('button', { class: 'btn primary', onclick: () => { S.step = 0; A.startLevelUp(); } }, `Level up to ${N}`)) : null,
      A.planBox(c),
    ], { buttons: ['Basics'] });
  }

  /* Combat: stats, defences and attacks */
  function combat(A, c, d, by) {
    const { el } = A;
    const ed = editable(A);
    // a stat: tap the number to see what makes it up (the Stats chip above changes them)
    const tile = s => s.final == null && ed
      ? el('button', { type: 'button', class: 'cx-stat empty', onclick: () => openSec(A, 'Stats'), 'aria-label': `${s.k} not rolled: change stats` }, el('span', { class: 'k' }, s.k), el('span', { class: 'v' }, '—'))
      : el('div', { class: 'cx-stat' + (s.final == null ? ' empty' : '') }, el('span', { class: 'k' }, s.k),
        el('span', { class: 'v' }, s.final == null ? '—' : A.whyBtn('stat:' + s.k, String(s.final), `${s.k} ${s.final}`, null, 'cx')));
    const st = ks => el('div', { class: 'cx-stats' }, ...d.stats.filter(s => ks.includes(s.k)).map(tile));
    const sv = k => { const s = d.stats.find(x => x.k === k); return s && s.final != null ? s.final : '—'; };
    const live = A.H.Play && A.cur.id ? A.H.Play.get(A.cur.id) : null;
    const atk = d.attacks;
    return areaBox(A, c, d, by, AREAS[1], [
      el('div', { class: 'cx-vitals' },
        el('div', {}, el('span', { class: 'k' }, 'Max HP'), el('span', { class: 'v' }, A.whyBtn('hp', String(live && live.max || d.hp), `Max HP ${live && live.max || d.hp}`, null, 'cx'))),
        el('div', {}, el('span', { class: 'k' }, 'Defence'), el('span', { class: 'v' }, A.whyBtn('def', `+${d.defence | 0}`, `Defence +${d.defence | 0}`, null, 'cx'))),
        el('div', {}, el('span', { class: 'k' }, 'Min hit'), el('span', { class: 'v' }, A.whyBtn('minhit', String(d.minHit || 0), `Min hit ${d.minHit || 0}`, null, 'cx'))),
        el('div', {}, el('span', { class: 'k' }, 'Armour temp HP'), el('span', { class: 'v' }, String(d.armourThp || 0))),
        el('div', {}, el('span', { class: 'k' }, 'Hit die'), el('span', { class: 'v' }, A.bestDie(d) || '—'))),
      A.whyPanel(c, d, ['hp', 'def', 'minhit'], 'cx'),
      el('h3', { class: 'cc-h3' }, 'Stats'), st(A.BASE_STATS),
      el('h3', { class: 'cc-h3' }, 'Combat stats'), st(A.COMBAT_STATS),
      A.whyPanel(c, d, ['stat:'], 'cx'),
      el('p', { class: 'hint' }, 'Roll-under: lower is better. Tap a number to see where it comes from.'),
      el('h3', { class: 'cc-h3' }, 'Attacks'),
      atk.length ? el('div', { class: 'cx-atks', role: 'table', 'aria-label': 'Attacks' },
        el('div', { class: 'cx-atk head', role: 'row' }, ...['Attack', 'Hits on', 'Damage', 'Notes'].map(t => el('span', { role: 'columnheader' }, t))),
        ...atk.map((a, i) => el('div', { class: 'cx-atk' + (a.untrained ? ' untrained' : ''), role: 'row' },
          el('span', { role: 'cell', class: 'nm' }, a.name.trim() || 'Attack'),
          el('span', { role: 'cell' }, A.whyBtn('atk:' + i, `${a.stat} ${sv(a.stat)}`, `${a.name.trim() || 'Attack'}: hits on ${a.stat} ${sv(a.stat)}`, null, 'cx'), a.untrained ? el('span', { class: 'cx-warn' }, ' disadvantage') : null),
          el('span', { role: 'cell', class: 'dmg' }, a.dice ? A.whyBtn('atk:' + i, a.dice, `${a.name.trim() || 'Attack'}: damage ${a.dice}`, null, 'cx') : '—'),
          el('span', { role: 'cell', class: 'nt' }, a.notes || ''))))
        : el('p', { class: 'hint' }, 'No attacks yet. Put on a weapon under Gear, or add a spell or unarmed strike.'),
      A.whyPanel(c, d, ['atk:'], 'cx'),
      A.canPlay() ? el('div', { class: 'cx-row' }, el('button', { class: 'btn small', onclick: () => { A.mode = 'play'; A.render(); A.toTop(); } }, 'Roll these in Play')) : null,
    ]);
  }

  /* Abilities and spells: everything the character can do, findable */
  function abilities(A, c, d, by) {
    const { el, plain, norm } = A;
    const sd = A.sheetData(c);
    const blocks = sd.blocks.filter(b => !NOT_ABILITIES.test(b.h) && ((b.items && b.items.length) || (b.spells && b.spells.length) || (b.pairs && b.pairs.length)));
    const total = blocks.reduce((a, b) => a + (b.items || b.spells || b.pairs).length, 0);
    const filter = e => {
      S.find = e.target.value; const q = norm(S.find.trim());
      const box = e.target.closest('.cx-area');
      box.querySelectorAll('.cx-ab').forEach(r => { r.hidden = !!q && !norm(r.textContent).includes(q); });
      box.querySelectorAll('.cx-abg').forEach(g => { const any = [...g.querySelectorAll('.cx-ab')].some(r => !r.hidden); g.hidden = !any; if (q && any) g.open = true; });
    };
    const q = norm(S.find.trim());
    const row = (name, text, sub) => el('p', { class: 'cx-ab' + (sub ? ' sub' : ''), hidden: q && !norm(`${name} ${text}`).includes(q) ? true : null }, name ? el('strong', {}, text ? name + '. ' : name) : null, text);
    const groups = blocks.map(b => {
      const rows = b.items ? b.items.filter(it => it.name || it.text).map(it => row(it.name + (it.locked ? '' : ''), it.text, it.sub))
        : b.spells ? b.spells.map(sp => row(`${sp.name} (T${sp.tier}${sp.dice ? ', ' + sp.dice : ''})`, plain(sp.desc)))
          : b.pairs.map(([k, v]) => row(k, v));
      return el('details', { class: 'cx-abg', open: rows.length <= 8 || !!q || null }, el('summary', {}, b.h, el('span', { class: 'n' }, ` ${rows.length}`)), ...rows);
    });
    return areaBox(A, c, d, by, AREAS[2], [
      total >= 5 ? el('input', { type: 'search', class: 'cx-find', placeholder: 'Find an ability, feat or spell…', 'aria-label': 'Find an ability, feat or spell', value: S.find, oninput: filter }) : null,
      groups.length ? el('div', { class: 'cx-abgs' }, ...groups) : el('p', { class: 'hint' }, 'No abilities or spells yet. Choose a race and a class, then spend SP on your class’s benefits.'),
    ]);
  }

  /* Gear: worn and held, in the pack, and what each change would do */
  const better = { hp: 1, defence: 1, minHit: 1, armourThp: 1 };
  function deltas(A, d, d2) {
    if (!d2) return [];
    const out = [];
    const add = (k, label, a, b, fmt, up) => { if (a !== b) out.push({ k, label, a: fmt ? fmt(a) : String(a), b: fmt ? fmt(b) : String(b), good: up ? b > a : b < a }); };
    add('defence', 'Defence', d.defence | 0, d2.defence | 0, v => `+${v}`, true);
    add('minHit', 'Min hit', d.minHit | 0, d2.minHit | 0, null, true);
    add('armourThp', 'Armour temp HP', d.armourThp | 0, d2.armourThp | 0, null, true);
    add('hp', 'Max HP', d.hp | 0, d2.hp | 0, null, true);
    add('imp', 'I.M.P. used', d.impUsed | 0, d2.impUsed | 0, null, false);
    for (const s of d.stats) { const t = d2.stats.find(x => x.k === s.k); if (t && s.final != null && t.final !== s.final) add('st' + s.k, s.k, s.final, t.final, null, false); }
    const sig = a => `${a.name}|${a.dice}`;
    const was = new Set(d.attacks.map(sig)), now = new Set(d2.attacks.map(sig));
    for (const a of d2.attacks) if (!was.has(sig(a))) out.push({ k: 'atk+', label: 'Attack', a: '', b: `${a.name} ${a.dice || ''}`.trim(), good: true, add: true });
    for (const a of d.attacks) if (!now.has(sig(a))) out.push({ k: 'atk-', label: 'Attack', a: `${a.name} ${a.dice || ''}`.trim(), b: '', good: false, gone: true });
    return out;
  }
  function deltaEl(A, list, none) {
    const { el } = A;
    if (!list.length) return el('p', { class: 'cx-delta none' }, none || 'No change to your numbers.');
    return el('ul', { class: 'cx-delta' }, ...list.map(x => el('li', { class: x.good ? 'up' : 'down' },
      x.add ? [el('span', { class: 'k' }, 'New attack'), ' ', el('strong', {}, x.b)]
        : x.gone ? [el('span', { class: 'k' }, 'Loses attack'), ' ', el('s', {}, x.a)]
          : [el('span', { class: 'k' }, x.label), ' ', x.a, el('span', { 'aria-hidden': 'true' }, ' → '), el('span', { class: 'sr-only' }, ' becomes '), el('strong', {}, x.b)])));
  }
  async function gearChange(A, fn, what) {
    const wasClean = A.cur.id && !A.cur.dirty;
    fn(A.cur.data); A.changed();
    S.note = what;
    // a quick change on an otherwise saved character saves itself, as it would at the table
    if (wasClean && A.user()) await A.save(); else A.render();
  }
  function gear(A, c, d, by) {
    const { el } = A;
    const ed = editable(A);
    const Lg = A.H.Legend;
    const legCtx = { ch: A.cur.id, canEdit: !!(ed && A.cur.id), imp: d.imp, fx: d.legend };
    const items = c.items.filter(it => it.name.trim());
    const enchLine = it => (A.cur && A.cur.id && window.hbEnchant ? window.hbEnchant.textFor(A.cur.id, it) : '');   // enchant.js
    const slotOf = it => { const g = A.gearOf(it); return g && g.kind === 'armour' ? g.slot : g && g.kind === 'weapon' ? 'hand' : null; };
    // things that are neither gear nor legendary (rope, rations) sit in a plain list under the cards
    const isGear = it => { const g = A.gearOf(it); return !!it.leg || !!(g && g.kind !== 'ammo'); };
    const worn = items.filter(it => it.on && isGear(it)), pack = items.filter(it => !it.on && isGear(it)), other = items.filter(it => !isGear(it));
    const toggle = (it, on, also) => cc => { const was = [it.on, also ? also.on : null]; it.on = on; if (also) also.on = !on; return () => { it.on = was[0]; if (also) also.on = was[1]; }; };
    const card = (it, i) => {
      const g = A.gearOf(it), line = A.gearLine(g, it), slot = slotOf(it), fight = g && g.kind !== 'ammo';
      const leg = it.leg && Lg ? Lg.itemOf(it.leg) : null;
      // the same place already taken: offer a swap
      const rival = !it.on && g && g.kind === 'armour' ? worn.find(x => x !== it && slotOf(x) === slot) : null;
      let act = null, prev = null;
      if (ed && fight) {
        if (it.on) { prev = deltas(A, d, A.preview(toggle(it, false))); act = el('button', { class: 'btn small', onclick: () => gearChange(A, () => { it.on = false; }, `Took off ${it.name}.`) }, slot === 'hand' ? 'Put away' : 'Take off'); }
        else if (rival) { prev = deltas(A, d, A.preview(toggle(it, true, rival))); act = el('button', { class: 'btn small primary', onclick: () => gearChange(A, () => { it.on = true; rival.on = false; }, `Swapped ${rival.name} for ${it.name}.`) }, `Swap for ${rival.name}`); }
        else { prev = deltas(A, d, A.preview(toggle(it, true))); act = el('button', { class: 'btn small primary', onclick: () => gearChange(A, () => { it.on = true; }, `Equipped ${it.name}.`) }, slot === 'hand' ? 'Hold it' : 'Put on'); }
      } else if (ed && !fight && it.leg) {
        act = el('button', { class: 'btn small', onclick: () => gearChange(A, () => { it.on = !it.on; }, `${it.on ? 'Stowed' : 'Equipped'} ${it.name}.`) }, it.on ? 'Stow' : 'Equip');
      }
      // binding a legendary item: what its powers would add
      let bindPrev = null;
      if (leg && !leg.bound && ed && it.on) {
        const d2 = A.preview(() => { leg.bound = true; return () => { leg.bound = false; }; });
        bindPrev = deltas(A, d, d2);
      }
      const label = it.on ? (prev && prev.length ? 'Taking it off' : null) : rival ? `Instead of ${rival.name}` : prev ? 'Putting it on' : null;
      return el('article', { class: 'cx-item' + (it.on ? ' on' : '') + (leg ? ' leg' : ''), 'aria-label': it.name },
        el('div', { class: 'cx-item-top' },
          el('div', { class: 'cx-item-name' }, el('strong', {}, it.name), it.qty > 1 ? el('span', { class: 'qty' }, ` × ${it.qty}`) : null,
            slot && A.SLOT_LABEL[slot] ? el('span', { class: 'cx-slot' }, A.SLOT_LABEL[slot]) : slot === 'hand' ? el('span', { class: 'cx-slot' }, 'Weapon') : null),
          act),
        line ? el('p', { class: 'cx-item-line' }, line) : null,
        it.notes ? el('p', { class: 'cx-item-line' }, it.notes) : null,
        enchLine(it) ? el('p', { class: 'cx-item-line en-badge' }, enchLine(it)) : null,
        it.leg && Lg ? el('div', { class: 'cx-item-leg' }, Lg.invBadge(it, legCtx),
          el('button', { class: 'mini', 'aria-expanded': String(S.card === it.leg), onclick: () => { S.card = S.card === it.leg ? '' : it.leg; A.render(); } }, S.card === it.leg ? 'Hide its card' : 'Its card')) : null,
        label && prev ? el('div', { class: 'cx-item-prev' }, el('span', { class: 'cx-prev-k' }, label), deltaEl(A, prev)) : null,
        bindPrev ? el('div', { class: 'cx-item-prev' }, el('span', { class: 'cx-prev-k' }, `Binding it (${leg.data.imp} I.M.P.)`), deltaEl(A, bindPrev, 'Its powers work at the table; no change to the numbers on the sheet.')) : null,
        it.leg && S.card === it.leg && Lg ? Lg.invCard(it, legCtx) : null);
    };
    const impBar = d.imp || d.impUsed ? el('div', { class: 'cx-imp' + (d.impUsed > d.imp ? ' over' : '') },
      el('span', { class: 'k' }, el('abbr', { title: 'Innate Magical Potential: how many magic items you can bind to' }, 'I.M.P.')),
      el('span', { class: 'cx-imp-bar', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': String(Math.max(d.imp, d.impUsed)), 'aria-valuenow': String(d.impUsed), 'aria-label': `I.M.P. used: ${d.impUsed} of ${d.imp}` },
        ...Array.from({ length: Math.max(d.imp, d.impUsed) }, (_, i) => el('span', { class: i < d.impUsed ? (i >= d.imp ? 'x' : 'f') : '' }))),
      el('span', { class: 'v' }, `${d.impUsed} of ${d.imp} used`, d.impUsed > d.imp ? ' · unbind something' : '')) : null;
    return areaBox(A, c, d, by, AREAS[3], [
      el('div', { class: 'cx-gearsum' },
        el('span', {}, el('span', { class: 'k' }, 'Defence'), ` +${d.defence | 0}`),
        el('span', {}, el('span', { class: 'k' }, 'Min hit'), ` ${d.minHit | 0}`),
        el('span', {}, el('span', { class: 'k' }, 'Armour temp HP'), ` ${d.armourThp | 0}`),
        impBar),
      S.note ? el('p', { class: 'notes-msg ok cx-gearnote', role: 'status' }, S.note) : null,
      d.gear.ignored.length ? el('ul', { class: 'cc-ignored' }, ...d.gear.ignored.map(t => el('li', {}, t))) : null,
      el('h3', { class: 'cc-h3' }, `Worn and held · ${worn.length}`),
      worn.length ? el('div', { class: 'cx-items' }, ...worn.map(card)) : el('p', { class: 'hint' }, 'Nothing equipped.'),
      el('h3', { class: 'cc-h3' }, `In the pack · ${pack.length}`),
      pack.length ? el('div', { class: 'cx-items' }, ...pack.map(card)) : el('p', { class: 'hint' }, 'No spare weapons or armour.'),
      other.length ? [el('h3', { class: 'cc-h3' }, `Everything else · ${other.length}`),
        el('ul', { class: 'cx-other' }, ...other.map(it => el('li', {}, el('span', {}, it.name), it.qty > 1 ? el('span', { class: 'qty' }, `× ${it.qty}`) : null, it.notes ? el('span', { class: 'nt' }, it.notes) : null, enchLine(it) ? el('span', { class: 'nt en-badge' }, enchLine(it)) : null)))] : null,
    ]);
  }

  /* Story and notes: written straight onto the page */
  function story(A, c, d, by) {
    const { el } = A;
    const ed = editable(A);
    const live = A.editSections(d);
    return areaBox(A, c, d, by, AREAS[4], [
      el('div', { class: 'cx-story' },
        el('label', { class: 'cx-field' }, el('span', { class: 'k' }, 'Background'),
          ed ? A.area('background', 4, 'Where they come from, who they were before the adventure…') : el('p', {}, c.background || '—')),
        el('label', { class: 'cx-field' }, el('span', { class: 'k' }, 'Notes'),
          ed ? A.area('notes', 4, 'Personality, goals, allies, anything else') : el('p', {}, c.notes || '—'))),
      live.includes('From the DM') && !S.open.has('From the DM') ? el('div', { class: 'cx-fromdm' }, el('h3', { class: 'cc-h3' }, 'From the DM'), ...[].concat(A.SECTION_FNS['From the DM'](c, d)).filter(Boolean)) : null,
      A.rollRecord(c),
    ], { buttons: ['Notes'] });
  }

  /* ---------- the page ---------- */
  function areaChips(A, by) {
    const { el } = A;
    return el('nav', { class: 'cx-chips', 'aria-label': 'Parts of the character' },
      ...AREAS.map(a => el('button', { type: 'button', class: 'chip', onclick: () => toArea(A, a.id) }, a.title, (by[a.id] || []).length ? el('span', { class: 'cx-count' }, String(by[a.id].length)) : null)));
  }
  function body(A, c, d) {
    reset(A);
    if (A.mode === 'levelup') { if (A.lvlup) return levelUp(A, c, d); A.mode = 'sheet'; }
    if (A.mode === 'guide') return guide(A, c, d);
    const { by } = counts(A, c, d);
    return [A.dmGiveBox(c, d), A.retireBox(), A.handOverBox(), areaChips(A, by),
      el2(A, 'div', { class: 'cx-page' }, overview(A, c, d, by), combat(A, c, d, by), abilities(A, c, d, by), gear(A, c, d, by), story(A, c, d, by))];
  }
  const el2 = (A, ...a) => A.el(...a);

  /* ---------- a new character: the builder's own guide steps, one at a time, with the numbers beside them ---------- */
  function guideGo(A, c, j) {
    c.guide.step = j; c.guide.seen = Math.max(Number(c.guide.seen) || 0, j);
    A.changed(); A.render(); scrollTo(A, 'cx-guide');
  }
  function guideFinish(A, c) {
    c.guide.done = true; A.mode = 'sheet'; A.changed(); A.render(); A.toTop();
  }
  function guideNav(A, c, d) {
    const { el } = A;
    const steps = A.guideSteps(c, d), i = Math.min(c.guide.step, steps.length - 1), T = A.todos(c, d);
    return steps.map((s, j) => {
      const n = T.filter(t => s.secs.includes(t.sec)).length;
      const done = j <= (Number(c.guide.seen) || 0) && !n;
      return el('button', { type: 'button', class: 'cx-railbtn' + (j === i ? ' cur' : ''), 'aria-current': j === i ? 'step' : null, onclick: () => guideGo(A, c, j),
        'aria-label': `Step ${j + 1}: ${s.title}${done ? ', done' : n && j <= (Number(c.guide.seen) || 0) ? `, ${n} to do` : ''}` },
        el('span', { class: 'cx-railt' }, `${j + 1}. ${s.title}`),
        done ? el('span', { class: 'cx-ok', 'aria-hidden': 'true' }, '✓') : n && j <= (Number(c.guide.seen) || 0) ? el('span', { class: 'cx-count', 'aria-hidden': 'true' }, String(n)) : el('span', { 'aria-hidden': 'true' }));
    });
  }
  function guide(A, c, d) {
    const { el } = A;
    const steps = A.guideSteps(c, d);
    const i = Math.min(c.guide.step, steps.length - 1), st = steps[i];
    const T = A.todos(c, d), left = T.filter(t => st.secs.includes(t.sec));
    const seen = Number(c.guide.seen) || 0;
    const row = (k, v, sub) => el('div', { class: 'cx-num' }, el('span', { class: 'k' }, k), el('span', { class: 'v' }, v, sub ? el('span', { class: 'sub' }, sub) : null));
    const ranks = d.skillRanks - d.skillsUsed;
    const rolled = d.stats.filter(x => x.final != null);
    const classes = d.slots.filter(x => x.cls).map(x => x.label).join(' / ');
    const numbers = el('aside', { class: 'cx-lu-nums', 'aria-label': 'Your numbers' },
      el('h3', { class: 'cc-h3' }, 'Your numbers'),
      row('Race', d.r ? (d.r2 ? `${d.r.name} / ${d.r2.name}` : d.r.name) : '—'),
      row('Class', classes || '—'),
      row('Level', String(d.L)), row('Max HP', String(d.hp | 0)), row('Defence', `+${d.defence | 0}`), row('Min hit', String(d.minHit | 0)),
      row('SP to spend', String(d.left | 0)), row('Skill ranks to spend', String(ranks | 0)),
      rolled.length ? row('Stats rolled', `${rolled.length} of ${d.stats.length}`) : null,
      rolled.length ? el('p', { class: 'hint' }, 'Stats are roll-under: lower is better.') : null);
    return [el('section', { class: 'cx-lu cx-guide', id: 'cx-guide', tabindex: '-1', 'aria-label': 'Make a new character' },
      el('div', { class: 'cx-lu-head' }, el('h2', {}, 'Make your character')),
      el('ol', { class: 'cx-steps', 'aria-label': 'Steps' }, ...steps.map((s, j) => {
        const n = T.filter(t => s.secs.includes(t.sec)).length;
        const done = j <= seen && !n && j !== i;
        return el('li', { class: (j === i ? 'cur' : '') + (done ? ' done' : '') },
          el('button', { type: 'button', 'aria-current': j === i ? 'step' : null, onclick: () => guideGo(A, c, j) },
            el('span', { class: 'n', 'aria-hidden': 'true' }, done ? '✓' : String(j + 1)), el('span', { class: 't' }, s.title)));
      })),
      el('div', { class: 'cx-lu-body' },
        el('div', { class: 'cx-lu-main' },
          el('h3', { class: 'cx-lu-title' }, `Step ${i + 1} of ${steps.length}: ${st.title}`),
          st.intro ? el('p', { class: 'cx-lu-lead' }, st.intro) : null,
          el('div', { class: 'cx-guide-secs' }, ...st.secs.map(t => A.section(t, A.SECTION_FNS[t](c, d)))),
          left.length ? el('p', { class: 'hint cx-guide-left' }, `Still to do here: ${left.map((t, k) => k ? t.text[0].toLowerCase() + t.text.slice(1) : t.text).join(', ')}. Skip it for now and it waits as a prompt on your character page.`) : null,
          el('div', { class: 'cx-lu-nav' },
            i > 0 ? el('button', { class: 'btn', onclick: () => guideGo(A, c, i - 1) }, '← Back') : el('span'),
            i < steps.length - 1
              ? el('button', { class: 'btn primary', onclick: () => guideGo(A, c, i + 1) }, left.length ? 'Skip for now →' : `Next: ${steps[i + 1].title} →`)
              : el('button', { class: 'btn primary', onclick: () => guideFinish(A, c) }, 'Finish and open the character page'))),
        numbers))];
  }

  /* ---------- levelling up: one choice at a time ---------- */
  function levelUp(A, c, d) {
    const { el } = A;
    const P = A.levelUpParts(c, d), N = P.N;
    const before = A.derivedOf(A.cur.id, A.lvlup.snap).d;
    const steps = [{ key: 'gain', title: 'What you gain', done: true }, ...P.steps, { key: 'review', title: 'Review and finish', done: !P.todo.length }];
    S.step = Math.max(0, Math.min(S.step, steps.length - 1));
    const st = steps[S.step];
    const goStep = i => { S.step = i; A.render(); scrollTo(A, 'cc-levelup'); };
    const finish = async () => { S.step = 0; const id = A.cur.id; A.finishLevelUp(); if (id && A.user()) await A.save(); A.toTop(); };
    let main;
    if (st.key === 'gain') {
      main = [el('p', { class: 'cx-lu-lead' }, `Level ${N} gives you:`), el('ul', { class: 'cc-gains cx-gains big' }, ...A.levelGains(N).map(g => el('li', {}, g))),
        A.planStep(c, N),
        P.steps.length ? el('p', { class: 'hint' }, `${A.pl(P.steps.length, 'choice')} to make: ${P.steps.map(s => s.title.replace(/ ·.*$/, '').toLowerCase()).join(', ')}. Your numbers update as you go.`) : el('p', { class: 'hint' }, 'Nothing to choose this level.')];
    } else if (st.key === 'review') {
      main = [el('p', { class: 'cx-lu-lead' }, P.todo.length ? `Nearly there. Still to choose: ${P.todo.join(', ')}.` : `All of level ${N} is chosen.`),
        el('ul', { class: 'cx-lu-check' }, ...P.steps.map((s, i) => el('li', { class: s.done ? 'done' : '' },
          el('span', { class: 'mk', 'aria-hidden': 'true' }, s.done ? '✓' : '○'), s.title.replace(/ ·.*$/, ''),
          s.done ? null : el('button', { class: 'linkbtn', onclick: () => goStep(i + 1) }, 'Choose now')))),
        P.todo.length ? el('p', { class: 'hint' }, 'You can finish now: anything left shows as a prompt on your character page.') : null];
    } else if (st.key === 'sp') {
      main = [st.body.find(x => x && x.tagName === 'LABEL') || null, el('p', { class: 'hint' }, `${d.left} SP to spend. Buy class-wide benefits first, then abilities, feats or spell tiers.`),
        el('div', { class: 'cx-lu-embed' }, ...[].concat(A.SECTION_FNS['Subclass points'](c, d)).filter(Boolean))];
    } else main = st.body;
    const cmp = deltas(A, before, d).filter(x => x.k !== 'imp');
    const row = (k, a, b, up) => el('div', { class: 'cx-num' + (a !== b ? (up ? (b > a ? ' up' : ' down') : (b < a ? ' up' : ' down')) : '') },
      el('span', { class: 'k' }, k), el('span', { class: 'v' }, a !== b ? [String(a), el('span', { 'aria-hidden': 'true' }, ' → '), el('span', { class: 'sr-only' }, ' becomes '), el('strong', {}, String(b))] : String(b)));
    const ranks = x => x.skillRanks - x.skillsUsed;
    const statRows = cmp.filter(x => /^st/.test(x.k)).map(x => row(x.label, +x.a, +x.b, false));
    const numbers = el('aside', { class: 'cx-lu-nums', 'aria-label': 'Your numbers' },
      el('h3', { class: 'cc-h3' }, 'Your numbers'),
      row('Level', before.L, d.L, true), row('Renown', before.R, d.R, true), row('Max HP', before.hp, d.hp, true),
      row('SP to spend', before.left, d.left, true), row('Skill ranks to spend', ranks(before), ranks(d), true),
      ...statRows,
      statRows.length ? el('p', { class: 'hint' }, 'Stats are roll-under: lower is better.') : null);
    return [el('section', { class: 'cx-lu', id: 'cc-levelup', tabindex: '-1', 'aria-label': `Level up to ${N}` },
      el('div', { class: 'cx-lu-head' }, el('h2', {}, `Level up to ${N}`),
        el('button', { class: 'btn small ghost', onclick: () => { S.step = 0; A.cancelLevelUp(); } }, 'Cancel level-up')),
      el('ol', { class: 'cx-steps', 'aria-label': 'Steps' }, ...steps.map((s, i) => el('li', { class: (i === S.step ? 'cur' : '') + (s.done && i !== S.step ? ' done' : '') },
        el('button', { type: 'button', 'aria-current': i === S.step ? 'step' : null, onclick: () => goStep(i) },
          el('span', { class: 'n', 'aria-hidden': 'true' }, s.done && i !== S.step && i > 0 ? '✓' : String(i + 1)), el('span', { class: 't' }, s.title.replace(/ ·.*$/, '')))))),
      el('div', { class: 'cx-lu-body' },
        el('div', { class: 'cx-lu-main' },
          el('h3', { class: 'cx-lu-title' }, st.title),
          ...[].concat(main).filter(Boolean),
          el('div', { class: 'cx-lu-nav' },
            S.step > 0 ? el('button', { class: 'btn', onclick: () => goStep(S.step - 1) }, '← Back') : el('span'),
            S.step < steps.length - 1 ? el('button', { class: 'btn primary', onclick: () => goStep(S.step + 1) }, st.key !== 'gain' && st.key !== 'review' && !st.done ? 'Skip for now →' : `Next: ${steps[S.step + 1].title.replace(/ ·.*$/, '')} →`)
              : el('button', { class: 'btn primary', onclick: finish }, A.cur.id && A.user() ? `Finish level ${N} and save` : `Finish level ${N}`))),
        numbers))];
  }

  /* ---------- the DM's party view: Compare everyone (#tab=chars&char=party), opened from the Characters list, Tonight's
     party card and the search box ---------- */
  function partyButton(A) {
    return A.el('button', { class: 'btn small cx-partybtn', onclick: () => A.go({ char: 'party' }, true) }, 'Compare everyone');
  }
  const partyAsked = new Set();
  let partyLoading = false;
  function party(A, pane) {
    const { el } = A;
    document.title = 'Compare everyone · Player’s Handbook';
    if (!A.list) {
      // once per wait: the list can be empty-handed before sign-in has finished, and must not ask again on every draw
      if (A.user() && !partyLoading) { partyLoading = true; A.refreshList().then(() => { partyLoading = false; if (A.list) A.render(); }, () => { partyLoading = false; }); }
      pane.replaceChildren(el('div', { class: 'empty' }, A.user() ? 'Loading characters…' : 'Sign in to see the party.')); return true;
    }
    const rows = A.list.filter(r => r.campaign_id || r.owner_id !== (A.user() || {}).id);
    const ids = rows.map(r => r.id).filter(id => !partyAsked.has(id));
    if (ids.length && A.H.Play) { ids.forEach(id => partyAsked.add(id)); A.H.Play.load(ids); }
    const chars = rows.map(r => { try { const { c, d } = A.derivedOf(r.id, r.data); return { r, c, d, live: (A.H.Play && A.H.Play.get(r.id)) || {} }; } catch (e) { return null; } }).filter(Boolean);
    const head = el('div', { class: 'cx-party-head' },
      el('button', { class: 'back', onclick: () => A.go({ char: '' }, true) }, '← All characters'),
      el('h1', { class: 'd-title' }, 'Compare everyone'),
      el('p', { class: 'cc-subtitle' }, `${A.pl(chars.length, 'character')} side by side: live HP from the table, defences, stats and what each still has to choose.`));
    if (!chars.length) { pane.replaceChildren(head, el('p', { class: 'd-note' }, 'No characters in a campaign yet.')); return true; }
    const sv = (d, k) => { const s = d.stats.find(x => x.k === k); return s && s.final != null ? String(s.final) : '—'; };
    const hp = x => { const max = x.live.max || x.d.hp, now = x.live.hp == null ? max : x.live.hp; return { now, max, pct: max ? Math.max(0, Math.min(100, Math.round(100 * now / max))) : 0 }; };
    const face = x => A.H.Portraits ? A.H.Portraits.face(x.r.id, x.r.name, 'sm') : el('span', { class: 'hm-seal cc-seal', 'aria-hidden': 'true' }, (x.r.name || '?').charAt(0));
    const stl = ((A.H.statuses && A.H.statuses()) || {}).statuses || [];
    const statuses = x => Object.entries(x.live.statuses || {}).filter(([, n]) => n > 0).map(([id, n]) => ((stl.find(s0 => s0.id === id) || {}).name || id) + (n > 1 ? ` ×${n}` : ''));
    const lines = [
      ['Player', x => A.nameOf(x.r.owner_id)],
      ['Race and class', x => A.summaryOf(x.c).replace(/ · Level \d+$/, '')],
      ['Level', x => `${x.d.L} · Renown ${x.d.R}`],
      ['HP', x => { const h = hp(x); return el('span', { class: 'cx-hp' }, el('span', { class: 'cx-hpbar', 'aria-hidden': 'true' }, el('span', { style: `width:${h.pct}%`, class: h.pct <= 25 ? 'low' : '' })), `${h.now} / ${h.max}`, x.live.temp ? ` (+${x.live.temp})` : ''); }],
      ['Statuses', x => statuses(x).length ? statuses(x).join(', ') : '—'],
      ['Defence', x => `+${x.d.defence | 0}`], ['Min hit', x => String(x.d.minHit | 0)], ['Armour temp HP', x => String(x.d.armourThp | 0)],
      ...A.BASE_STATS.map(k => [k, x => sv(x.d, k)]),
      ...A.COMBAT_STATS.map(k => [k, x => sv(x.d, k)]),
      ['Attacks', x => x.d.attacks.length ? x.d.attacks.map(a => `${a.name || 'Attack'} ${a.dice || ''}`.trim()).join(', ') : '—'],
      ['Languages', x => A.langsOf(x.c, x.d) || '—'],
      ['I.M.P.', x => `${x.d.impUsed} of ${x.d.imp}`],
      ['Still to choose', x => { const n = A.todos(x.c, x.d).length; return n ? el('span', { class: 'cx-count' }, String(n)) : '✓'; }],
    ];
    const table = el('div', { class: 'cx-party-wrap', tabindex: '0', role: 'region', 'aria-label': 'The party side by side' },
      el('table', { class: 'cx-party' },
        el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, el('span', { class: 'sr-only' }, 'What')),
          ...chars.map(x => el('th', { scope: 'col' }, el('div', { class: 'cx-pc' }, face(x), el('span', {}, x.r.name)),
            el('div', { class: 'cx-pc-btns' }, el('button', { class: 'mini', onclick: () => A.go({ char: x.r.id }, true) }, 'Open'),
              A.H.Play ? el('button', { class: 'mini', onclick: () => A.openPlay(x.r.id) }, 'Play') : null))))),
        el('tbody', {}, ...lines.map(([k, f]) => el('tr', { class: /^(STR|Melee)$/.test(k) ? 'gap' : '' }, el('th', { scope: 'row' }, k), ...chars.map(x => el('td', {}, f(x))))))));
    pane.replaceChildren(head, table);
    return true;
  }

  window.HandbookCharUX = { modeBar, rail, phoneBar, body, party, partyButton };
})();
