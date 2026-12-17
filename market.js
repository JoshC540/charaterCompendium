/* The market (DM only), from the Market Price Ledger: towns with a settlement size, market sliders, events, seasons and
   a trade profile, the item list priced for each town, and a shop generator. A generated shop kept in a town is an
   ordinary shop (table.js) that players can visit once the DM opens it; its generated stock restocks and reprices every
   Cemesday from the campaign calendar. Events fade and (with drift on) the market wanders as the calendar moves on.
   Towns live in market_towns; kept shops in shops (town_id, gen) and shop_stock (gen). The Shops page hosts it. */
window.HandbookMarket = function (H) {
  'use strict';
  const { el, go, render, Notes, fmt } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missing = e => /does not exist|schema cache|relation .* not|could not find|column .* of relation/i.test(String((e && e.message) || e || ''));
  const CAL = () => H.Calendar || null;
  const L = () => H.ledger();

  /* ---------- the ledger's rules ---------- */
  const SIZES = [
    { name: 'Hamlet', pop: 'under 100 people' }, { name: 'Village', pop: '100 to 1,000 people' }, { name: 'Town', pop: '1,000 to 5,000 people' },
    { name: 'Large town', pop: '5,000 to 12,000 people' }, { name: 'City', pop: '12,000 to 25,000 people' }, { name: 'Large city', pop: '25,000 to 60,000 people' },
    { name: 'Metropolis', pop: '60,000+ people' }];
  // price multiplier and stock level per settlement size (hamlet … metropolis); stock 3 in stock, 2 limited, 1 special order, 0 none
  const TIERS = [
    { name: 'Staple', mult: [0.75, 0.80, 0.87, 0.94, 1.00, 1.08, 1.16], stock: [3, 3, 3, 3, 3, 3, 3] },
    { name: 'Common', mult: [1.12, 1.06, 1.02, 1.00, 1.00, 1.01, 1.03], stock: [2, 3, 3, 3, 3, 3, 3] },
    { name: 'Uncommon', mult: [1.65, 1.40, 1.18, 1.06, 1.00, 0.95, 0.92], stock: [1, 1, 2, 3, 3, 3, 3] },
    { name: 'Rare', mult: [2.50, 1.95, 1.50, 1.18, 1.00, 0.93, 0.88], stock: [0, 0, 1, 2, 3, 3, 3] },
    { name: 'Very rare', mult: [3.60, 2.80, 2.00, 1.40, 1.00, 0.92, 0.85], stock: [0, 0, 0, 1, 1, 2, 3] },
    { name: 'Legendary', mult: [4.50, 3.50, 2.50, 1.60, 1.00, 0.95, 0.90], stock: [0, 0, 0, 0, 1, 1, 1] }];
  const STOCK = ['Unavailable', 'Special order', 'Limited', 'In stock'];
  const QUALS = () => (L() && L().qualities) || [{ name: 'Normal', mult: 1, shift: 0, cap: 3 }];
  const CATS = () => (L() && L().categories) || {};
  const catName = k => CATS()[k] || k;
  const catKeys = () => { const c = CATS(), have = new Set((L() ? L().items : []).map(i => i.cat)); return [...Object.keys(c).filter(k => have.has(k)), ...[...have].filter(k => !c[k])]; };
  // events: % added to a category's demand ("*" is every category); they last `days`, fading over their second half
  const EVENTS = [
    { id: 'war', days: 60, name: 'War on the doorstep', fx: { metals: 30, woods: 15, hides: 25, cloth: 15, weapons: 60, armour: 60, food: 35, animals: 40, alchemy: 50, hire: 30, craft: 30, temple: 40, materials: 30, nautical: 20, household: 10, trade: -20, leisure: -25 } },
    { id: 'famine', days: 90, name: 'Failed harvest', fx: { food: 120, services: 15, herbs: 20, household: 10, animals: -15, trade: -10, hire: -15, leisure: -20 } },
    { id: 'harvest', days: 30, name: 'Bumper harvest', fx: { food: -35, animals: -10, herbs: -15, leisure: 10 } },
    { id: 'festival', days: 5, name: 'Festival or fair', fx: { cloth: 10, food: 25, services: 60, clothing: 15, trade: 20, leisure: 60, music: 25, hire: 15 } },
    { id: 'plague', days: 45, name: 'Plague', fx: { cloth: -10, alchemy: 100, temple: 80, herbs: 60, arcane: 30, hire: 20, food: 20, services: -30, trade: -30, clothing: -10, leisure: -40 } },
    { id: 'fleet', days: 7, name: 'Merchant fleet arrives', fx: { cloth: -20, hides: -10, stone: -10, trade: -30, clothing: -15, tools: -15, gear: -10, magic: -10, household: -15, books: -10, nautical: -20, materials: -10, herbs: -10, music: -10 } },
    { id: 'storms', days: 60, name: 'Storm season, ships in port', fx: { '*': 15, trade: 45, magic: 30, alchemy: 20, nautical: 40, materials: 15, metals: 20, woods: 20 } },
    { id: 'blockade', days: 21, name: 'Pirate blockade', fx: { '*': 10, trade: 40, nautical: 50, magic: 25, herbs: 20, hire: 20 } },
    { id: 'monsters', days: 14, name: 'Monster attacks nearby', fx: { metals: 15, hides: -20, weapons: 30, armour: 25, gear: 25, alchemy: 40, animals: 20, temple: 30, hire: 40, info: 15 } },
    { id: 'iron', days: 30, name: 'Iron shortage', fx: { metals: 30, weapons: 50, armour: 60, tools: 40, materials: 40, craft: 25, household: 15, nautical: 15 } },
    { id: 'building', days: 90, name: 'Building boom', fx: { woods: 30, stone: 20, materials: 50, hire: 30, craft: 30, tools: 20, household: 10 } },
    { id: 'mages', days: 30, name: 'Mage guild surplus', fx: { metals: -10, woods: -10, magic: -30, alchemy: -20, arcane: -30, herbs: -10, books: -10 } },
    { id: 'pilgrims', days: 10, name: 'Pilgrims flood in', fx: { services: 40, food: 20, temple: -20, leisure: 10, info: 15, books: 10 } },
    { id: 'wedding', days: 5, name: 'Noble wedding', fx: { cloth: 30, stone: 15, trade: 50, clothing: 40, food: 20, services: 40, leisure: 40, music: 30, craft: 15, hire: 15, household: 15 } },
    { id: 'meteor', days: 30, name: 'Meteor strike nearby', fx: { metals: -35, stone: -10, magic: -10, woods: -10, hire: 20 } },
    { id: 'logging', days: 60, name: 'Ancient grove felled', fx: { woods: -40, materials: -15, arcane: 15 } },
    { id: 'tax', days: 0, name: 'New crown tax', fx: { '*': 20 } }];
  const evById = id => EVENTS.find(e => e.id === id) || null;
  const REMOTE_HIT = { storms: 1, blockade: 1 };
  const SEASON_FX = [
    { herbs: -10, animals: -10, food: 5 },
    { nautical: -10, food: -5, services: 5, leisure: 10 },
    { food: -15, herbs: 5, household: 5 },
    { food: 20, clothing: 10, hides: 10, materials: 15, nautical: 15, herbs: 15 }];
  const ROUTE_PCT = [0, 1, 2, 3, 4, 4];
  const SERVICE = new Set(['services', 'hire', 'craft', 'temple', 'arcane', 'info', 'leisure']);
  const repWord = r => r <= -35 ? 'Heroes of the town' : r <= -15 ? 'Well liked' : r <= -5 ? 'Friendly' : r < 5 ? 'Unknown' : r < 15 ? 'Distrusted' : r < 35 ? 'Disliked' : 'Hated';
  const pct = n => { n = Math.round(n); return (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n) + '%'; };

  const SHOP_TYPES = [
    { id: 'general', name: 'General store', cats: { food: 3, gear: 4, household: 3, clothing: 2, tools: 1, books: 1 }, nouns: ['Barrel', 'Lantern', 'Crate', 'Hearth'] },
    { id: 'smith', name: 'Blacksmith & armourer', cats: { weapons: 5, armour: 4, metals: 2, craft: 2, tools: 1 }, nouns: ['Anvil', 'Hammer', 'Forge', 'Tongs'] },
    { id: 'alchemist', name: 'Alchemist & apothecary', cats: { alchemy: 5, herbs: 4, temple: 1 }, nouns: ['Cauldron', 'Mortar', 'Phial', 'Retort'] },
    { id: 'tailor', name: 'Tailor & clothier', cats: { clothing: 5, cloth: 4, craft: 1 }, nouns: ['Needle', 'Spindle', 'Thimble', 'Bobbin'] },
    { id: 'tavern', name: 'Tavern & inn', cats: { food: 5, services: 4, leisure: 2 }, nouns: ['Flagon', 'Goose', 'Stag', 'Tankard'] },
    { id: 'stable', name: 'Stable & wainwright', cats: { animals: 6, services: 1 }, nouns: ['Horseshoe', 'Bridle', 'Wheel', 'Mare'] },
    { id: 'chandler', name: 'Shipwright & chandler', cats: { nautical: 6, materials: 2, gear: 2, hire: 1 }, nouns: ['Anchor', 'Keel', 'Gull', 'Tide'] },
    { id: 'magic', name: 'Magic shop', cats: { magic: 5, arcane: 3, books: 2, stone: 2, alchemy: 1 }, nouns: ['Star', 'Wand', 'Owl', 'Lantern'] },
    { id: 'temple', name: 'Temple', cats: { temple: 6, alchemy: 1, books: 1 }, nouns: ['Bell', 'Candle', 'Dove', 'Chalice'] },
    { id: 'jeweller', name: 'Jeweller & curio dealer', cats: { trade: 4, stone: 4, music: 1, household: 1 }, nouns: ['Pearl', 'Magpie', 'Locket', 'Lens'] },
    { id: 'builder', name: 'Builder’s yard', cats: { materials: 5, woods: 3, stone: 2, hire: 2 }, nouns: ['Plumb Line', 'Trowel', 'Beam', 'Mallet'] },
    { id: 'tannery', name: 'Tannery & furrier', cats: { hides: 6, clothing: 2 }, nouns: ['Hide', 'Fox', 'Awl', 'Stretcher'] },
    { id: 'materials', name: 'Exotic materials dealer', cats: { metals: 4, woods: 3, hides: 3, cloth: 2, stone: 2 }, nouns: ['Ingot', 'Crucible', 'Scale', 'Seam'] },
    { id: 'hiring', name: 'Hiring hall', cats: { hire: 6, info: 2 }, nouns: ['Handshake', 'Banner', 'Ledger', 'Oath'] },
    { id: 'scribe', name: 'Scribe & bookseller', cats: { books: 5, info: 3 }, nouns: ['Quill', 'Inkwell', 'Folio', 'Seal'] },
    { id: 'music', name: 'Instrument maker & games', cats: { music: 6, leisure: 1 }, nouns: ['Lute', 'Fiddle', 'Die', 'Drum'] },
    { id: 'black', name: 'Black market fence', illegal: true, cats: { weapons: 1, trade: 2, alchemy: 1, magic: 1 }, nouns: ['Shadow', 'Rat', 'Back Door', 'Crow'] }];
  const typeOf = id => SHOP_TYPES.find(t => t.id === id) || SHOP_TYPES[0];
  const SHOP_ADJ = ['Rusty', 'Golden', 'Crooked', 'Silver', 'Laughing', 'Drowned', 'Hungry', 'Lucky', 'Sleeping', 'Copper', 'Wandering', 'Broken', 'Merry', 'Iron', 'Painted', 'Gilded'];
  const KEEP_FIRST = ['Alda', 'Bram', 'Corvin', 'Dessa', 'Edda', 'Fenwick', 'Gilda', 'Hob', 'Isolde', 'Jory', 'Kestrel', 'Lisbet', 'Marrow', 'Nell', 'Osric', 'Pell', 'Quill', 'Rowan', 'Sable', 'Tamsin', 'Ulric', 'Vesna', 'Wynn', 'Yorick'];
  const KEEP_LAST = ['Ashdown', 'Brightwater', 'Coldiron', 'Dunmere', 'Fairweather', 'Greaves', 'Hollowell', 'Inkwright', 'Larch', 'Mossbank', 'Netherby', 'Oakhart', 'Pennywhistle', 'Quarrel', 'Rookwood', 'Saltmarsh', 'Thistle', 'Underhill'];
  const QUIRKS = ['Bites every coin to check it.', 'Talks to a cat that is not there.', 'Gives a discount for a good joke.', 'Suspicious of anyone wearing a hat.', 'Insists on a handshake to seal every deal.', 'Hums the same three notes all day.', 'Writes every sale in an enormous ledger.', 'Collects tall tales instead of tips.', 'Distrusts elves, adores gnomes.', 'Keeps a crossbow under the counter and mentions it often.', 'Has a parrot that repeats prices wrongly.', 'Swears everything was owned by a famous hero.', 'Only haggles in rhyme.', 'Is clearly far too young to run the place.', 'Overshares about their love life.', 'Asks every customer for news from the road.'];
  const TOUGH = [[4, 'Pushover'], [2, 'Easy-going'], [0, 'Fair'], [-2, 'Shrewd'], [-4, 'Hard-nosed'], [-6, 'Ruthless']];
  const SHOP_SIZE = [6, 9, 13, 18, 24, 30, 38];

  /* ---------- seeded randomness (the ledger's, so a shop's restocks are the same on every screen) ---------- */
  const hashStr = s => { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const newSeed = () => Math.random().toString(36).slice(2, 8);
  function rng(seed) { let a = hashStr(seed); return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const pick = (r, a) => a[Math.floor(r() * a.length)];
  const gauss = () => { const u = 1 - Math.random(), v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

  /* ---------- a town's settings ---------- */
  const DEF = () => ({ size: 2, rep: 0, variance: 8, seed: newSeed(), manual: {}, events: [], evStart: {}, sellRate: 50, bm: false, bmMarkup: 50, trade: {}, hub: '', sea: 0, seasons: true, drift: false });
  const tidy = d => {
    const o = { ...DEF(), ...(d || {}) };
    o.size = Math.max(0, Math.min(6, o.size | 0)); o.rep = Math.max(-50, Math.min(50, o.rep | 0)); o.variance = Math.max(0, Math.min(30, o.variance | 0));
    o.sellRate = Math.max(0, Math.min(100, o.sellRate | 0)); o.bmMarkup = Math.max(0, Math.min(300, o.bmMarkup | 0)); o.sea = Math.max(0, Math.min(60, o.sea | 0));
    if (!Array.isArray(o.events)) o.events = []; o.events = o.events.filter(evById);
    for (const k of ['manual', 'evStart', 'trade']) if (!o[k] || typeof o[k] !== 'object' || Array.isArray(o[k])) o[k] = {};
    return o;
  };
  const todayOf = c => { const C = CAL(); const t = C && C.today ? C.today(c) : null; return t == null ? null : t; };
  const seasonOf = d => { const C = CAL(); return C && d != null ? C.parts(d).s : null; };
  function evStrength(T, id, d) { const ev = evById(id); if (!ev || !ev.days) return 1; const st = T.evStart[id]; if (st == null || d == null) return 1; const age = d - st; if (age < ev.days / 2) return 1; return Math.max(0, 1 - (age - ev.days / 2) / (ev.days / 2)); }
  const evLeft = (T, id, d) => { const ev = evById(id); if (!ev || !ev.days) return null; const st = T.evStart[id]; if (st == null || d == null) return ev.days; return Math.max(0, ev.days - (d - st)); };
  function marketTotal(T, cat, d) {
    let ev = 0;
    for (const id of T.events) { const e = evById(id); if (!e) continue; let v = ((e.fx[cat] || 0) + (e.fx['*'] || 0)) * evStrength(T, id, d); if (REMOTE_HIT[id]) v *= 1 + T.sea / 10; ev += v; }
    const tr = T.trade[cat] === 1 ? -25 : T.trade[cat] === -1 ? 25 : 0;
    const s = seasonOf(d), se = T.seasons && s != null ? (SEASON_FX[s][cat] || 0) : 0;
    return (T.manual[cat] || 0) + Math.round(ev) + tr + se;
  }
  const jitter = (T, id) => { const h = hashStr(T.seed + ':' + id); return (h % 20001) / 10000 - 1; };
  const routeM = (T, it) => !T.sea || T.trade[it.cat] === 1 ? 1 : 1 + T.sea * (ROUTE_PCT[it.tier] == null ? 1 : ROUTE_PCT[it.tier]) / 100;
  // what an item costs (and fetches) in a town, at a quality (index into the item list's qualities; 2 = Normal)
  function priceFor(T, it, qi, d) {
    const t = TIERS[it.tier] || TIERS[1], q = QUALS()[qi == null ? 2 : qi] || { mult: 1, shift: 0, cap: 3 };
    const mkM = Math.max(0.2, 1 + marketTotal(T, it.cat, d) / 100);
    const local = it.cp * t.mult[T.size] * mkM * (1 + jitter(T, it.id) * T.variance / 100) * (Number(q.mult) || 1) * routeM(T, it);
    const bmM = it.illegal ? 1 + T.bmMarkup / 100 : 1, fence = it.illegal ? 0.6 : 1;
    const cp = local * (1 + T.rep / 100) * bmM;
    const sell = Math.min(local * T.sellRate / 100 * Math.max(0, 1 - T.rep / 100) * fence, cp);
    const stockTier = Math.min(TIERS.length - 1, (it.tier in TIERS ? it.tier : 1) + (Number(q.shift) || 0));
    return { cp, sell, stock: Math.min(TIERS[stockTier].stock[T.size], Number(q.cap) || 3) };
  }
  // a round figure: to the copper under a silver, the silver under 100 gold, the gold above
  const round = cp => { cp = Math.max(1, Math.round(cp)); return cp < 100 ? cp : cp < 1000000 ? Math.round(cp / 100) * 100 : Math.round(cp / 10000) * 10000; };

  // the days between: events end and fade; with drift on, the sliders wander each week and about 1 day in 50 brings news
  function passDays(T, from, to) {
    const news = [], ended = [];
    for (let d = from + 1; d <= to; d++) {
      if (T.drift) {
        if (d % 7 === 0) for (const k of catKeys()) { let v = (T.manual[k] || 0) * 0.8 + gauss() * 5; v = Math.round(v / 5) * 5; T.manual[k] = Math.max(-50, Math.min(100, v)); }
        if (Math.random() < 0.02) {
          const pool = EVENTS.filter(e => e.days && !T.events.includes(e.id));
          if (pool.length) { const ev = pool[Math.floor(Math.random() * pool.length)]; T.events.push(ev.id); T.evStart[ev.id] = d; news.push(ev.name); }
        }
      }
      T.events = T.events.filter(id => { const ev = evById(id); if (ev && ev.days && T.evStart[id] != null && d - T.evStart[id] >= ev.days) { delete T.evStart[id]; ended.push(ev.name); return false; } return true; });
    }
    return { news: news.filter(n => T.events.some(id => evById(id).name === n)), ended };
  }

  /* ---------- shops ---------- */
  // the ledger's generator; magic shops always carry the reagents the town allows, and alchemists the Basic and Refined ones
  function genShop(T, type) {
    const t = typeOf(type), seed = newSeed(), r = rng(seed + t.id), items = L() ? L().items : [];
    const pool = [];
    for (const it of items) {
      let w = t.cats[it.cat] || 0;
      if (t.illegal) { if (it.illegal) w = 6; } else if (it.illegal) continue;
      if (!w) continue;
      const st = (TIERS[it.tier] || TIERS[1]).stock[T.size];
      if (st === 0) continue;
      w *= st >= 2 ? 1 : 0.35; if (it.tier >= 3) w *= 0.6;
      pool.push({ it, w, st });
    }
    const lineFor = (it, st) => SERVICE.has(it.cat) ? -1 : st === 1 ? 0 : st === 2 ? 1 + Math.floor(r() * 2) : 1 + Math.floor(r() * (it.tier <= 1 ? 12 : 4));
    const stock = [];
    const must = items.filter(it => it.reagent && (t.id === 'magic' || (t.id === 'alchemist' && it.reagent <= 2)) && (TIERS[it.tier] || TIERS[1]).stock[T.size] > 0);
    for (const it of must) { stock.push({ id: it.id, qty: lineFor(it, (TIERS[it.tier] || TIERS[1]).stock[T.size]) }); const i = pool.findIndex(p => p.it.id === it.id); if (i >= 0) pool.splice(i, 1); }
    const n = Math.min(pool.length, SHOP_SIZE[T.size] + (t.illegal ? 2 : 0));
    for (let k = 0; k < n; k++) {
      const tot = pool.reduce((a, p) => a + p.w, 0); let x = r() * tot, j = 0;
      while (j < pool.length - 1 && (x -= pool[j].w) > 0) j++;
      const c = pool.splice(j, 1)[0];
      stock.push({ id: c.it.id, qty: lineFor(c.it, c.st) });
    }
    return { type: t.id, seed, name: 'The ' + pick(r, SHOP_ADJ) + ' ' + pick(r, t.nouns), keeper: pick(r, KEEP_FIRST) + ' ' + pick(r, KEEP_LAST), quirk: pick(r, QUIRKS), tough: 0, stock };
  }
  // how many of a line are on the shelf in a given week (the ledger's restock: about a tenth sell out)
  function weekQty(g, line, wk) {
    if (line.qty <= 0) return line.qty;
    const x = rng(g.seed + ':' + line.id + ':' + wk)();
    return x < 0.1 ? 0 : Math.max(1, Math.round(line.qty * (0.5 + x)));
  }
  // the item list, waiting (up to 8 s) for it to load: nothing is priced or stocked without it
  async function ensureItems() {
    if (L()) return true;
    H.loadLedger();
    for (let i = 0; i < 80 && !L(); i++) await new Promise(r => setTimeout(r, 100));
    return !!L();
  }
  const itemOf = id => L() ? L().items.find(i => i.id === id) || null : null;
  function stockRows(shopId, T, g, wk, d) {
    const out = [];
    for (const line of g.stock || []) {
      const it = itemOf(line.id); if (!it) continue;
      const q = weekQty(g, line, wk), p = priceFor(T, it, 2, d);
      out.push({ shop_id: shopId, ref: it.id, name: it.name, quality: 'Normal', price_cp: round(p.cp), qty: q < 0 ? null : q, notes: q === 0 && line.qty === 0 ? 'Special order: ask the shopkeeper' : null, gen: true });
    }
    return out;
  }
  // put a kept shop's generated stock back on the shelves at this week's prices (anything the DM added by hand stays)
  async function restock(s, T, d) {
    const wk = d == null ? 0 : Math.floor(d / 7);
    if (!(await ensureItems())) return { message: 'The item list didn’t load' };
    const del = await sb().from('shop_stock').delete().eq('shop_id', s.id).eq('gen', true);
    if (del.error) return del.error;
    const rows = stockRows(s.id, T, s.gen, wk, d);
    if (rows.length) { const ins = await sb().from('shop_stock').insert(rows); if (ins.error) return ins.error; }
    const up = await sb().from('shops').update({ stocked: wk, sell_pct: T.sellRate }).eq('id', s.id);
    return up.error || null;
  }
  // new prices for what's on the shelf, keeping how many are left
  async function reprice(s, T, d) {
    const rows = H.stock().filter(k => k.shop_id === s.id && k.gen && k.ref);
    for (const k of rows) { const it = itemOf(k.ref); if (!it) continue; const cp = round(priceFor(T, it, 2, d).cp); if (cp !== Number(k.price_cp)) { const r = await sb().from('shop_stock').update({ price_cp: cp }).eq('id', k.id); if (r.error) return r.error; } }
    const r = await sb().from('shops').update({ sell_pct: T.sellRate }).eq('id', s.id);
    return r.error || null;
  }

  /* ---------- towns ---------- */
  let towns = null, townsFor = '', townsErr = '', townsBusy = false, msg = '', msgOk = false, busy = false;
  let preview = null, genType = 'general', confirmDel = '', listQ = '', listCat = '', listQ2 = 2, listMore = 0, showIllegal = false;
  const say = (t, ok) => { msg = t; msgOk = !!ok; };
  const msgBox = () => msg ? el('p', { class: 'notes-msg' + (msgOk ? ' ok' : ''), role: 'status' }, msg) : null;
  async function loadTowns(c) {
    if (townsBusy) return;
    townsBusy = true;
    const r = await sb().from('market_towns').select('*').eq('campaign_id', c).order('name', { ascending: true });
    townsBusy = false;
    if (r.error) { townsErr = missing(r.error) ? 'missing' : friendly(r.error); towns = []; townsFor = c; render(); return; }
    towns = (r.data || []).map(x => ({ ...x, data: tidy(x.data) })); townsErr = ''; townsFor = c;
    render();
    catchUp(c);
  }
  const townOf = id => (towns || []).find(t => t.id === id) || null;
  let saveTimer = 0;
  function saveSoon(t) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => { const r = await sb().from('market_towns').update({ name: t.name, data: t.data }).eq('id', t.id); if (r.error) { say(friendly(r.error)); render(); } }, 500);
  }
  const change = (t, fn) => { fn(t.data); saveSoon(t); render(); };

  // the calendar moved (or the DM opened the shops): run each town's days, then restock any kept shop a Cemesday has passed for
  let catching = false;
  async function catchUp(c) {
    if (catching || !admin() || !sb() || townsFor !== c || !towns || !towns.length) return;
    if (!(await ensureItems())) return;
    const d = todayOf(c);
    if (d == null) { const C = CAL(); if (C && C.load) C.load(c); return; }
    catching = true;
    const notes = [];
    try {
      for (const t of towns) {
        if (t.day == null || d < t.day) { t.day = d; await sb().from('market_towns').update({ day: d }).eq('id', t.id); continue; }
        if (d > t.day) {
          const res = passDays(t.data, t.day, Math.min(d, t.day + 336));
          t.day = d;
          await sb().from('market_towns').update({ data: t.data, day: d }).eq('id', t.id);
          if (res.news.length) notes.push(`${t.name}: ${res.news.join(', ')}`);
          if (res.ended.length) notes.push(`${t.name}: ${res.ended.join(', ')} ${res.ended.length === 1 ? 'is' : 'are'} over`);
        }
      }
      const wk = Math.floor(d / 7);
      const due = (H.shops() || []).filter(s => s.town_id && s.gen && s.stocked !== wk && townOf(s.town_id));
      for (const s of due) { const e = await restock(s, townOf(s.town_id).data, d); if (e) { notes.push(`${s.name} couldn’t restock: ${friendly(e)}`); break; } }
      if (due.length) notes.push(`${due.length === 1 ? due[0].name + ' has' : due.length + ' shops have'} restocked for the week`);
      if (notes.length) say(notes.join('. ') + '.', true);
      if (due.length) await H.reload();
      else render();
    } finally { catching = false; }
  }
  window.addEventListener('hb-calendar', e => { const c = e.detail && e.detail.campaign; if (c && c === townsFor) catchUp(c); });

  /* ---------- import from the old ledger page ---------- */
  async function importLedger(file, c) {
    const text = await file.text();
    let list = null;
    try {
      if (/^\s*[[{]/.test(text)) { const j = JSON.parse(text); list = Array.isArray(j) ? j : j.towns; }
      else {
        const doc = new DOMParser().parseFromString(text, 'text/html'), s = doc.getElementById('town-data');
        list = s ? JSON.parse(s.textContent) : null;
      }
    } catch (e) { list = null; }
    if (!Array.isArray(list)) { say('That file has no towns in it. Choose the ledger page (price-ledger.html).'); render(); return; }
    busy = true; render();
    if (!(await ensureItems())) { busy = false; say('The item list didn’t load. Try again.'); render(); return; }
    const have = new Set((towns || []).map(t => t.name.toLowerCase()));
    const d = todayOf(c), wk = d == null ? 0 : Math.floor(d / 7);
    let nT = 0, nS = 0; const skipped = [];
    for (const lt of list) {
      const name = String(lt.name || '').trim().slice(0, 80);
      if (!name) continue;
      if (have.has(name.toLowerCase())) { skipped.push(name); continue; }
      const data = tidy({ size: lt.size, rep: lt.rep, seed: lt.seed || newSeed(), variance: lt.variance, manual: lt.manual, events: lt.events, sellRate: lt.sellRate, bm: lt.bm, bmMarkup: lt.bmMarkup, trade: lt.trade, hub: lt.hub, sea: lt.sea, seasons: true, drift: false });
      data.evStart = {}; for (const id of data.events) data.evStart[id] = d == null ? 0 : d;   // events carry on from today
      const r = await sb().from('market_towns').insert({ campaign_id: c, name, data, day: d }).select().single();
      if (r.error) { busy = false; say(friendly(r.error)); render(); return; }
      nT++;
      for (const ls of lt.shops || []) {
        const g = { type: typeOf(ls.type).id, seed: String(ls.seed || newSeed()), name: String(ls.name || 'A shop').slice(0, 80), keeper: String(ls.keeper || '').slice(0, 80), quirk: String(ls.quirk || '').slice(0, 200), tough: 0,
          stock: (ls.stock || []).filter(x => x && itemOf(x.id)).map(x => ({ id: String(x.id), qty: x.qty | 0 })) };
        const sr = await sb().from('shops').insert({ campaign_id: c, name: g.name, place: name, blurb: [g.keeper ? `Kept by ${g.keeper}.` : '', g.quirk].filter(Boolean).join(' ') || null,
          price_pct: 100, sell_pct: data.sellRate, open: false, town_id: r.data.id, gen: g, stocked: wk }).select().single();
        if (sr.error) { busy = false; say(friendly(sr.error)); render(); return; }
        const rows = stockRows(sr.data.id, data, g, wk, d);
        const ki = rows.length ? await sb().from('shop_stock').insert(rows) : { error: null };
        if (ki.error) { busy = false; say(`${g.name}: ${friendly(ki.error)}`); render(); return; }
        nS++;
      }
    }
    busy = false;
    say(`Brought in ${nT} town${nT === 1 ? '' : 's'} and ${nS} shop${nS === 1 ? '' : 's'}${skipped.length ? `. Already here, so left alone: ${skipped.join(', ')}` : ''}. Kept shops start closed: open them when the party arrives.`, true);
    towns = null; townsFor = ''; await H.reload();
  }

  // the calendar's date for this campaign (loading it if need be), and a catch-up once per date and set of shops
  let caughtKey = '';
  function dayNow(c) {
    const d = todayOf(c);
    if (d == null) { const C = CAL(); if (C && C.load) C.load(c); return null; }
    const key = `${c}:${d}:${(H.shops() || []).map(s => s.id + s.stocked).join(',')}:${(towns || []).length}`;
    if (towns && townsFor === c && key !== caughtKey && !catching) { caughtKey = key; setTimeout(() => catchUp(c), 0); }
    return d;
  }

  /* ---------- the list of towns, on the Shops page ---------- */
  function listBox(c) {
    if (!admin()) return null;
    if (townsFor !== c) { loadTowns(c); return el('div', { class: 'mk-towns' }, el('p', { class: 'd-note' }, 'Opening the towns…')); }
    dayNow(c);
    if (townsErr) return el('div', { class: 'mk-towns' }, el('h2', { class: 'section-head' }, 'Towns and the market'), el('p', { class: 'd-note' }, townsErr === 'missing' ? 'Run the latest supabase/setup.sql to switch on towns and the shop generator.' : townsErr));
    const file = el('input', { type: 'file', accept: '.html,.htm,.json', class: 'sr-only', id: 'mk-import', onchange: e => { const f = e.target.files[0]; if (f) importLedger(f, c); e.target.value = ''; } });
    const kept = id => (H.shops() || []).filter(s => s.town_id === id).length;
    return el('div', { class: 'mk-towns' },
      el('h2', { class: 'section-head' }, 'Towns and the market'),
      el('p', { class: 'd-note' }, 'Only you see this. Each town prices the item list for its size, market and events, and generates shops to keep there. Kept shops restock every Cemesday.'),
      msgBox(),
      towns.length ? el('div', { class: 'tb-rows' }, ...towns.map(t => el('button', { type: 'button', class: 'tb-row', onclick: () => { say(''); preview = null; go({ pick: 'town:' + t.id }, true); } },
        el('span', { class: 'nm' }, t.name), el('span', { class: 'sub' }, SIZES[t.data.size].name),
        t.data.events.length ? el('span', { class: 'tb-badge warn' }, t.data.events.map(id => evById(id).name).join(', ')) : null,
        kept(t.id) ? el('span', { class: 'tb-badge on' }, `${kept(t.id)} shop${kept(t.id) === 1 ? '' : 's'}`) : null)))
        : el('p', { class: 'd-note' }, 'No towns yet.'),
      el('div', { class: 'tb-actions' },
        el('button', { class: 'btn small primary', disabled: busy, onclick: () => newTown(c) }, '+ New town'),
        file, el('label', { class: 'btn small', for: 'mk-import' }, 'Bring in towns from the ledger page')));
  }
  async function newTown(c) {
    busy = true; render();
    const n = (towns || []).length + 1;
    const r = await sb().from('market_towns').insert({ campaign_id: c, name: `New town ${n}`, data: DEF(), day: todayOf(c) }).select().single();
    busy = false;
    if (r.error) { say(friendly(r.error)); render(); return; }
    towns = [...(towns || []), { ...r.data, data: tidy(r.data.data) }];
    go({ pick: 'town:' + r.data.id }, true);
  }

  /* ---------- a town's page ---------- */
  function pane(box, c, id) {
    if (!admin()) return false;
    if (townsFor !== c) { loadTowns(c); box.replaceChildren(el('div', { class: 'empty' }, 'Opening the town…')); return true; }
    H.loadLedger();
    const t = townOf(id);
    const back = el('button', { class: 'back', onclick: () => { preview = null; go({ pick: '' }, true); } }, '← Shops');
    if (!t) { box.replaceChildren(back, el('div', { class: 'empty' }, 'That town isn’t there any more.')); return true; }
    if (!L()) { box.replaceChildren(back, el('div', { class: 'empty' }, 'Opening the item list…')); return true; }
    const T = t.data, d = dayNow(c);
    const C = CAL(), when = d != null && C ? C.dateText(d) : '';
    const lab = (k, ...x) => el('label', { class: 'mk-f' }, el('span', { class: 'k' }, k), ...x);
    const range = (v, min, max, step, on, label) => el('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(v), 'aria-label': label, oninput: e => on(+e.target.value) });

    // settings
    const settings = el('section', { class: 'mk-sec' },
      el('div', { class: 'mk-grid' },
        lab('Name', el('input', { type: 'text', value: t.name, maxlength: '80', onchange: e => { const v = e.target.value.trim(); if (!v) return; t.name = v; saveSoon(t); render(); } })),
        lab('Settlement size', el('select', { class: 'select', onchange: e => change(t, D => { D.size = +e.target.value; }) }, ...SIZES.map((s, i) => el('option', { value: String(i), selected: i === T.size }, `${s.name} (${s.pop})`)))),
        lab(`Reputation: ${repWord(T.rep)} (${pct(T.rep)} on prices)`, range(T.rep, -50, 50, 5, v => change(t, D => { D.rep = v; }), 'Reputation')),
        lab(`Merchants pay ${T.sellRate}% when the party sells`, range(T.sellRate, 10, 100, 5, v => change(t, D => { D.sellRate = v; }), 'Selling to merchants')),
        lab(`Price wobble between shops: up to ${T.variance}%`, range(T.variance, 0, 20, 1, v => change(t, D => { D.variance = v; }), 'Price wobble'))),
      el('p', { class: 'hint' }, 'Reputation is how this town sees the party: below 0 is friendlier and cheaper. A shop run by a faction also uses the party’s standing with it, on top.'));

    // the market: events, seasons, drift, sliders
    const evs = el('section', { class: 'mk-sec' },
      el('h2', { class: 'section-head' }, 'The market'),
      when ? el('p', { class: 'd-note' }, `Today is ${when}${T.seasons && seasonOf(d) != null ? `, ${['spring', 'summer', 'autumn', 'winter'][seasonOf(d)]}` : ''}. Events fade over the second half of their run and end on their own as the calendar moves on.`) : el('p', { class: 'd-note' }, 'Set the campaign’s date on the Calendar page so events can fade and shops restock.'),
      el('div', { class: 'mk-events' }, ...EVENTS.map(e => {
        const on = T.events.includes(e.id), left = on ? evLeft(T, e.id, d) : null, str = on ? evStrength(T, e.id, d) : 1;
        return el('label', { class: 'mk-ev' + (on ? ' on' : '') }, el('input', { type: 'checkbox', checked: on, onchange: ev => change(t, D => { if (ev.target.checked) { D.events.push(e.id); D.evStart[e.id] = d == null ? 0 : d; } else { D.events = D.events.filter(x => x !== e.id); delete D.evStart[e.id]; } }) }),
          ' ', e.name, on ? el('span', { class: 'meta' }, left == null ? ' (until you end it)' : ` (${left} day${left === 1 ? '' : 's'} left${str < 1 ? `, ${Math.round(str * 100)}% strength` : ''})`) : el('span', { class: 'meta' }, e.days ? ` (${e.days} days)` : ''));
      })),
      el('div', { class: 'tb-actions' },
        el('button', { class: 'btn small', onclick: () => change(t, D => { const pool = EVENTS.filter(e => e.days && !D.events.includes(e.id)); if (!pool.length) return; const e = pool[Math.floor(Math.random() * pool.length)]; D.events.push(e.id); D.evStart[e.id] = d == null ? 0 : d; say(`News: ${e.name}.`, true); }) }, 'Random event'),
        el('button', { class: 'btn small', onclick: () => change(t, D => { for (const k of catKeys()) D.manual[k] = Math.max(-50, Math.min(100, Math.round(gauss() * 15 / 5) * 5)); }) }, 'Randomise the market'),
        el('button', { class: 'btn small', onclick: () => change(t, D => { D.manual = {}; }) }, 'Settle the market')),
      el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: T.seasons, onchange: e => change(t, D => { D.seasons = e.target.checked; }) }), ' Seasons change prices (winter food dearer, harvest cheaper and so on)'),
      el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: T.drift, onchange: e => change(t, D => { D.drift = e.target.checked; }) }), ' Drift: the market wanders each week and news breaks now and then as the calendar moves on'),
      el('details', { class: 'mk-sliders' }, el('summary', {}, 'Supply and demand by category'),
        el('p', { class: 'hint' }, 'Your own push on each category, on top of events, seasons and trade. Above 0 is dearer.'),
        el('div', { class: 'mk-slide-grid' }, ...catKeys().map(k => {
          const tot = marketTotal(T, k, d);
          return el('label', { class: 'mk-slide' }, el('span', { class: 'k' }, catName(k), el('span', { class: 'meta' }, ` ${pct(T.manual[k] || 0)}${tot !== (T.manual[k] || 0) ? ` · all in ${pct(tot)}` : ''}`)),
            range(T.manual[k] || 0, -50, 100, 5, v => change(t, D => { D.manual[k] = v; }), `${catName(k)} demand`));
        }))),
      el('details', { class: 'mk-sliders' }, el('summary', {}, 'Trade and the sea'),
        el('p', { class: 'hint' }, 'Tap a category to mark it exported here (25% cheaper) or imported (25% dearer). Each day by sea from the nearest hub adds 1% to common goods, up to 4% to very rare ones, and storms and blockades hit harder.'),
        el('div', { class: 'mk-chips' }, ...catKeys().map(k => { const s = T.trade[k] | 0; return el('button', { type: 'button', class: 'mk-chip' + (s === 1 ? ' ex' : s === -1 ? ' im' : ''), 'aria-pressed': s ? 'true' : 'false', onclick: () => change(t, D => { const n = s === 0 ? 1 : s === 1 ? -1 : 0; if (n) D.trade[k] = n; else delete D.trade[k]; }) }, catName(k), s ? el('span', { class: 'meta' }, s === 1 ? ' · exported' : ' · imported') : null); })),
        el('div', { class: 'mk-grid' },
          lab('Nearest trade hub', el('input', { type: 'text', value: T.hub, maxlength: '80', onchange: e => change(t, D => { D.hub = e.target.value.trim(); }) })),
          lab('Days by sea from it', el('input', { type: 'number', class: 'num', min: '0', max: '60', value: String(T.sea), onchange: e => change(t, D => { D.sea = Math.max(0, Math.min(60, parseInt(e.target.value, 10) || 0)); }) })))),
      el('details', { class: 'mk-sliders' }, el('summary', {}, 'Black market'),
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: showIllegal, onchange: e => { showIllegal = e.target.checked; render(); } }), ' Show illegal goods in the price list'),
        lab(`Risk markup: +${T.bmMarkup}%`, range(T.bmMarkup, 0, 200, 10, v => change(t, D => { D.bmMarkup = v; }), 'Black market markup')),
        el('p', { class: 'hint' }, 'Fences pay 60% of what an honest merchant would.')));

    // the price list
    const Q = QUALS();
    const ql = listQ.trim().toLowerCase();
    const all = L().items.filter(it => (showIllegal || !it.illegal) && (!listCat || it.cat === listCat) && (!ql || it.name.toLowerCase().includes(ql) || String(it.note || '').toLowerCase().includes(ql)));
    const shown = all.slice(0, 60 + listMore);
    const prices = el('section', { class: 'mk-sec' },
      el('h2', { class: 'section-head' }, `Prices in ${t.name}`),
      el('div', { class: 'mk-grid' },
        lab('Find', el('input', { type: 'search', value: listQ, placeholder: 'Item or note', oninput: e => { listQ = e.target.value; listMore = 0; render(); } })),
        lab('Category', el('select', { class: 'select', onchange: e => { listCat = e.target.value; listMore = 0; render(); } }, el('option', { value: '' }, 'Everything'), ...catKeys().map(k => el('option', { value: k, selected: k === listCat }, catName(k))))),
        lab('Quality', el('select', { class: 'select', onchange: e => { listQ2 = +e.target.value; render(); } }, ...Q.map((q, i) => el('option', { value: String(i), selected: i === listQ2 }, `${q.name} (×${q.mult})`))))),
      el('div', { class: 'table-wrap' }, el('table', { class: 'mk-table' },
        el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Item'), el('th', { scope: 'col' }, 'Here'), el('th', { scope: 'col', class: 'num' }, 'Buy'), el('th', { scope: 'col', class: 'num' }, 'Sells for'))),
        el('tbody', {}, ...shown.map(it => {
          const p = priceFor(T, it, listQ2, d);
          return el('tr', {}, el('td', {}, el('span', { class: 'nm' }, it.name), it.illegal ? el('span', { class: 'tb-badge warn' }, 'Black market') : null, el('br'), el('span', { class: 'meta' }, catName(it.cat) + (it.note ? ` · ${it.note}` : ''))),
            el('td', {}, el('span', { class: 'mk-st s' + p.stock }, STOCK[p.stock])), el('td', { class: 'num' }, fmt(round(p.cp))), el('td', { class: 'num' }, fmt(Math.floor(p.sell))));
        })))),
      all.length > shown.length ? el('button', { class: 'btn small', onclick: () => { listMore += 120; render(); } }, `Show more (${all.length - shown.length} left)`) : null,
      el('p', { class: 'hint' }, 'In stock and Limited are on the shelf. Special order means a merchant can get it in, given time.'));

    // the shop generator and the town's kept shops
    const kept = (H.shops() || []).filter(s => s.town_id === t.id);
    const wk = d == null ? 0 : Math.floor(d / 7);
    const keep = async () => {
      if (!preview) return;
      busy = true; render();
      const g = preview;
      const r = await sb().from('shops').insert({ campaign_id: c, name: g.name, place: t.name, blurb: `Kept by ${g.keeper}. ${g.quirk}`, price_pct: 100, sell_pct: T.sellRate, open: false, town_id: t.id, gen: g, stocked: wk }).select().single();
      if (r.error) { busy = false; say(friendly(r.error)); render(); return; }
      const rows = stockRows(r.data.id, T, g, wk, d);
      const k = rows.length ? await sb().from('shop_stock').insert(rows) : { error: null };
      busy = false; preview = null;
      say(k.error ? friendly(k.error) : `${g.name} is kept in ${t.name}. It’s closed for now: open it to players when the party walks in.`, !k.error);
      await H.reload();
    };
    const pv = preview ? (() => {
      const g = preview, ty = typeOf(g.type);
      const lines = g.stock.map(s => ({ s, it: itemOf(s.id) })).filter(x => x.it).sort((a, b) => a.it.cat === b.it.cat ? a.it.cp - b.it.cp : catKeys().indexOf(a.it.cat) - catKeys().indexOf(b.it.cat));
      return el('div', { class: 'mk-preview' },
        el('h3', {}, g.name), el('p', { class: 'meta' }, `${ty.name} · kept by ${g.keeper}`), el('p', { class: 'mk-quirk' }, g.quirk),
        lab('How hard they haggle', el('select', { class: 'select', onchange: e => { g.tough = +e.target.value; } }, ...TOUGH.map(([v, n]) => el('option', { value: String(v), selected: v === g.tough }, `${n} (${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v)} to haggle rolls)`)))),
        el('div', { class: 'table-wrap' }, el('table', { class: 'mk-table' },
          el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Item'), el('th', { scope: 'col' }, 'Stock'), el('th', { scope: 'col', class: 'num' }, 'Buy'))),
          el('tbody', {}, ...lines.map(({ s, it }) => el('tr', {}, el('td', {}, it.name, el('br'), el('span', { class: 'meta' }, catName(it.cat))),
            el('td', {}, s.qty < 0 ? 'Service' : s.qty === 0 ? 'To order' : String(s.qty)), el('td', { class: 'num' }, fmt(round(priceFor(T, it, 2, d).cp)))))))),
        el('div', { class: 'tb-actions' },
          el('button', { class: 'btn small primary', disabled: busy, onclick: keep }, `Keep it in ${t.name}`),
          el('button', { class: 'btn small', onclick: () => { preview = genShop(T, genType); render(); } }, 'Reroll'),
          el('button', { class: 'btn small', onclick: () => { preview = null; render(); } }, 'Discard')));
    })() : null;
    const shopsSec = el('section', { class: 'mk-sec' },
      el('h2', { class: 'section-head' }, `Shops in ${t.name}`),
      kept.length ? el('div', { class: 'tb-rows' }, ...kept.map(s => el('button', { type: 'button', class: 'tb-row' + (s.open ? '' : ' hidden'), onclick: () => { say(''); go({ pick: s.id }, true); } },
        el('span', { class: 'nm' }, s.name), el('span', { class: 'sub' }, s.gen ? typeOf(s.gen.type).name : 'Made by hand'),
        el('span', { class: 'tb-badge ' + (s.open ? 'on' : 'off') }, s.open ? 'Open' : 'Closed'))))
        : el('p', { class: 'd-note' }, 'None kept here yet.'),
      kept.some(s => s.gen) ? el('div', { class: 'tb-actions' },
        el('button', { class: 'btn small', disabled: busy, onclick: async () => { busy = true; render(); let e = null; for (const s of kept.filter(x => x.gen)) { e = await reprice(s, T, d); if (e) break; } busy = false; say(e ? friendly(e) : 'Prices updated for today’s market. Stock left on the shelves is unchanged.', !e); await H.reload(); } }, 'Update their prices'),
        el('button', { class: 'btn small', disabled: busy, onclick: async () => { busy = true; render(); let e = null; for (const s of kept.filter(x => x.gen)) { e = await restock(s, T, d); if (e) break; } busy = false; say(e ? friendly(e) : 'Restocked at today’s prices.', !e); await H.reload(); } }, 'Restock them now')) : null,
      el('h3', {}, 'Generate a shop'),
      el('div', { class: 'mk-grid' }, lab('Kind of shop', el('select', { class: 'select', onchange: e => { genType = e.target.value; } }, ...SHOP_TYPES.map(s => el('option', { value: s.id, selected: s.id === genType }, s.name))))),
      el('div', { class: 'tb-actions' }, el('button', { class: 'btn small primary', onclick: () => { preview = genShop(T, genType); render(); } }, 'Generate')),
      pv);

    const del = async () => {
      if (confirmDel !== t.id) { confirmDel = t.id; render(); return; }
      busy = true; render();
      const r = await sb().from('market_towns').delete().eq('id', t.id);
      busy = false; confirmDel = '';
      if (r.error) { say(friendly(r.error)); render(); return; }
      towns = towns.filter(x => x.id !== t.id); say(`${t.name} deleted. Its shops are still on the Shops page, no longer tied to a town.`, true);
      await H.reload(); go({ pick: '' }, true);
    };
    box.replaceChildren(...[back,
      el('div', { class: 'd-kicker' }, el('span', {}, SIZES[T.size].name), el('span', { class: 'bs-fine' }, 'Only you see this page')),
      el('h1', { class: 'd-title' }, t.name),
      msgBox(), settings, evs, shopsSec, prices,
      el('div', { class: 'tb-actions' }, el('button', { class: 'btn small danger', disabled: busy, onclick: del }, confirmDel === t.id ? 'Delete the town? Its shops stay.' : 'Delete the town'))].filter(Boolean));
    document.title = `${t.name} · Market · Player’s Handbook`;
    return true;
  }

  // a kept shop's line on its own page (DM): its town, keeper and when it next restocks
  function shopNote(s, c) {
    if (!admin() || !s.town_id) return null;
    const t = townOf(s.town_id), d = todayOf(c), C = CAL();
    const next = d == null ? null : (Math.floor(d / 7) + 1) * 7;
    return el('p', { class: 'bs-fine' }, t ? el('a', { class: 'at-link', href: '#tab=shops&pick=' + encodeURIComponent('town:' + t.id) }, t.name) : 'Its town', s.gen ? `: ${typeOf(s.gen.type).name}, restocks every Cemesday${next != null && C ? ` (next ${C.dateText(next)})` : ''}. Anything you add by hand stays put.` : '.');
  }

  /* ---------- between sessions (v81) ----------
     The Session screen's Shops card (or posting the recap, if the DM ticks it) restocks every shop in the campaign and
     moves the market on a step: each town's prices wander a little (as a week of drift does), every kept shop gets a
     fresh shelf at the new prices, and lines the DM stocked by hand fill back up to the number they were given
     (shop_stock.full_qty). What changed is kept in dm_store ("restock:<campaign>") for the card. */
  const RS = {};   // campaign → { busy, data: { at, lines, auto } }
  async function rsLoad(c) {
    const x = RS[c] || (RS[c] = { busy: false, data: null });
    if (x.busy || x.data) return x;
    x.busy = true;
    const r = await sb().from('dm_store').select('data').eq('key', 'restock:' + c).maybeSingle();
    x.busy = false;
    x.data = (!r.error && r.data && r.data.data) || { at: null, lines: [], auto: true };
    render();
    return x;
  }
  const rsSave = c => sb().from('dm_store').upsert({ key: 'restock:' + c, data: RS[c].data });
  async function betweenSessions(c) {
    if (!(await ensureItems())) return 'The item list didn’t load, so nothing was restocked.';
    const d = todayOf(c);
    const [tw, sh] = await Promise.all([sb().from('market_towns').select('*').eq('campaign_id', c), sb().from('shops').select('*').eq('campaign_id', c)]);
    if (sh.error) return friendly(sh.error);
    const T = tw.error ? [] : (tw.data || []).map(x => ({ ...x, data: tidy(x.data) }));
    const lines = [];
    // each town's market wanders a step
    for (const t of T) {
      const before = { ...t.data.manual }, moved = [];
      for (const k of catKeys()) { let v = (t.data.manual[k] || 0) * 0.8 + gauss() * 5; v = Math.round(v / 5) * 5; t.data.manual[k] = Math.max(-50, Math.min(100, v)); const dlt = t.data.manual[k] - (before[k] || 0); if (Math.abs(dlt) >= 5) moved.push([k, dlt]); }
      const r = await sb().from('market_towns').update({ data: t.data }).eq('id', t.id);
      if (r.error) return friendly(r.error);
      moved.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
      if (moved.length) lines.push(`${t.name}: ${moved.slice(0, 4).map(([k, v]) => `${catName(k).toLowerCase()} ${v > 0 ? 'up' : 'down'} ${Math.abs(v)}%`).join(', ')}${moved.length > 4 ? ` and ${moved.length - 4} more` : ''}`);
    }
    const shops = sh.data || [];
    const ids = shops.map(x => x.id);
    let refilled = 0, fresh = 0;
    // kept shops: a fresh shelf (a different draw from the weekly one) at the new prices
    const salt = Date.now().toString(36);
    for (const sp of shops.filter(x => x.gen && x.town_id)) {
      const t = T.find(x => x.id === sp.town_id); if (!t) continue;
      const del = await sb().from('shop_stock').delete().eq('shop_id', sp.id).eq('gen', true);
      if (del.error) return friendly(del.error);
      const rows = stockRows(sp.id, t.data, sp.gen, salt + ':' + sp.id, d);
      if (rows.length) { const ins = await sb().from('shop_stock').insert(rows); if (ins.error) return friendly(ins.error); }
      fresh++;
    }
    // lines stocked by hand fill back up
    if (ids.length) {
      const k = await sb().from('shop_stock').select('id, qty, full_qty, gen').in('shop_id', ids).eq('gen', false);
      if (!k.error) {
        for (const x of k.data || []) if (x.full_qty != null && x.qty != null && x.qty < x.full_qty) { const u = await sb().from('shop_stock').update({ qty: x.full_qty }).eq('id', x.id); if (!u.error) refilled++; }
      } else if (/full_qty/.test(String(k.error.message || ''))) lines.push('Run the latest supabase/setup.sql so shops stocked by hand fill back up too');
    }
    const head = `${fresh} kept shop${fresh === 1 ? '' : 's'} restocked${refilled ? `, ${refilled} hand-stocked line${refilled === 1 ? '' : 's'} filled back up` : ''}`;
    const x = await rsLoad(c);
    x.data = { ...x.data, at: new Date().toISOString(), day: d, lines: [head, ...lines] };
    await rsSave(c);
    if (H.shops() && ids.length) await H.reload();
    return `Done: ${head}.`;
  }
  let rsMsg = '', rsBusy = false;
  function restockBody(c) {
    if (!c) return null;
    const x = RS[c];
    if (!x || !x.data) { rsLoad(c); return el('p', { class: 'bs-fine' }, 'Opening the shops…'); }
    const D = x.data;
    const go2 = async () => { rsBusy = true; rsMsg = 'Restocking…'; render(); try { rsMsg = await betweenSessions(c); } catch (e) { rsMsg = friendly(e); } rsBusy = false; render(); };
    return el('div', { class: 'rst-sess' },
      el('p', { class: 'bs-fine' }, 'Between sessions the shops restock and each town’s prices move a little.'),
      D.at ? el('div', {}, el('p', { class: 'bs-fine' }, `Last done ${new Date(D.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}${D.day != null && CAL() ? ` (${CAL().short(D.day)} in the world)` : ''}:`),
        el('ul', { class: 'rst-lines' }, ...(D.lines || []).map(t => el('li', {}, t)))) : null,
      el('div', { class: 'cc-row' }, el('button', { type: 'button', class: 'btn small', disabled: rsBusy, onclick: go2 }, 'Restock the shops now')),
      el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: D.auto !== false, onchange: async e => { D.auto = e.target.checked; await rsSave(c); render(); } }), 'Do it when I post the recap'),
      rsMsg ? el('p', { class: 'bs-fine', role: 'status' }, rsMsg) : null);
  }
  async function restockPosted(c) {
    const x = await rsLoad(c);
    if (x.data && x.data.auto === false) return;
    try { rsMsg = await betweenSessions(c); } catch (e) { rsMsg = friendly(e); }
    render();
  }

  return { listBox, pane, shopNote, catchUp, betweenSessions, restockBody, restockPosted, priceFor, genShop, toughName: v => (TOUGH.find(x => x[0] === (v | 0)) || TOUGH[2])[1], _test: { tidy, passDays, weekQty, marketTotal, round } };
};
