/* The handbook as a printed book. Print the handbook (in the footer) lays the chosen chapters out as pages in a new
   tab, with a cover, contents, page numbers, running heads and an index, using Paged.js (vendor/paged.polyfill.min.js,
   MIT). From there the browser's Print saves it as a PDF. It's built from what the site shows, so edits made on the
   site (Edit content) are in it too. */
window.HandbookBook = function (H) {
  'use strict';
  const { el, md, DB } = H;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PARTS = [
    ['rules', 'Rules', 'Every chapter of the rules: core rules, levelling, soft skills and the rest'],
    ['races', 'Races', 'Every race, with the Prime variants after them'],
    ['classes', 'Classes and subclasses', 'Each class, then its paths and subclasses'],
    ['spells', 'Spells', 'Every spell, by school and tier (the longest part)'],
    ['gods', 'Gods', 'The pantheon'],
    ['index', 'Index', 'Everything above, A to Z, with page numbers'],
  ];
  const O = { parts: new Set(['rules', 'races', 'classes', 'gods', 'index']), paper: 'A4', msg: '' };
  let n = 0;
  const id = () => 'b' + (++n);

  function build() {
    n = 0;
    const chapters = [], index = [];
    const entry = (name, kind, anchor) => index.push({ name, kind, anchor });
    const sec = (title, inner) => { const a = id(); chapters.push({ title, a }); return `<section class="chapter"><h1 class="ch" id="${a}">${esc(title)}</h1>${inner}</section>`; };
    const stat = (k, v) => v ? `<span class="st"><b>${esc(k)}</b> ${esc(v)}</span>` : '';
    let html = '';
    if (O.parts.has('rules')) {
      const byCh = new Map();
      for (const d of DB.docs.adv || []) { if (!byCh.has(d.chapter)) byCh.set(d.chapter, []); byCh.get(d.chapter).push(d); }
      for (const [ch, list] of byCh) {
        if (/^introduction$/i.test(ch) && !list.some(x => x.body)) continue;
        html += sec(ch, list.map(d => { const a = id(); if (d.name !== d.chapter) entry(d.name, 'Rules', a); return `<article class="ent" id="${a}">${d.name !== d.chapter ? `<h2>${esc(d.name)}</h2>` : ''}<div class="prose">${md(d.body)}</div></article>`; }).join(''));
      }
    }
    if (O.parts.has('races')) {
      const races = DB.items.filter(i => i.type === 'race');
      const groups = [...new Set(races.map(r => r.group))];
      for (const g of groups) {
        const intro = DB.raceIntros[g] ? `<div class="prose intro">${md(DB.raceIntros[g])}</div>` : '';
        html += sec(g, intro + races.filter(r => r.group === g).map(r => {
          const a = id(); entry(r.name, 'Race', a);
          const m = r.meta || {};
          return `<article class="ent" id="${a}"><h2>${esc(r.name)}</h2><p class="stats">${stat('HP', m.hp)}${stat('I.M.P.', m.imp)}${stat('Languages', m.languages)}${stat('Sees in the dark', m.darksight)}${stat('Base race', m.base)}</p><div class="prose">${md(r.body)}</div></article>`;
        }).join(''));
      }
    }
    if (O.parts.has('classes')) {
      const classes = DB.items.filter(i => i.type === 'class');
      html += sec('Classes', classes.map(c => {
        const a = id(); entry(c.name, 'Class', a);
        const m = c.meta || {};
        const groups = DB.subGroups.filter(g => g.className === c.name);
        const subs = groups.map(g => `<div class="paths">${groups.length > 1 || g.title !== c.name ? `<h3 class="path">${esc(g.title)}</h3>` : ''}${g.intro ? `<div class="prose">${md(g.intro)}</div>` : ''}${g.items.filter(s => !s.upcoming).map(s => {
          const b = id(); entry(s.name, `Subclass · ${g.title}`, b);
          return `<article class="sub" id="${b}"><h4>${esc(s.name)}${s.sixth ? ' <span class="tag">Sixth</span>' : ''}</h4><div class="prose">${md(s.body)}</div></article>`;
        }).join('')}</div>`).join('');
        return `<article class="ent cls" id="${a}"><h2>${esc(c.name)}</h2><p class="stats">${stat('Kind', c.category)}${stat('HP', m.hp)}${stat('Hit die', m['hit die'])}${stat('Defence', m.defence)}${stat('Weapons', m.weapons)}</p><div class="prose">${md(c.body)}</div>${subs}</article>`;
      }).join(''));
    }
    if (O.parts.has('spells')) {
      const spells = DB.items.filter(i => i.type === 'spell');
      for (const school of DB.schools) {
        const xs = spells.filter(s => s.school === school);
        if (!xs.length) continue;
        const tiers = [...new Set(xs.map(s => s.tier))].sort((p, q) => p - q);
        html += sec(school, `<div class="spells">${tiers.map(t => `<h3 class="tier">Tier ${t}</h3>${xs.filter(s => s.tier === t).map(s => {
          const a = id(); entry(s.name, `Spell · ${school}`, a);
          return `<p class="spell" id="${a}"><b>${esc(s.name)}</b>${s.dice ? ` <span class="dice">${esc(s.dice)}</span>` : ''}${s.conc ? ' <span class="tag">Conc.</span>' : ''} ${esc(s.desc)}${s.sources && s.sources.length ? ` <i>${esc(s.sources.join('; '))}</i>` : ''}</p>`;
        }).join('')}`).join('')}</div>`);
      }
    }
    if (O.parts.has('gods')) {
      const gods = DB.docs.god || [];
      if (gods.length) html += sec('Gods', gods.map(d => { const a = id(); if (d.name !== d.chapter) entry(d.name, 'God', a); return `<article class="ent" id="${a}">${d.name !== d.chapter ? `<h2>${esc(d.name)}</h2>` : ''}<div class="prose">${md(d.body)}</div></article>`; }).join(''));
    }
    let ix = '';
    if (O.parts.has('index') && index.length) {
      const a = id(); chapters.push({ title: 'Index', a });
      const sorted = index.slice().sort((p, q) => p.name.localeCompare(q.name, 'en', { sensitivity: 'base' }));
      let letter = '';
      ix = `<section class="chapter index"><h1 class="ch" id="${a}">Index</h1><div class="ix">${sorted.map(x => {
        const L = (x.name[0] || '#').toUpperCase(), head = L !== letter ? `<h3 class="ixl">${esc((letter = L))}</h3>` : '';
        return `${head}<p><a href="#${x.anchor}">${esc(x.name)}</a> <span class="k">${esc(x.kind)}</span></p>`;
      }).join('')}</div></section>`;
    }
    const day = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    const toc = `<nav class="toc"><h1>Contents</h1><ol>${chapters.map(c => `<li><a href="#${c.a}"><span>${esc(c.title)}</span></a></li>`).join('')}</ol></nav>`;
    const cover = `<section class="cover"><div class="seal">⚜</div><h1>Player’s Handbook</h1><p class="sub">${O.parts.size === PARTS.length ? 'The complete rules' : esc(PARTS.filter(p => O.parts.has(p[0]) && p[0] !== 'index').map(p => p[1]).join(' · '))}</p><p class="date">Printed ${esc(day)}</p></section>`;
    return cover + toc + html + ix;
  }

  function css(base) {
    const f = (fam, file, w, st) => `@font-face{font-family:'${fam}';src:url('${base}fonts/${file}') format('woff2');font-weight:${w};font-style:${st};}`;
    return f('EB Garamond', 'eb-garamond-latin-400-normal.woff2', 400, 'normal') + f('EB Garamond', 'eb-garamond-latin-400-italic.woff2', 400, 'italic')
      + f('EB Garamond', 'eb-garamond-latin-600-normal.woff2', 600, 'normal') + f('EB Garamond', 'eb-garamond-latin-600-italic.woff2', 600, 'italic')
      + f('Cinzel', 'cinzel-latin-700-normal.woff2', 700, 'normal') + f('Cinzel', 'cinzel-latin-600-normal.woff2', 600, 'normal') + `
@page { size: ${O.paper === 'Letter' ? 'letter' : 'A4'}; margin: 20mm 17mm 22mm;
  @top-center { content: string(chapter); font: 600 8pt 'Cinzel', serif; letter-spacing: .08em; color: #6b5233; }
  @bottom-center { content: counter(page); font: 9pt 'EB Garamond', serif; color: #3b2a17; } }
@page cover { margin: 0; @top-center { content: none; } @bottom-center { content: none; } }
@page toc { @top-center { content: none; } }
html { font: 10.5pt/1.42 'EB Garamond', Georgia, serif; color: #1e150c; }
body { margin: 0; }
.cover { page: cover; height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; background: #f3e7cc; border: 6mm double #7a4b2a; box-sizing: border-box; break-after: page; }
.cover h1 { font: 700 34pt 'Cinzel', serif; margin: .2em 0; letter-spacing: .04em; }
.cover .seal { font-size: 40pt; color: #8e2a1c; } .cover .sub { font-style: italic; font-size: 14pt; } .cover .date { margin-top: 3em; color: #5b4630; }
.toc { page: toc; break-after: page; } .toc h1, .ch { font: 700 20pt 'Cinzel', serif; margin: 0 0 .6em; color: #5a1e12; border-bottom: 1.5pt solid #b08d57; padding-bottom: .2em; }
.toc ol { list-style: none; padding: 0; } .toc li { margin: .25em 0; }
.toc a { display: flex; color: inherit; text-decoration: none; } .toc a span { flex: 1; border-bottom: 1pt dotted #9b8460; margin-right: .4em; }
.toc a::after { content: target-counter(attr(href), page); }
.chapter { break-before: page; } .ch { string-set: chapter content(text); }
h2 { font: 700 13pt 'Cinzel', serif; margin: 1.1em 0 .25em; color: #3d200f; break-after: avoid; }
h3 { font: 600 11pt 'Cinzel', serif; margin: .9em 0 .2em; break-after: avoid; } h4 { font: 600 11pt 'EB Garamond', serif; margin: .7em 0 .1em; break-after: avoid; }
.prose p { margin: .3em 0; text-align: justify; hyphens: auto; } .prose ul, .prose ol { margin: .3em 0 .3em 1.2em; padding: 0; }
.prose h3 { font-size: 10.5pt; } .prose table { border-collapse: collapse; font-size: 9pt; margin: .4em 0; } .prose td, .prose th { border: .5pt solid #b9a47e; padding: 1pt 4pt; }
.stats { margin: .1em 0 .4em; font-size: 9.5pt; } .st { margin-right: 1.1em; white-space: nowrap; } .st b { font-variant: small-caps; color: #6b3a1a; }
.ent { break-inside: auto; } .cls > h2 { font-size: 16pt; } .path { color: #5a1e12; border-top: .75pt solid #cbb48a; padding-top: .3em; }
.sub h4 { break-after: avoid; } .tag { font: 600 7pt 'Cinzel', serif; border: .5pt solid #8e2a1c; color: #8e2a1c; padding: 0 2pt; border-radius: 2pt; vertical-align: middle; }
.spells { column-count: 2; column-gap: 7mm; font-size: 9.5pt; } .tier { column-span: all; margin-top: .9em; color: #5a1e12; }
.spell { margin: 0 0 .35em; break-inside: avoid; text-align: left; } .spell .dice { font-style: italic; color: #6b3a1a; } .spell i { color: #5b4630; font-size: 8.5pt; }
.ix { column-count: 3; column-gap: 6mm; font-size: 8.5pt; line-height: 1.25; } .ix p { margin: 0 0 .15em; break-inside: avoid; }
.ix a { color: inherit; text-decoration: none; } .ix a::after { content: ', ' target-counter(attr(href), page); } .ix .k { color: #7a6548; font-style: italic; font-size: 7.5pt; }
.ixl { font: 700 11pt 'Cinzel', serif; margin: .5em 0 .1em; break-after: avoid; }
a { color: inherit; }
@media screen { body { background: #6d6253; } .pagedjs_pages { padding: 20px 0; } .pagedjs_page { background: #fff; margin: 0 auto 16px; box-shadow: 0 2px 10px rgba(0,0,0,.4); }
  #bk-bar { position: fixed; top: 10px; right: 12px; z-index: 9; display: flex; gap: 8px; align-items: center; font: 14px system-ui, sans-serif; background: #fff8e8; padding: 8px 12px; border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,.35); }
  #bk-bar button { font: 600 14px system-ui, sans-serif; padding: 6px 12px; border-radius: 6px; border: 1px solid #7a4b2a; background: #8e2a1c; color: #fff; cursor: pointer; } }
@media print { #bk-bar { display: none; } }`;
  }

  function open() {
    const w = window.open('', '_blank');
    if (!w) { O.msg = 'Your browser blocked the new tab. Allow pop-ups for this site, then try again.'; H.render(); return; }
    const base = location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '');
    const parts = PARTS.filter(p => O.parts.has(p[0])).length;
    w.document.open();
    w.document.write(`<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8"><title>Laying out the pages…</title><base href="${esc(base)}"><style>${css(base)}</style>
<script>window.PagedConfig = { auto: true, after: function (flow) { document.title = 'Player’s Handbook (print)'; var b = document.createElement('div'); b.id = 'bk-bar'; b.innerHTML = '<span>' + flow.total + ' pages. </span><button onclick="window.print()">Print or save as PDF</button>'; document.body.appendChild(b); } };<\/script>
<script src="${esc(base)}vendor/paged.polyfill.min.js"><\/script></head><body>${build()}</body></html>`);
    w.document.close();
    O.msg = `Opened ${parts} part${parts === 1 ? '' : 's'} in a new tab. When the pages are laid out, press Print there.`;
    H.render();
  }

  function page(box, meta) {
    meta.textContent = '';
    document.title = 'Print the handbook · Player’s Handbook';
    const count = { spells: DB.items.filter(i => i.type === 'spell').length, races: DB.items.filter(i => i.type === 'race').length };
    box.replaceChildren(el('div', { class: 'set-page bk-page' },
      el('h1', {}, 'Print the handbook'),
      el('p', {}, 'Lays the handbook out as a book in a new tab, with a cover, contents, page numbers and an index, ready to print or save as a PDF. It includes any changes the DM has made on the site.'),
      el('fieldset', { class: 'set-row' }, el('legend', {}, 'What to include'),
        ...PARTS.map(([k, t, help]) => el('label', { class: 'toggle bk-opt' }, el('input', { type: 'checkbox', checked: O.parts.has(k), onchange: e => { if (e.target.checked) O.parts.add(k); else O.parts.delete(k); } }),
          el('span', {}, t, el('span', { class: 'help' }, ` · ${k === 'spells' ? `${count.spells} spells` : k === 'races' ? `${count.races} races` : help}`))))),
      el('fieldset', { class: 'set-row' }, el('legend', {}, 'Paper'),
        el('div', { class: 'seg' }, ...['A4', 'Letter'].map(p => el('label', {}, el('input', { type: 'radio', name: 'bk-paper', checked: O.paper === p, onchange: () => { O.paper = p; } }), el('span', {}, p))))),
      el('div', { class: 'ed-btns' }, el('button', { class: 'btn primary', onclick: open }, 'Lay out the book')),
      el('p', { class: 'bs-fine' }, 'In the new tab, choose “Save as PDF” as the printer for a PDF. Chrome or Edge lay the pages out best. With every part ticked it runs to about 300 pages and takes a minute or two to lay out; the pages appear as they’re done.'),
      O.msg ? el('p', { class: 'set-status', role: 'status' }, O.msg) : null,
      // one-page printouts made from the same rules (refcard.js)
      H.refcard && H.refcard() ? el('section', { class: 'bk-cards' },
        el('h2', {}, 'Reference cards'),
        el('p', {}, 'One-page printouts of the rules you reach for at the table, made from the handbook as it is now.'),
        el('div', { class: 'ed-btns' },
          el('button', { class: 'btn', onclick: () => { if (!H.refcard().open('player')) { O.msg = 'Your browser blocked the new tab: allow pop-ups for this site and try again.'; H.render(); } } }, 'Player reference card'),
          el('button', { class: 'btn', onclick: () => { if (!H.refcard().open('dm')) { O.msg = 'Your browser blocked the new tab: allow pop-ups for this site and try again.'; H.render(); } } }, 'The DM screen')),
        el('p', { class: 'bs-fine' }, 'The player card is portrait, in three columns: rolls, attacks, your turn, dodging, dropping to 0 HP, resting and your chance on the d20. The DM screen is landscape, in four: initiative, ranges and cover, dodging, 0 HP, light, travel, resting, Renown, the odds and every status effect.')) : null));
  }
  return { page, _build: build, _opts: O };
};
