/* The class finder: five questions on how you like to play (where in a fight, simple or fiddly, magic or steel, your
   own glory or the party's, how you like to win) give three classes, each with why it fits, the subclasses within it
   that fit best, and a race or two that suit it (from the class's own guide in classes.md). It opens from the
   builder's Class section, which the new-character guide uses too, and can put the pick straight onto the character.
   The classes' tags are in content/finder.json; complexity comes from classes.md. Nothing is saved. */
window.HandbookFinder = function (H) {
  'use strict';
  const { el, DB } = H;
  const render = () => H.render && H.render();
  const slug = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  let F = null, loading = false, err = '';
  function load() {
    if (F || loading) return;
    loading = true;
    fetch('content/finder.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : Promise.reject(new Error('content/finder.json didn’t load')))).then(j => { F = j; loading = false; render(); }, e => { err = String(e.message || e); loading = false; render(); });
  }

  const A = {};   // answers: question id → value
  let step = 0, open = false;

  // words in a subclass's text that point at each answer
  const WORDS = {
    front: /\bmelee\b|battle line|front|charge|shield|toe to toe/gi, mid: /\bmove\b|mobile|dash|flank|strike and|hit and run|stealth|unseen/gi,
    range: /\brange|bow|arrow|bolt|distance|thrown|sling/gi, back: /\bspell|ritual|aura|allies within|from afar/gi,
    lone: /damage|kill|crit|double|extra die|finishing|execute/gi, support: /\bheal|ally|allies|protect|shield|inspire|boost|bless|aid\b|friendly/gi,
    hit: /damage|strike|crit|double|extra die|kill/gi, clever: /trap|control|stun|slow|root|illusion|trick|terrain|charm|confus|prone|bind/gi,
    tough: /\bHP\b|health|resist|armour|defence|regenerat|temporary|immune|death save/gi, friends: /companion|summon|mount|familiar|tame|beast|hound|clockwork/gi,
    magic: /\bspell|magic|arcane|mana|rune|ritual/gi,
  };
  const count = (txt, re) => (String(txt || '').match(re) || []).length;

  function scoreClass(cls, tag) {
    const cx = parseInt(cls.meta.complexity, 10) || 2;
    let s = 0; const why = [];
    if (A.pos) {
      if (tag.pos.includes(A.pos)) { s += 3; why.push({ front: 'fights in the thick of it', mid: 'darts in and out', range: 'fights from range', back: 'works from the back' }[A.pos]); }
      else if ((A.pos === 'front' && tag.pos.includes('mid')) || (A.pos === 'mid' && (tag.pos.includes('front') || tag.pos.includes('range'))) || (A.pos === 'range' && (tag.pos.includes('mid') || tag.pos.includes('back'))) || (A.pos === 'back' && tag.pos.includes('range'))) s += 1;
      else s -= 1;
    }
    if (A.cx) {
      const d = Math.abs(+A.cx - cx);
      if (!d) { s += 2; why.push({ 1: 'simple to play', 2: 'a few choices each turn', 3: 'plenty to master' }[cx]); } else if (d === 1) s += 0.5; else s -= 1.5;
    }
    if (A.mag != null && A.mag !== '') {
      const d = Math.abs(+A.mag - tag.magic);
      if (!d) { s += 2; why.push(['all steel and skill', 'a little magic with the steel', 'a caster through and through'][tag.magic]); } else if (d === 1) s += 0.5; else s -= 2;
    }
    if (A.team) {
      if (A.team === tag.team) { s += 2; why.push({ lone: 'made for big moments of its own', support: 'built to look after the party', either: 'good for itself and the party' }[tag.team]); }
      else if (A.team === 'either' || tag.team === 'either') s += 0.5; else s -= 1;
    }
    if (A.win && tag.win.includes(A.win)) { s += 2; why.push({ hit: 'hits hard', clever: 'wins with tricks and control', tough: 'tough and steady', friends: 'brings friends to the fight' }[A.win]); }
    return { s, why };
  }
  // the subclasses in the class that fit the answers best
  function subsOf(cls) {
    const groups = DB.subGroups.filter(g => g.className === cls.name);
    const subs = groups.flatMap(g => g.items.filter(x => !x.upcoming && !x.sixth).map(x => ({ x, g })));
    const keys = [A.pos, A.team === 'support' ? 'support' : A.team === 'lone' ? 'lone' : '', A.win, +A.mag === 2 ? 'magic' : ''].filter(k => k && WORDS[k]);
    return subs.map(o => ({ ...o, n: keys.reduce((a, k) => a + Math.min(4, count(o.x.body, WORDS[k])) * (k === A.win ? 1.5 : 1), 0) }))
      .sort((a, b) => b.n - a.n).slice(0, 2).filter(o => o.n > 0);
  }
  // races the class's guide says suit it: "**Races that suit it.** **Dwarf**, the most race HP…; **Orc**, …"
  function racesOf(cls) {
    const m = String(cls.body || '').match(/\*\*Races that suit it\.\*\*([^\n]+)/);
    if (!m) return [];
    return m[1].split(';').map(part => {
      const n = part.match(/\*\*([^*]+)\*\*\s*,?\s*(.*)$/);
      if (!n) return null;
      const r = DB.byId.get('race/' + slug(n[1]));
      return { name: n[1].trim(), why: n[2].replace(/\.\s*$/, '').trim(), id: r ? r.id : null };
    }).filter(Boolean).slice(0, 2);
  }
  function results() {
    if (!F) return [];
    return DB.items.filter(i => i.type === 'class' && F.classes[i.name]).map(cls => ({ cls, tag: F.classes[cls.name], ...scoreClass(cls, F.classes[cls.name]) }))
      .sort((a, b) => b.s - a.s || (parseInt(a.cls.meta.complexity, 10) || 2) - (parseInt(b.cls.meta.complexity, 10) || 2)).slice(0, 3);
  }

  const listWords = a => (a.length < 3 ? a.join(' and ') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  // o: { onClass(classId), onRace(raceId), raceSet (bool), go } (onClass/onRace only in the builder)
  function panel(o) {
    load();
    o = o || {};
    if (!open) return el('div', { class: 'fd-open' }, el('button', { type: 'button', class: 'btn small', onclick: () => { open = true; render(); } }, 'Not sure? Find a class for me'));
    const close = el('button', { type: 'button', class: 'mini', onclick: () => { open = false; render(); } }, 'Close');
    if (err) return el('section', { class: 'fd framed' }, el('p', { class: 'notes-msg' }, err), close);
    if (!F) return el('section', { class: 'fd framed' }, el('p', { class: 'bs-fine' }, 'Opening the class finder…'));
    const Q = F.questions;
    if (step < Q.length) {
      const q = Q[step];
      return el('section', { class: 'fd framed', 'aria-label': 'Find a class' },
        el('div', { class: 'fd-head' }, el('h3', { class: 'cc-h3' }, 'Find a class'), el('span', { class: 'bs-fine' }, `Question ${step + 1} of ${Q.length}`), close),
        el('fieldset', { class: 'fd-q' }, el('legend', {}, q.q),
          ...q.a.map(([v, t]) => el('button', { type: 'button', class: 'fd-a' + (String(A[q.id]) === v ? ' on' : ''), 'aria-pressed': String(String(A[q.id]) === v),
            onclick: () => { A[q.id] = v; step++; render(); requestAnimationFrame(() => { const b = document.querySelector('.fd-a, .fd-res'); if (b) b.focus(); }); } }, t))),
        el('div', { class: 'jr-btns' },
          step ? el('button', { type: 'button', class: 'mini', onclick: () => { step--; render(); } }, '← Back') : null,
          el('button', { type: 'button', class: 'mini', onclick: () => { delete A[q.id]; step++; render(); } }, 'No preference')));
    }
    const R = results();
    return el('section', { class: 'fd framed', 'aria-label': 'Classes that suit you' },
      el('div', { class: 'fd-head' }, el('h3', { class: 'cc-h3' }, 'Three classes that suit you'), close),
      el('ol', { class: 'fd-list' }, ...R.map((r, i) => {
        const subs = subsOf(r.cls), races = racesOf(r.cls);
        const cx = parseInt(r.cls.meta.complexity, 10);
        return el('li', { class: 'fd-res', tabindex: i ? null : '-1' },
          el('div', { class: 'fd-name' }, el('strong', {}, r.cls.name), el('span', { class: 'bs-fine' }, [r.cls.category, r.cls.meta.role, cx ? `complexity ${cx} of 3` : ''].filter(Boolean).join(' · '))),
          el('p', { class: 'fd-why' }, r.why.length ? `It ${listWords(r.why)}.` : 'A good all-round match.'),
          subs.length ? el('p', { class: 'fd-sub' }, el('span', { class: 'k' }, 'Subclasses to look at: '),
            ...subs.flatMap((sx, k) => [k ? ', ' : '', el('a', { href: `#tab=subclass&item=${encodeURIComponent(sx.x.id)}` }, sx.x.name), sx.g.title !== r.cls.name ? ` (${sx.g.title.replace(r.cls.name, '').replace(/^[\s(]+|[\s)]+$/g, '') || sx.g.title})` : ''])) : null,
          races.length ? el('p', { class: 'fd-race' }, el('span', { class: 'k' }, 'Races that suit it: '),
            ...races.flatMap((x, k) => [k ? '; ' : '', el('strong', {}, x.name), x.why ? `, ${x.why}` : '',
              o.onRace && x.id && !o.raceSet ? [' ', el('button', { type: 'button', class: 'mini', onclick: () => { o.onRace(x.id); } }, `Use ${x.name}`)] : null])) : null,
          el('div', { class: 'jr-btns' },
            o.onClass ? el('button', { type: 'button', class: 'btn small primary', onclick: () => { o.onClass(r.cls.id); open = false; step = 0; render(); } }, `Make me a ${r.cls.name}`) : null,
            el('a', { class: 'mini', href: `#tab=class&item=${encodeURIComponent(r.cls.id)}` }, `Read about the ${r.cls.name}`)));
      })),
      el('div', { class: 'jr-btns' }, el('button', { type: 'button', class: 'mini', onclick: () => { step = 0; render(); } }, 'Answer again')),
      el('p', { class: 'bs-fine' }, 'Any class can be played any way; these just fit what you said best.'));
  }
  return { panel };
};
