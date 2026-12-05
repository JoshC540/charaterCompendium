/* Quick rolls for the DM, on the Session screen: names for any race from the naming customs in its lore
   (content/lore/*.md), loot for an encounter's KR from the item list (content/items.json, rules in content/loot.json),
   and names for taverns, shops and temples. Each result can go into the Atlas (hidden) or tonight's loot.
   The character builder's Quick build uses names() for a new character's name. */
window.HandbookRolls = function ({ el, Notes, render }) {
  const sb = () => Notes && Notes.client && Notes.client();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const fetchText = u => fetch(u, { cache: 'no-cache' }).then(r => r.ok ? r.text() : '').catch(() => '');
  const fetchJson = u => fetch(u, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null);

  /* ---------------- names from the lore ---------------- */

  let index = null, indexing = null;
  const lore = new Map();   // race slug → { cats, given, second } or { none: true }
  function races() {
    if (index) return index;
    if (!indexing) indexing = fetchJson('content/lore/index.json').then(j => { index = j ? Object.entries(j).map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label)) : []; render(); });
    return null;
  }
  const clean = s => String(s || '').replace(/\*+/g, '').replace(/^["“]|["”]$/g, '').trim();
  function parseNames(text) {
    const t = String(text || '').replace(/<!--[\s\S]*?-->/g, '');
    const at = [...t.matchAll(/^### Names\s*$/gm)].map(m => m.index);
    if (!at.length) return { none: true };
    let blk = t.slice(at[at.length - 1] + 9);
    const end = blk.search(/^#{2,3} /m); if (end >= 0) blk = blk.slice(0, end);
    const rows = blk.split('\n').filter(l => /^\s*\|/.test(l) && !/^\s*\|\s*-{3}/.test(l)).map(l => l.trim().replace(/^\||\|$/g, '').split('|').map(clean));
    if (rows.length < 2) return { none: true };
    const [head, ...body] = rows;
    const split = s => s.split(',').map(clean).filter(x => x && x.length < 50);
    const cats = head[0] === 'Type' && head[1] === 'Examples'
      ? body.map(r => ({ label: r[0], list: split(r[1] || '') }))
      : head.map((h, i) => ({ label: h, list: body.flatMap(r => split(r[i] || '')) }));
    const live = cats.filter(c => c.list.length);
    if (!live.length) return { none: true };
    let given = live.findIndex(c => /\b(true|given|chosen|birth|first|risen|dawn|self-chosen|grove|heartstone|book-names|object|example)/i.test(c.label) && !/milk/i.test(c.label));
    if (given < 0) given = 0;
    return { cats: live, given, second: live[given + 1] ? given + 1 : -1 };
  }
  function loadLore(id) {
    if (lore.has(id)) return Promise.resolve(lore.get(id));
    return fetchText(`content/lore/${id}.md`).then(t => { const x = parseNames(t); lore.set(id, x); return x; });
  }
  // new names in the same style: a letter-by-letter chain built from the lore's own given names
  function chain(names) {
    const words = names.filter(n => /^[A-Za-zÀ-ÿ'’-]{2,14}$/.test(n));
    if (words.length < 4) return null;
    const M = new Map();
    for (const w of words) {
      const s = '^^' + w.toLowerCase() + '$';
      for (let i = 2; i < s.length; i++) { const k = s.slice(i - 2, i); if (!M.has(k)) M.set(k, []); M.get(k).push(s[i]); }
    }
    const lens = words.map(w => w.length), lo = Math.max(3, Math.min(...lens)), hi = Math.max(...lens) + 1;
    const known = new Set(words.map(w => w.toLowerCase()));
    return () => {
      for (let tries = 0; tries < 60; tries++) {
        let s = '^^';
        while (s.length < 18) { const n = M.get(s.slice(-2)); if (!n) break; const c = pick(n); if (c === '$') break; s += c; }
        const w = s.slice(2);
        if (w.length >= lo && w.length <= hi && !known.has(w)) return w[0].toUpperCase() + w.slice(1);
      }
      return null;
    };
  }
  const joinName = (g, s) => s ? `${g} ${s.replace(/\s*\([^)]*\)\s*/g, ' ').trim()}` : g;
  // n names for a race; style: 'lore' (only the lore's examples), 'new' (made up in the same style) or 'mix'
  async function names(id, n = 6, style = 'mix') {
    const L = await loadLore(id);
    if (!L || L.none) return [];
    const G = L.cats[L.given], S2 = L.second >= 0 ? L.cats[L.second] : null;
    const gen = style === 'lore' ? null : chain(G.list);
    const out = [];
    for (let i = 0; i < n * 3 && out.length < n; i++) {
      const fresh = gen && (style === 'new' || Math.random() < 0.5) ? gen() : null;
      const g = fresh || pick(G.list);
      const s = S2 ? pick(S2.list) : '';
      const name = joinName(g, s);
      if (out.some(x => x.name === name || (x.given === g && i < n * 2))) continue;
      out.push({ name, given: g, made: !!fresh, extras: L.cats.filter((c, k) => k !== L.given && k !== L.second).map(c => `${c.label}: ${pick(c.list)}`) });
    }
    return out;
  }

  /* ---------------- taverns, shops and temples ---------------- */

  const ADJ = ['Gilded', 'Drowned', 'Laughing', 'Crooked', 'Silver', 'Sleeping', 'Rusty', 'Blind', 'Merry', 'Broken', 'Hollow', 'Wandering', 'Salted', 'Burning', 'Quiet', 'Red', 'Old', 'Weeping', 'Lucky', 'Last', 'Green', 'Drunken', 'Grey', 'Golden'];
  const NOUN = ['Stag', 'Lantern', 'Kettle', 'Anchor', 'Goose', 'Barrel', 'Raven', 'Wheel', 'Oak', 'Boar', 'Crown', 'Hound', 'Candle', 'Fox', 'Mermaid', 'Plough', 'Bell', 'Moon', 'Harp', 'Mill', 'Griffin', 'Tankard', 'Wyrm', 'Ferryman'];
  const TRADES = {
    general: { label: 'General store', words: ['Provisions', 'Goods', 'Sundries', 'Trading Post'], tools: ['Sack', 'Scale', 'Lantern'] },
    smith: { label: 'Smith', words: ['Forge', 'Anvil', 'Smithy', 'Ironworks'], tools: ['Hammer', 'Tongs', 'Anvil'] },
    arms: { label: 'Arms and armour', words: ['Blades', 'Arms & Armour', 'Armoury'], tools: ['Blade', 'Shield', 'Spear'] },
    apothecary: { label: 'Apothecary', words: ['Remedies', 'Apothecary', 'Salves & Tinctures'], tools: ['Mortar', 'Vial', 'Leaf'] },
    curios: { label: 'Curios', words: ['Curios', 'Oddities', 'Wonders'], tools: ['Key', 'Compass', 'Jar'] },
    tailor: { label: 'Tailor', words: ['Tailoring', 'Cloth & Thread', 'Fine Garments'], tools: ['Needle', 'Thimble', 'Spool'] },
    books: { label: 'Books and maps', words: ['Books & Maps', 'Scriptorium', 'Pages'], tools: ['Quill', 'Page', 'Inkpot'] },
    magic: { label: 'Magic', words: ['Arcana', 'Wands & Wonders', 'Spell Shop'], tools: ['Wand', 'Star', 'Orb'] },
  };
  let gods = null, godsing = false;
  function loadGods() {
    if (gods || godsing) return;
    godsing = true;
    fetchText('content/gods.md').then(t => {
      const at = t.indexOf('## The Twelve Thrones');
      const blk = at >= 0 ? t.slice(at).split(/\n## /)[0] : '';
      gods = blk.split('\n').filter(l => l.startsWith('|') && !/Throne/.test(l) && !/---/.test(l)).map(l => l.split('|').map(clean)).map(r => ({ name: r[1], epithet: r[2], court: r[3] })).filter(g => g.name);
      render();
    });
  }
  async function places(kind, trade, n = 6) {
    const out = new Set();
    for (let i = 0; i < n * 4 && out.size < n; i++) {
      if (kind === 'tavern') {
        out.add(pick([() => `The ${pick(ADJ)} ${pick(NOUN)}`, () => `The ${pick(NOUN)} and ${pick(NOUN)}`, () => `The ${pick(NOUN)}’s Rest`, () => `The ${pick(['Three', 'Seven', 'Two', 'Nine'])} ${pick(NOUN)}s`, () => `The ${pick(ADJ)} ${pick(NOUN)} Inn`])());
      } else if (kind === 'shop') {
        const T = TRADES[trade] || TRADES.general;
        const r = races(); const owner = r && r.length ? (await names(pick(r).id, 1, 'lore'))[0] : null;
        out.add(pick([() => owner ? `${owner.given}’s ${pick(T.words)}` : `The ${pick(ADJ)} ${pick(T.tools)}`, () => `The ${pick(ADJ)} ${pick(T.tools)}`, () => `${pick(ADJ)} ${pick(T.words)}`])());
      } else {
        const gs = gods || [];
        if (!gs.length) break;
        const g = pick(gs);
        out.add(pick([`Shrine of ${g.name}`, `Temple of ${g.name}, ${g.epithet}`, `House of ${g.court}`, `${g.court} Chapel`]).replace(/House of The /, 'House of the ').replace(/^The (.+) Chapel$/, 'Chapel of the $1'));
      }
    }
    return [...out];
  }

  /* ---------------- loot by KR ---------------- */

  let items = null, rules = null, itemsing = false;
  function loadLoot() {
    if (items || itemsing) return;
    itemsing = true;
    Promise.all([window.hbItems ? window.hbItems() : fetchJson('content/items.json'), fetchJson('content/loot.json')]).then(([it, lr]) => { items = it; rules = lr; render(); });
  }
  const denoms = () => (items && items.denoms) || [{ k: 'gp', v: 10000 }, { k: 'sp', v: 100 }, { k: 'cp', v: 1 }];
  function coin(cp) {
    cp = Math.round(cp);
    const parts = [];
    for (const d of denoms()) { if (d.k === 'pp') continue; const n = Math.floor(cp / d.v); if (n) { parts.push(`${n.toLocaleString('en-GB')} ${d.k}`); cp -= n * d.v; } }
    return parts.join(' ') || '0 cp';
  }
  function weighted(w) {
    const e = Object.entries(w), tot = e.reduce((a, [, x]) => a + x, 0);
    let r = Math.random() * tot;
    for (const [k, x] of e) { r -= x; if (r <= 0) return k; }
    return e[e.length - 1][0];
  }
  function lootFor(K) {
    if (!items || !rules) return null;
    K = Math.max(0.25, Number(K) || 0);
    const R = rules, Q = new Map((items.qualities || []).map(q => [q.name, q]));
    const budget = R.silverPerKr * 100 * K * (R.spread[0] + Math.random() * (R.spread[1] - R.spread[0]));
    let coinCp = budget * (R.coinShare[0] + Math.random() * (R.coinShare[1] - R.coinShare[0]));
    let left = budget - coinCp;
    const maxTier = R.tierByKr.filter(([k]) => K >= k).pop()[1];
    const qual = (R.quality.filter(q => K >= q.fromKr).pop() || R.quality[0]).weights;
    const cap = Math.min(R.maxItems.cap, R.maxItems.base + Math.floor(Math.log2(K + 1) * R.maxItems.perDoubling));
    const pool = items.items.filter(i => R.categories.includes(i.cat) && i.tier <= maxTier && i.cp > 0 && !i.illegal && !R.skip.some(k => i[k]));
    const out = [];
    for (let n = 0; n < cap; n++) {
      const qn = weighted(qual), q = Q.get(qn) || { mult: 1 };
      const fits = pool.filter(i => i.cp * q.mult <= left && i.cp * q.mult >= left * 0.04);
      if (!fits.length) break;
      // the dearer things a little more likely, so a hoard isn't all spoons
      const tot = fits.reduce((a, i) => a + Math.sqrt(i.cp), 0);
      let r = Math.random() * tot, it = fits[0];
      for (const i of fits) { r -= Math.sqrt(i.cp); if (r <= 0) { it = i; break; } }
      const v = Math.round(it.cp * q.mult);
      out.push({ name: qn === 'Normal' ? it.name : `${it.name} (${qn})`, cp: v, note: it.note || '' });
      left -= v;
    }
    coinCp += Math.max(0, left);
    return { K, coin: Math.round(coinCp / 100) * 100, items: out, draft: !!R.draft };
  }

  /* ---------------- the card ---------------- */

  const S = { tab: 'names', race: '', style: 'mix', place: 'tavern', trade: 'general', kr: '', res: null, msg: '', busy: false, saved: new Set() };
  async function toAtlas(kind, name, summary, onAtlas) {
    if (!sb()) return;
    S.busy = true; S.msg = ''; render();
    const r = await sb().from('atlas').insert({ kind, name: name.slice(0, 120), summary: (summary || '').slice(0, 2000), revealed: false });
    S.busy = false;
    if (r.error) { S.msg = friendly(r.error); render(); return; }
    S.saved.add(name); S.msg = `${name} is in the Atlas, hidden from the players.`;
    if (onAtlas) onAtlas();
    render();
  }
  function card(ctx = {}) {
    const R = races();
    const tabs = el('div', { class: 'rl-tabs', role: 'group', 'aria-label': 'What to roll' },
      ...[['names', 'Names'], ['loot', 'Loot'], ['places', 'Places']].map(([k, t]) =>
        el('button', { type: 'button', class: 'chip', 'aria-pressed': String(S.tab === k), onclick: () => { S.tab = k; S.res = null; S.msg = ''; render(); } }, t)));
    const roll = async () => {
      S.msg = ''; S.saved = new Set();
      if (S.tab === 'names') {
        const id = S.race || (R && R.length ? pick(R).id : '');
        if (!id) return;
        const list = await names(id, 6, S.style);
        S.res = { kind: 'names', race: (R || []).find(x => x.id === id), list };
      } else if (S.tab === 'places') {
        S.res = { kind: 'places', list: await places(S.place, S.trade, 6) };
      } else {
        const K = Number(String(S.kr).replace('½', '0.5').replace(',', '.'));
        if (!(K > 0)) { S.msg = 'Enter the encounter’s KR first.'; render(); return; }
        S.res = { kind: 'loot', loot: lootFor(K) };
      }
      render();
    };
    let controls, results = null;
    if (S.tab === 'names') {
      controls = el('div', { class: 'rl-ctl' },
        el('select', { class: 'select', 'aria-label': 'Race', onchange: e => { S.race = e.target.value; } },
          el('option', { value: '' }, 'Any race'), ...(R || []).map(x => el('option', { value: x.id, selected: S.race === x.id }, x.label))),
        el('select', { class: 'select', 'aria-label': 'Which names', onchange: e => { S.style = e.target.value; } },
          ...[['mix', 'Lore names and new ones'], ['lore', 'Only names from the lore'], ['new', 'New names in the same style']].map(([v, t]) => el('option', { value: v, selected: S.style === v }, t))),
        el('button', { type: 'button', class: 'btn small primary', onclick: roll }, 'Roll names'));
      if (S.res && S.res.kind === 'names') results = S.res.list.length
        ? el('ul', { class: 'rl-list' }, ...S.res.list.map(x => el('li', {},
          el('span', { class: 'rl-what' }, el('strong', {}, x.name), x.made ? el('span', { class: 'rl-tag', title: 'Made up in the style of the lore' }, 'new') : null,
            x.extras.length ? el('span', { class: 'rl-sub' }, x.extras.join(' · ')) : null),
          el('span', { class: 'rl-btns' }, S.saved.has(x.name) ? el('span', { class: 'ss-ok' }, 'In the Atlas')
            : el('button', { type: 'button', class: 'mini', disabled: S.busy, onclick: () => toAtlas('person', x.name, S.res.race ? `${S.res.race.label.replace(/s$/, '')}.` : '', ctx.onAtlas) }, 'Save to the Atlas')))))
        : el('p', { class: 'd-note' }, `${S.res.race ? S.res.race.label : 'That race'}’s lore has no naming table to roll from. Pick another race.`);
    } else if (S.tab === 'places') {
      if (S.place === 'temple') loadGods();
      controls = el('div', { class: 'rl-ctl' },
        el('select', { class: 'select', 'aria-label': 'Kind of place', onchange: e => { S.place = e.target.value; render(); } },
          ...[['tavern', 'Tavern or inn'], ['shop', 'Shop'], ['temple', 'Temple or shrine']].map(([v, t]) => el('option', { value: v, selected: S.place === v }, t))),
        S.place === 'shop' ? el('select', { class: 'select', 'aria-label': 'Trade', onchange: e => { S.trade = e.target.value; } },
          ...Object.entries(TRADES).map(([v, x]) => el('option', { value: v, selected: S.trade === v }, x.label))) : null,
        el('button', { type: 'button', class: 'btn small primary', onclick: roll }, 'Roll names'));
      if (S.res && S.res.kind === 'places') results = el('ul', { class: 'rl-list' }, ...S.res.list.map(n => el('li', {},
        el('span', { class: 'rl-what' }, el('strong', {}, n)),
        el('span', { class: 'rl-btns' }, S.saved.has(n) ? el('span', { class: 'ss-ok' }, 'In the Atlas')
          : el('button', { type: 'button', class: 'mini', disabled: S.busy, onclick: () => toAtlas('place', n, '', ctx.onAtlas) }, 'Save to the Atlas')))));
    } else {
      loadLoot();
      controls = el('div', { class: 'rl-ctl' },
        el('label', { class: 'rl-kr' }, el('span', {}, 'KR'), el('input', { type: 'text', inputmode: 'decimal', class: 'ss-in', value: S.kr, 'aria-label': 'Encounter KR', oninput: e => { S.kr = e.target.value; }, onkeydown: e => { if (e.key === 'Enter') roll(); } })),
        ...(ctx.krs || []).slice(0, 4).map(([label, k]) => el('button', { type: 'button', class: 'chip', title: `Use ${label}’s KR`, onclick: () => { S.kr = String(Math.round(k * 100) / 100); roll(); } }, `${label} · KR ${Math.round(k * 10) / 10}`)),
        el('button', { type: 'button', class: 'btn small primary', disabled: !items, onclick: roll }, items ? 'Roll loot' : 'Loading…'));
      const L = S.res && S.res.kind === 'loot' ? S.res.loot : null;
      if (L) {
        const lines = [{ text: 'Coin', cp: L.coin, coin: true }, ...L.items.map(i => ({ text: i.name, cp: i.cp, note: i.note }))];
        results = el('div', {},
          el('ul', { class: 'rl-list' }, ...lines.map(x => el('li', {},
            el('span', { class: 'rl-what' }, el('strong', {}, x.coin ? coin(x.cp) : x.text), x.coin ? null : el('span', { class: 'rl-sub' }, `worth ${coin(x.cp)}${x.note ? ' · ' + x.note : ''}`)),
            ctx.addLoot ? el('span', { class: 'rl-btns' }, S.saved.has(x.text + x.cp) ? el('span', { class: 'ss-ok' }, 'In tonight’s loot')
              : el('button', { type: 'button', class: 'mini', onclick: () => { ctx.addLoot([x.coin ? { text: `Coin (KR ${L.K} loot)`, cp: x.cp } : { text: x.text, cp: 0 }]); S.saved.add(x.text + x.cp); render(); } }, 'Add to tonight’s loot')) : null))),
          ctx.addLoot ? el('button', { type: 'button', class: 'btn small', onclick: () => {
            const todo = lines.filter(x => !S.saved.has(x.text + x.cp));
            ctx.addLoot(todo.map(x => x.coin ? { text: `Coin (KR ${L.K} loot)`, cp: x.cp } : { text: x.text, cp: 0 }));
            for (const x of todo) S.saved.add(x.text + x.cp); render();
          } }, 'Add it all to tonight’s loot') : null,
          L.draft ? el('p', { class: 'bs-fine' }, 'Loot amounts are a first draft (content/loot.json) until the DM signs them off.') : null);
      }
    }
    return el('div', { class: 'rl' }, tabs, controls, S.msg ? el('p', { class: 'notes-msg', role: 'status' }, S.msg) : null, results);
  }

  return { card, names, races, loadLore, lootFor, places, parseNames };
};
