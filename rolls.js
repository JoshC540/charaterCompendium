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

  /* ---------------- people: a whole NPC (name, look, voice, want, secret) ----------------
     Generic tables, nothing from the campaign. Keep saves the person to the Atlas, hidden, with the want and the
     secret in the DM's own notes on that entry (atlas_dm), so the Atlas's people are the roster. */
  const ROLES = {
    any: 'Anyone', innkeeper: 'Innkeeper', merchant: 'Merchant', guard: 'Guard', noble: 'Noble', priest: 'Priest',
    farmer: 'Farmer', scholar: 'Scholar', criminal: 'Criminal', sailor: 'Sailor', soldier: 'Soldier', hunter: 'Hunter',
    crafter: 'Crafter', healer: 'Healer', entertainer: 'Entertainer', official: 'Official', hermit: 'Hermit', servant: 'Servant',
  };
  const AGE = ['young', 'young', 'in their prime', 'in their prime', 'middle-aged', 'middle-aged', 'greying', 'old', 'very old'];
  const LOOK = ['a scar through one eyebrow', 'ink-stained fingers', 'a missing front tooth', 'very tall and stooped', 'short and broad as a barrel',
    'immaculate clothes, a size too small', 'a patched travelling cloak', 'rings on every finger', 'a burn across the back of one hand',
    'a nervous blink', 'mud to the knees', 'a bright scarf against the cold', 'one glass eye', 'freckles everywhere', 'a shaved head and a braided beard',
    'smells faintly of smoke', 'smells of lavender', 'a limp they try to hide', 'spectacles on a chain', 'paint under the fingernails',
    'an old soldier’s posture', 'a shy, lopsided smile', 'heavy boots, always muddy', 'a tattoo of a fish on the wrist', 'hair tied with string',
    'a pet mouse in a pocket', 'a hat with a broken feather', 'hands that never stop moving', 'calloused, enormous hands', 'a fine voice and worn shoes'];
  const VOICE = ['speaks very softly; you lean in to hear', 'laughs at their own jokes before the end', 'answers questions with questions',
    'uses your name in every sentence', 'talks fast and never finishes a sentence', 'slow and careful, as if every word costs money',
    'loud, as if across a field', 'whistles through a gap in the teeth', 'calls everyone “friend”, never warmly', 'formal to the point of comedy',
    'swears creatively and apologises for it', 'clears their throat before anything important', 'hums when thinking', 'repeats the last word you said',
    'mixes up common sayings', 'never makes eye contact', 'stares a beat too long', 'counts things under their breath', 'a thick accent from far away',
    'speaks in proverbs nobody has heard of', 'sighs before every answer', 'gossips about everyone, including you', 'polite until crossed, then ice-cold',
    'cheerful no matter the news', 'drops their voice for secrets that aren’t', 'quotes scripture, slightly wrong', 'talks to their animal more than to you',
    'flatters shamelessly', 'deadpan; you can never tell if they’re joking', 'stammers when lying'];
  const WANT = ['to pay off a debt before the end of the month', 'to get their brother out of the gaol', 'a quiet life, and they’re not getting it',
    'to see the sea once before they die', 'revenge on the guild that ruined them', 'to marry above their station', 'to find out who their real parents were',
    'their stolen heirloom back', 'to be taken seriously', 'to leave this town and never come back', 'to win the coming election', 'a cure for their daughter’s cough',
    'to buy the shop they work in', 'to be forgiven by an old friend', 'proof that the old stories are true', 'to keep a secret buried', 'someone to inherit their trade',
    'to win a bet they made while drunk', 'to protect their village from what’s coming', 'their name in a song', 'a rare herb that only grows on the hills',
    'to get rid of a troublesome guest', 'to sell a cursed thing without anyone noticing', 'news of a missing sailor', 'to see their rival humiliated',
    'enough coin to start again elsewhere', 'a map they lost at cards', 'to atone for something they did in the war', 'to be left alone with their books', 'to know what is under the hill'];
  const SECRET = ['is not who they say they are', 'owes money to dangerous people', 'informs for the local lord', 'smuggles goods on the side',
    'saw the murder everyone is talking about', 'is secretly a minor noble in hiding', 'is far older than they look', 'is in love with their employer',
    'has a second family in the next town', 'stole the thing they now guard', 'knows a hidden way into the castle', 'is being blackmailed',
    'started the fire that everyone blames on someone else', 'worships a forbidden god', 'is dying and has told no one', 'can do a little magic and hides it',
    'buried a fortune and forgot where', 'is a deserter from an army', 'poisoned someone once, and got away with it', 'writes the anonymous pamphlets everyone reads',
    'has been replaced by something else', 'is the heir to a ruined house', 'sold out their friends to save themselves', 'is plotting to rob their own shop',
    'knows the party’s enemy personally', 'keeps a monster as a pet', 'cheats at every game they play', 'is terrified of their own reflection',
    'has a map tattooed on their back', 'is the real author of a famous song'];
  const pickN = a => a[Math.floor(Math.random() * a.length)];
  // one of a race, from its plural label: Dwarves → Dwarf, Ratmen → Ratman, The Lost → Lost
  const oneOf = l => String(l).replace(/^The /, '').replace(/ & .*$/, '').replace(/ves$/, 'f').replace(/men$/, 'man').replace(/([^s])s$/, '$1');
  async function npcs(raceId, role, n = 3) {
    const R = races() || [];
    const out = [];
    for (let i = 0; i < n; i++) {
      let id = raceId || (R.length ? pickN(R).id : ''), nm = id ? (await names(id, 1, 'mix'))[0] : null;
      // a race whose lore has no naming table: any race picks another; a chosen one borrows a name from elsewhere
      for (let k = 0; !nm && k < 8 && R.length; k++) { const o = pickN(R).id; nm = (await names(o, 1, 'mix'))[0]; if (nm && !raceId) id = o; }
      const race = R.find(x => x.id === id);
      const rl = role && role !== 'any' ? ROLES[role] : pickN(Object.values(ROLES).slice(1));
      out.push({ name: nm ? nm.name : 'Someone', race: race ? oneOf(race.label) : '', role: rl, age: pickN(AGE), look: pickN(LOOK), voice: pickN(VOICE), want: pickN(WANT), secret: pickN(SECRET) });
    }
    return out;
  }
  const npcSummary = x => `${[x.race, x.role.toLowerCase()].filter(Boolean).join(' ').replace(/^./, c => c.toUpperCase())}, ${x.age}. ${x.look.replace(/^./, c => c.toUpperCase())}. Voice: ${x.voice}.`;
  const npcNotes = x => `Wants ${x.want}.\nSecret: ${x.secret}.`;
  async function keepNpc(x, ctx) {
    if (!sb()) return;
    S.busy = true; S.msg = ''; render();
    const r = await sb().from('atlas').insert({ kind: 'person', name: x.name.slice(0, 120), summary: npcSummary(x).slice(0, 2000), revealed: false }).select('id').single();
    if (r.error) { S.busy = false; S.msg = friendly(r.error); render(); return; }
    const d = await sb().from('atlas_dm').upsert({ id: r.data.id, notes: npcNotes(x) });
    S.busy = false;
    S.saved.add(x.name);
    S.msg = d.error ? `${x.name} is in the Atlas, but the want and secret didn’t save: ${friendly(d.error)}` : `${x.name} is in the Atlas, hidden from the players. The want and secret are in your notes on them.`;
    if (ctx.onAtlas) ctx.onAtlas();
    render();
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
  const regionsOf = () => Object.entries((rules && rules.regions) || {}).filter(([k, v]) => k[0] !== '_' && v && v.label);
  function lootFor(K, region) {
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
    const RW = (region && R.regions && R.regions[region] && R.regions[region].w) || {};
    const rw = i => RW[i.cat] == null ? 1 : Math.max(0, Number(RW[i.cat]) || 0);
    const out = [];
    for (let n = 0; n < cap; n++) {
      const qn = weighted(qual), q = Q.get(qn) || { mult: 1 };
      const fits = pool.filter(i => rw(i) > 0 && i.cp * q.mult <= left && i.cp * q.mult >= left * 0.04);
      if (!fits.length) break;
      // the dearer things a little more likely, so a hoard isn't all spoons; the region tilts it towards what's found there
      const tot = fits.reduce((a, i) => a + Math.sqrt(i.cp) * rw(i), 0);
      let r = Math.random() * tot, it = fits[0];
      for (const i of fits) { r -= Math.sqrt(i.cp) * rw(i); if (r <= 0) { it = i; break; } }
      const v = Math.round(it.cp * q.mult);
      out.push({ name: qn === 'Normal' ? it.name : `${it.name} (${qn})`, cp: v, note: it.note || '' });
      left -= v;
    }
    coinCp += Math.max(0, left);
    return { K, region: region && R.regions && R.regions[region] ? R.regions[region].label : '', coin: Math.round(coinCp / 100) * 100, items: out, draft: !!R.draft };
  }

  /* ---------------- the card ---------------- */

  const S = { tab: 'names', race: '', style: 'mix', role: 'any', by: 'kr', lvl: '', heroes: '', region: '', place: 'tavern', trade: 'general', kr: '', res: null, msg: '', busy: false, saved: new Set() };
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
      ...[['names', 'Names'], ['npc', 'People'], ['loot', 'Loot'], ['places', 'Places']].map(([k, t]) =>
        el('button', { type: 'button', class: 'chip', 'aria-pressed': String(S.tab === k), onclick: () => { S.tab = k; S.res = null; S.msg = ''; render(); } }, t)));
    const roll = async () => {
      S.msg = ''; S.saved = new Set();
      if (S.tab === 'names') {
        const id = S.race || (R && R.length ? pick(R).id : '');
        if (!id) return;
        const list = await names(id, 6, S.style);
        S.res = { kind: 'names', race: (R || []).find(x => x.id === id), list };
      } else if (S.tab === 'npc') {
        S.res = { kind: 'npc', list: await npcs(S.race, S.role, 3) };
      } else if (S.tab === 'places') {
        S.res = { kind: 'places', list: await places(S.place, S.trade, 6) };
      } else {
        let K;
        if (S.by === 'level') {
          const L = parseInt(S.lvl, 10), N = parseInt(S.heroes, 10);
          if (!(L >= 1) || !(N >= 1)) { S.msg = 'Enter the level and how many heroes first.'; render(); return; }
          K = L * N;
        } else K = Number(String(S.kr).replace('½', '0.5').replace(',', '.'));
        if (!(K > 0)) { S.msg = 'Enter the encounter’s KR first.'; render(); return; }
        S.res = { kind: 'loot', loot: lootFor(K, S.region), by: S.by === 'level' ? `${S.heroes} at level ${S.lvl}` : '' };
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
            : el('button', { type: 'button', class: 'mini', disabled: S.busy, onclick: () => toAtlas('person', x.name, S.res.race ? `${oneOf(S.res.race.label)}.` : '', ctx.onAtlas) }, 'Save to the Atlas')))))
        : el('p', { class: 'd-note' }, `${S.res.race ? S.res.race.label : 'That race'}’s lore has no naming table to roll from. Pick another race.`);
    } else if (S.tab === 'npc') {
      controls = el('div', { class: 'rl-ctl' },
        el('select', { class: 'select', 'aria-label': 'Race', onchange: e => { S.race = e.target.value; } },
          el('option', { value: '' }, 'Any race'), ...(R || []).map(x => el('option', { value: x.id, selected: S.race === x.id }, x.label))),
        el('select', { class: 'select', 'aria-label': 'Who they are', onchange: e => { S.role = e.target.value; } },
          ...Object.entries(ROLES).map(([v, t]) => el('option', { value: v, selected: S.role === v }, v === 'any' ? 'Any walk of life' : t))),
        el('button', { type: 'button', class: 'btn small primary', onclick: roll }, 'Roll people'));
      if (S.res && S.res.kind === 'npc') results = el('ul', { class: 'rl-list rl-npcs' }, ...S.res.list.map(x => el('li', { class: 'rl-npc' },
        el('div', { class: 'rl-what' },
          el('strong', {}, x.name), el('span', { class: 'rl-sub' }, npcSummary(x).split('. Voice: ')[0] + '.'),
          el('dl', { class: 'rl-dl' },
            el('dt', {}, 'Voice'), el('dd', {}, x.voice),
            el('dt', {}, 'Wants'), el('dd', {}, x.want),
            el('dt', {}, 'Secret'), el('dd', {}, x.secret))),
        el('span', { class: 'rl-btns' }, S.saved.has(x.name) ? el('span', { class: 'ss-ok' }, 'In the Atlas')
          : el('button', { type: 'button', class: 'mini', disabled: S.busy, onclick: () => keepNpc(x, ctx) }, 'Keep'),
          el('button', { type: 'button', class: 'mini', 'aria-label': `Roll a new ${x.name}`, disabled: S.saved.has(x.name), onclick: async () => { const [y] = await npcs(S.race, S.role, 1); const i = S.res.list.indexOf(x); if (i >= 0 && y) S.res.list[i] = y; render(); } }, 'Another')))));
      const roster = ctx.people ? ctx.people() : null;
      if (roster && roster.length) results = el('div', {}, results,
        el('h3', { class: 'rl-h' }, 'Your people'),
        el('ul', { class: 'rl-roster' }, ...roster.slice(0, 8).map(r => el('li', {},
          ctx.openAtlas ? el('button', { type: 'button', class: 'linkbtn', onclick: () => ctx.openAtlas(r.id) }, r.name) : el('strong', {}, r.name),
          el('span', { class: 'rl-sub' }, `${r.revealed ? 'Known to the players' : 'Hidden'}${r.summary ? ' · ' + r.summary.split('.')[0] : ''}`)))),
        roster.length > 8 ? el('p', { class: 'bs-fine' }, `And ${roster.length - 8} more in the Atlas.`) : null);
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
      const P = ctx.party && ctx.party.length ? ctx.party : null;
      if (S.by === 'level' && P && S.lvl === '' && S.heroes === '') { S.lvl = String(Math.max(1, Math.round(P.reduce((a, b) => a + b, 0) / P.length))); S.heroes = String(P.length); }
      const num = (k, label, max) => el('input', { type: 'number', min: '1', max: String(max), inputmode: 'numeric', class: 'ss-in rl-num', value: S[k], 'aria-label': label, oninput: e => { S[k] = e.target.value; }, onkeydown: e => { if (e.key === 'Enter') roll(); } });
      controls = el('div', { class: 'rl-ctl' },
        el('select', { class: 'select', 'aria-label': 'Loot for', onchange: e => { S.by = e.target.value; render(); } },
          el('option', { value: 'kr', selected: S.by === 'kr' }, 'An encounter’s KR'), el('option', { value: 'level', selected: S.by === 'level' }, 'The party’s level')),
        S.by === 'level'
          ? [el('label', { class: 'rl-kr' }, el('span', {}, 'Level'), num('lvl', 'Party level', 200)), el('label', { class: 'rl-kr' }, el('span', {}, 'Heroes'), num('heroes', 'How many heroes', 20))]
          : [el('label', { class: 'rl-kr' }, el('span', {}, 'KR'), el('input', { type: 'text', inputmode: 'decimal', class: 'ss-in', value: S.kr, 'aria-label': 'Encounter KR', oninput: e => { S.kr = e.target.value; }, onkeydown: e => { if (e.key === 'Enter') roll(); } })),
            ...(ctx.krs || []).slice(0, 4).map(([label, k]) => el('button', { type: 'button', class: 'chip', title: `Use ${label}’s KR`, onclick: () => { S.kr = String(Math.round(k * 100) / 100); roll(); } }, `${label} · KR ${Math.round(k * 10) / 10}`))],
        el('select', { class: 'select', 'aria-label': 'Region', onchange: e => { S.region = e.target.value; } },
          el('option', { value: '' }, 'Anywhere'), ...regionsOf().map(([k, v]) => el('option', { value: k, selected: S.region === k }, v.label))),
        el('button', { type: 'button', class: 'btn small primary', disabled: !items, onclick: roll }, items ? 'Roll loot' : 'Loading…'));
      const L = S.res && S.res.kind === 'loot' ? S.res.loot : null;
      if (L) {
        const lines = [{ text: 'Coin', cp: L.coin, coin: true }, ...L.items.map(i => ({ text: i.name, cp: i.cp, note: i.note }))];
        results = el('div', {},
          el('p', { class: 'bs-fine' }, `For ${S.res.by || 'KR ' + L.K}${L.region ? ' · ' + L.region : ''} · prices from the market list`),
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

  return { card, names, races, loadLore, loadLoot, lootFor, places, parseNames, npcs };
};
