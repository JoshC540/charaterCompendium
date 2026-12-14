/* Crafting: an estimate of what it costs to have an item made, or to make it yourself, and what it's worth.
   A simpler, player-facing version of the Market Price Ledger's commission calculator, using the same item list,
   recipes and maths, priced for an ordinary market (your DM may adjust prices for the town you're in).
   Enchantments and stored spells follow the ledger too: each uses a reagent of its tier; a hired enchanter adds a fee,
   while a party member pays only the reagent and spends casts one tier higher, within the daily casting limits. */
window.HandbookCraft = function (H) {
  'use strict';
  const { el, state, render } = H;

  let data = null, loading = false, failed = false;
  const S = { item: 'longsword', q: 2, mats: {}, artisan: '', qty: 1, rent: true, tools: {}, rank: 1, ench: [], spell: { name: '', tier: 0, kind: 'single', n: 3, own: false }, limits: [0, 10, 6, 3, 2, 1] };
  try { Object.assign(S, JSON.parse(localStorage.getItem('hb-craft') || '{}')); } catch (e) { /* defaults */ }
  // a shared estimate: #tab=craft&cf=... sets the choices (and is then kept like your own)
  try {
    const cf = new URLSearchParams(location.hash.slice(1)).get('cf');
    if (cf) {
      const j = JSON.parse(cf);
      Object.assign(S, { item: String(j.i || S.item), q: +j.q || S.q, qty: +j.n || 1, mats: j.m || {}, rent: !!j.r, tools: j.t || {}, artisan: j.a || '', rank: +j.k || 1, ench: Array.isArray(j.e) ? j.e : [], spell: j.s && typeof j.s === 'object' ? j.s : S.spell });
      try { localStorage.setItem('hb-craft', JSON.stringify(S)); } catch (e) { /* this visit only */ }
      const h = new URLSearchParams(location.hash.slice(1)); h.delete('cf');   // so a reload keeps your own changes
      history.replaceState(null, '', `${location.pathname}${location.search}#${h.toString()}`);
    }
  } catch (e) { /* a broken link: keep the saved choices */ }
  if (typeof S.artisan !== 'string') S.artisan = '';          // older saves kept a yes/no here
  if (!S.tools || typeof S.tools !== 'object') S.tools = {};
  S.rank = Math.max(1, Math.min(5, +S.rank || 1));
  if (!Array.isArray(S.ench)) S.ench = [];
  S.ench = S.ench.filter(e => e && typeof e === 'object').slice(0, 4);
  if (!S.spell || typeof S.spell !== 'object') S.spell = { name: '', tier: 0, kind: 'single', n: 3, own: false };
  if (!Array.isArray(S.limits) || S.limits.length !== 6) S.limits = [0, 10, 6, 3, 2, 1];
  const save = () => { try { localStorage.setItem('hb-craft', JSON.stringify(S)); } catch (e) { /* this visit only */ } };

  // the ledger's constants (Market Price Ledger, crafting tab)
  const RARITY = ['Staple', 'Common', 'Uncommon', 'Rare', 'Very rare', 'Legendary'];
  const QUALITY_TIME = [0.3, 0.5, 1, 1.5, 2, 4, 8, 16];
  const EXOTIC_METAL = 'Exotic metal smithing (per item)', EXOTIC_WOOD = 'Rare-wood carving (per item)';
  /* What a merchant pays for something you made: most of what its materials (and any forge or service fees) are worth,
     and a share of the workmanship that grows with your rank, since a known hand's work sells closer to its worth. */
  const RANKS = ['', 'Trained', 'Expert', 'Master', 'Grandmaster', 'Legendary'];
  const MAT_SHARE = 0.8, WORK_SHARE = [0, 0.5, 0.6, 0.7, 0.8, 0.9];
  // the smith's own expert work on exotic metal or rare wood: part of a commission's price, but yours to do if you make it
  const SKILLED = new Set([EXOTIC_METAL, EXOTIC_WOOD]);
  // anything paid by the day can be paid daily, or in passes: a week for 5 days' price, 30 days for 18 days' price
  const PASSES = [{ days: 30, price: 18, name: 'month pass' }, { days: 7, price: 5, name: 'week pass' }];
  function stay(days, daily) {
    let best = null;
    for (let m = 0; m <= Math.ceil(days / 30); m++) {
      const r1 = Math.max(0, days - 30 * m);
      for (let w = 0; w <= Math.ceil(r1 / 7); w++) {
        const r = Math.max(0, r1 - 7 * w), cost = (m * PASSES[0].price + w * PASSES[1].price + r) * daily;
        if (!best || cost < best.cost - 0.5) best = { cost, m, w, r };
      }
    }
    const bits = [best.m && plural(best.m, 'month pass'), best.w && plural(best.w, 'week pass'), best.r > 0 && (best.m || best.w ? `and ${when(best.r)}` : when(best.r))].filter(Boolean);
    return { cost: best.cost, label: bits.join(', ').replace(', and', ' and'), passes: !!(best.m || best.w) };
  }
  const GROUP_NAME = { weapons: 'Weapons', armour: 'Armour', clothing: 'Clothing', _vessel: 'Spell vessels' };
  // which Crafting skill (Advancement) works each material, and the tools it needs from the item list
  const BOWYER = /bow|arrows|bolts/;
  const skillFor = (c, itemId) => c === 'metal' ? ['Smithing', "Smith's tools"]
    : c === 'wood' ? (BOWYER.test(itemId) ? ['Fletching & Bowyery', "Woodcarver's tools"] : ['Woodworking', "Carpenter's tools"])
    : c === 'leather' ? ['Leatherworking', "Leatherworker's tools"] : ['Textiles', "Weaver's tools"];
  const HIRE_SHARE = 0.1;   // hiring tools: about a tenth of their price a week

  /* Enchantments (the ledger's): price and working days per tier, how it works, extra enchantments on one item, slots by
     quality (plus one for a few magic metals and woods), and materials that make enchanting easier or harder. */
  const ENCH_TIERS = [
    { n: 'minor', cp: 50000, d: 3 }, { n: 'lesser', cp: 150000, d: 7 }, { n: 'greater', cp: 500000, d: 14 },
    { n: 'major', cp: 2000000, d: 30 }, { n: 'superior', cp: 10000000, d: 90 }, { n: 'heroic', cp: 50000000, d: 180 },
    { n: 'mythic', cp: 200000000, d: 270 }, { n: 'legendary', cp: 1000000000, d: 540 }, { n: 'divine', cp: 5000000000, d: 1000 }];
  const PLAYER_MAX_TIER = 6;   // players reach tier 6 spells for now; tiers 7–9 need an NPC, divine or found source
  const REAG_CP = [15000, 45000, 150000, 600000, 3000000, 15000000, 60000000, 300000000, 1500000000];
  const REAG_NAME = ['Basic', 'Refined', 'Potent', 'Greater', 'Superior', 'Heroic', 'Mythic', 'Legendary', 'Divine'];
  const ENCH_KINDS = [
    { id: 'perm', n: 'Permanent (always on)', m: 1, t: 1 }, { id: 'recharge', n: 'Rechargeable (uses per day or rest)', m: 0.6, t: 0.8 },
    { id: 'charges', n: 'Limited charges (no recharge)', m: null, t: 0.5 }, { id: 'single', n: 'Single use', m: 0.1, t: 0.25 }];
  const ENCH_STACK = [1, 1.5, 2, 3];
  const SLOTS_Q = [0, 0, 1, 1, 2, 2, 3, 4];
  const ENCH_SLOT = new Set(['Orichalcum', 'Runeforged Steel', 'Mageweave', 'Witchwood', 'Eternium']);
  const ENCH_AFF = { Orichalcum: 0.75, 'Runeforged Steel': 0.75, Mageweave: 0.8, Witchwood: 0.8, Witchiron: 0.85, Aeltherion: 0.85, Electrum: 0.9, Celestium: 0.9, Luminite: 0.9, Eternium: 0.9,
    Voidsteel: 2, Voidroot: 2, Oblivionite: 3, Duskiron: 1.5, 'Nethercore Metal': 1.5, 'Cold iron': 1.5 };
  // stored spells in a spell vessel: price and days per spell tier, how it's cast, and the highest tier each quality holds
  const SPELL_TIERS = [{ cp: 10000, d: 1 }, { cp: 40000, d: 2 }, { cp: 150000, d: 4 }, { cp: 600000, d: 7 }, { cp: 2500000, d: 14 }, { cp: 10000000, d: 30 },
    { cp: 50000000, d: 60 }, { cp: 250000000, d: 120 }, { cp: 1000000000, d: 240 }];
  const SPELL_KINDS = [{ id: 'single', n: 'Single use', t: 0.3 }, { id: 'charges', n: 'Charges, no recharge', t: 0.6 }, { id: 'daily', n: 'Uses per day', t: 1 }, { id: 'will', n: 'At will', t: 1.5 }];
  const VESSEL_MAXT = [-1, 0, 1, 2, 3, 5, 7, 8];
  const spellMult = sp => { const n = Math.max(1, sp.n | 0 || 1); return sp.kind === 'charges' ? Math.min(0.6, 0.08 * n) : sp.kind === 'daily' ? Math.min(1, 0.35 + 0.15 * (n - 1)) : sp.kind === 'will' ? 1 : 0.1; };
  const spellKindText = sp => { const n = Math.max(1, sp.n | 0 || 1); return sp.kind === 'charges' ? `${n} charge${n === 1 ? '' : 's'}` : sp.kind === 'daily' ? `${n} use${n === 1 ? '' : 's'} a day` : sp.kind === 'will' ? 'at will' : 'single use'; };
  const enchKind = e => ENCH_KINDS.find(k => k.id === e.kind) || ENCH_KINDS[0];
  function enchMult(e) { const k = enchKind(e); let m = k.id === 'charges' ? Math.min(0.6, 0.08 * Math.max(1, e.charges | 0 || 1)) : k.m; if (e.cond) m *= 0.6; if (e.draw) m *= 0.7; return { m, k }; }
  /* each enchantment (or the stored spell): the hired enchanter's fee, the reagent, the days, and for a party member
     the casts (tier N uses tier N+1 casts) spread over the daily limit */
  function enchantsOf(o, base, mats) {
    const limits = Array.isArray(o.limits) && o.limits.length === 6 ? o.limits : [0, 10, 6, 3, 2, 1];
    const aff = mats.reduce((a, x) => a * (ENCH_AFF[matName(x.m)] || 1), 1);
    const party = (ti, d, k) => { const casts = Math.max(1, Math.ceil(d * k.t)), lim = limits[ti + 1] | 0, days = lim > 0 ? Math.max(1, Math.ceil(casts / lim)) : 1; return { casts, tier: ti + 2, lim, days }; };
    let list;
    if (base.vessel) {
      const sp = o.spell || {}, mx = VESSEL_MAXT[o.q];
      if (mx < 0 || !String(sp.name || '').trim()) return { list: [], aff };
      const ti = Math.max(0, Math.min(8, sp.tier | 0)), T = SPELL_TIERS[ti], k = SPELL_KINDS.find(x => x.id === sp.kind) || SPELL_KINDS[0];
      const own = !!sp.own && ti + 1 < PLAYER_MAX_TIER;
      list = [{ spell: true, ti, name: sp.name, label: `tier ${ti + 1} spell, ${spellKindText(sp)}`, fee: T.cp * spellMult(sp) * aff, reagent: REAG_CP[ti],
        own, ownAsked: !!sp.own, party: own ? party(ti, T.d, k) : null, days: T.d * k.t, over: ti > mx, beyond: ti >= PLAYER_MAX_TIER }];
    } else {
      list = (o.ench || []).map(e => {
        const ti = Math.max(0, Math.min(8, e.tier | 0)), t = ENCH_TIERS[ti], mm = enchMult(e);
        const own = !!e.own && ti + 1 < PLAYER_MAX_TIER;
        const tags = [mm.k.id === 'charges' ? `${Math.max(1, e.charges | 0 || 1)} charges` : mm.k.n.split(' (')[0].toLowerCase()];
        if (e.cond) tags.push('only in certain conditions'); if (e.draw) tags.push('with a drawback');
        return { ti, name: e.name || '', label: `tier ${ti + 1} ${t.n}, ${tags.join(', ')}`, fee: Math.max(0, t.cp - REAG_CP[ti]) * mm.m, reagent: REAG_CP[ti], own, ownAsked: !!e.own, party: own ? party(ti, t.d, mm.k) : null, days: t.d * mm.k.t, beyond: ti >= PLAYER_MAX_TIER };
      });
      // the dearest first: each extra enchantment on one item costs more (×1.5, ×2, ×3)
      list.sort((a, b) => b.fee - a.fee);
      list.forEach((x, i) => { x.stack = ENCH_STACK[Math.min(i, ENCH_STACK.length - 1)]; x.fee *= x.stack * aff; });
    }
    return { list, aff };
  }
  const slotsOf = (o, mats) => SLOTS_Q[o.q] + (mats.some(x => ENCH_SLOT.has(matName(x.m))) ? 1 : 0);

  function load() {
    if (loading || data) return;
    loading = true;
    (window.hbItems ? window.hbItems() : fetch('content/items.json').then(r => r.json())).then(j => {
      const byId = new Map(j.items.map(i => [i.id, i]));
      const byName = new Map(j.items.map(i => [i.name, i]));
      data = { ...j, byId, byName };
      // an item taken out of the list (Edit content): start on one that's still there
      if (!byId.get(S.item) || !(j.recipes || {})[S.item]) S.item = Object.keys(j.recipes || {}).find(k => byId.get(k)) || S.item;
      loading = false;
      if (state.tab === 'craft') render();
    }).catch(() => { loading = false; failed = true; if (state.tab === 'craft') render(); });
  }

  const DEN = [['pp', 1000000], ['gp', 10000], ['sp', 100], ['cp', 1]];
  function coins(cp) {
    let n = Math.max(0, Math.round(cp));
    if (!n) return '0 cp';
    const out = [];
    for (const [k, v] of DEN) { const c = Math.floor(n / v); if (c) { out.push(`${c.toLocaleString('en-GB')} ${k}`); n -= c * v; } }
    return out.slice(0, 3).join(' ');   // three denominations at most: the rest is small change
  }
  const perKg = i => i.cp / (i.kg || 1);
  const matName = m => m.name.replace(/\s*\((1 kg|1 lb|1 sq yd|1 yd)\)$/, '').replace(/ (ingot|plank|stave)$/, '');
  const when = d => d <= 0.5 ? 'half a day' : d < 1.5 ? '1 day' : d < 14 ? `${Math.round(d)} days` : d < 60 ? `${Math.round(d / 7)} weeks` : d < 540 ? `${Math.round(d / 30)} months` : `${Math.round(d / 365 * 2) / 2} years`;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : w.endsWith('s') ? 'es' : 's'}`;

  // the skills this item needs, each with its tools, in recipe order
  function skillsOf(rec, o = S) {
    const out = [];
    for (const c of data.materialOrder) {
      if (!rec[c]) continue;
      const [skill, toolName] = skillFor(c, o.item);
      const tool = data.byName.get(toolName);
      const have = out.find(s => s.skill === skill);
      if (have) have.mats.push(c); else out.push({ skill, tool, mats: [c] });
    }
    return out;
  }

  // the estimate for a set of choices (o: the page's own, or Downtime's for a character's crafting)
  function calc(o = S) {
    const D = data, base = D.byId.get(o.item), rec = D.recipes[o.item];
    if (!base || !rec) return null;
    const q = D.qualities[o.q] || D.qualities[2];
    const skills = skillsOf(rec, o);
    const art = skills.some(s => s.skill === o.artisan) ? o.artisan : '';   // remembered per skill, used only if this item needs it
    let std = 0, kgTot = 0, matTotal = 0, ownMats = 0, diff = 1;
    const mats = [], needs = [], notes = [];
    for (const c of D.materialOrder) {
      if (!rec[c]) continue;
      const sd = D.byId.get(D.standardMaterials[c]);
      let m = D.byId.get((o.mats || {})[c]);
      if (!m || m.mat !== c) m = sd;
      const kg = rec[c];
      kgTot += kg; std += kg * perKg(sd);
      const cost = kg * perKg(m);
      matTotal += cost;
      // Artisan: work in your chosen Crafting skill costs half the materials
      const artisan = art && skillFor(c, o.item)[0] === art;
      ownMats += artisan ? cost / 2 : cost;
      mats.push({ c, kg, m, cost, artisan });
      diff = Math.max(diff, D.workmanship[m.tier] || 1);
      for (const n of m.needs || []) if (!needs.includes(n)) needs.push(n);
      if (c === 'metal' && m.tier >= 3 && !needs.includes(EXOTIC_METAL)) needs.push(EXOTIC_METAL);
      if (c === 'wood' && m.tier >= 3 && !needs.includes(EXOTIC_WOOD)) needs.push(EXOTIC_WOOD);
      // the main material's own effect on a weapon or armour (content/items.json "fx")
      const F = base.fight, fx = F && F.mat === c && m.fx && (F.kind === 'weapon' || F.kind === 'armour') ? m.fx[F.kind === 'weapon' ? 'w' : 'a'] : '';
      if (m.id !== sd.id && (m.note || fx)) notes.push([matName(m), [m.note, fx ? `On this ${F.kind === 'weapon' ? 'weapon' : 'armour'}: ${fx}` : ''].filter(Boolean).join(' ')]);
    }
    const labour = Math.max(base.cp * 0.3, base.cp - std);
    const work = labour * q.mult * diff;
    /* Time is kept in part days, not rounded up per item: rounding a one-day dagger up to two days at Good quality
       cost more forge rent than the better work earned, so better quality could make less profit. */
    const baseDays = Math.max(0.25, 0.6 * Math.sqrt(labour / 100));
    const days = baseDays * QUALITY_TIME[o.q] * diff;
    const n = Math.max(1, Math.min(100, o.qty | 0 || 1));
    // making it yourself: an Expert or better works in half the time (Soft skills: Expert)
    const rank = Math.max(1, Math.min(5, +o.rank || 1)), myDays = days * (rank >= 2 ? 0.5 : 1), allDays = myDays * n;
    /* Special work: a smith's exotic-metal or rare-wood work (skilled: you do it yourself if you make it),
       a service per item (dragonfire forging), or a place paid by the day (divine forge access). */
    const fees = needs.map(nm => { const sv = D.byName.get(nm); if (!sv || !sv.cp) return null;
      const daily = /\(day\)/i.test(nm), skilled = SKILLED.has(nm);
      const own = skilled ? null : daily ? stay(allDays, sv.cp) : { cost: sv.cp * n };
      return { name: nm, daily, skilled, cost: daily ? sv.cp * days : sv.cp, own }; }).filter(Boolean);
    const feeTotal = fees.reduce((a, f) => a + f.cost, 0);
    const skilledFees = fees.filter(f => f.skilled).reduce((a, f) => a + f.cost, 0);
    const ownFees = fees.reduce((a, f) => a + (f.own ? f.own.cost : 0), 0);
    // enchantments: the commission pays the enchanter's fee and the reagent; the value counts a hired enchanter's price
    const E = enchantsOf(o, base, mats);
    const enchCommission = E.list.reduce((a, x) => a + x.fee + x.reagent, 0);
    const enchOwn = E.list.reduce((a, x) => a + (x.own ? x.reagent : x.fee + x.reagent), 0);
    const enchDays = E.list.reduce((a, x) => a + x.days, 0), enchOwnDays = E.list.reduce((a, x) => a + (x.own ? x.party.days : x.days), 0);
    const commission = matTotal + work + feeTotal + enchCommission;
    // the workplace: a forge by the day (or passes), a workshop by the week
    const place = rec.metal ? { what: 'forge', item: D.byName.get('Forge rental (day)'), per: 1 }
      : { what: 'workshop', item: D.byName.get('Workshop rental (week)'), per: 7 };
    place.day = place.item ? place.item.cp / place.per : 0;
    const placeStay = place.per === 1 ? stay(allDays, place.day) : { cost: place.day * allDays, label: when(allDays) };
    const rent = o.rent ? placeStay.cost : 0;
    const weeks = Math.max(1, Math.ceil(allDays / 7));
    const tools = skills.filter(s => s.tool).map(s => {
      const how = (o.tools || {})[s.skill] || 'have';
      const hireWeek = Math.max(1, Math.round(s.tool.cp * HIRE_SHARE));
      return { ...s, how, hireWeek, cost: how === 'buy' ? s.tool.cp : how === 'hire' ? hireWeek * weeks : 0 };
    });
    const toolTotal = tools.reduce((a, t) => a + t.cost, 0);
    const own = ownMats * n + ownFees + rent + toolTotal + enchOwn * n;
    const kept = tools.reduce((a, t) => a + (t.how === 'buy' ? t.cost : 0), 0);   // bought tools are yours to keep
    const sells = MAT_SHARE * (matTotal + feeTotal - skilledFees + enchCommission) + WORK_SHARE[rank] * (work + skilledFees);
    // the rules: exotic metals are Grandmaster Smithing, ironwood and living wood Grandmaster Woodworking
    const warn = [];
    for (const x of mats) if (x.m.tier >= 3 && rank < 4) {
      const sk = skillFor(x.c, o.item)[0];
      if (sk === 'Smithing') warn.push(`Working ${matName(x.m)} needs Grandmaster Smithing.`);
      else if (sk === 'Woodworking') warn.push(`Working ${matName(x.m)} needs Grandmaster Woodworking.`);
    }
    return { base, q, mats, work, diff, fees, feeTotal, ownFees, matTotal, ownMats, commission, own, days: days + enchDays, myDays: myDays + enchOwnDays, allDays: allDays + enchOwnDays * n, weeks, n, place, placeStay, rent,
      ench: E.list, aff: E.aff, slots: slotsOf(o, mats), enchCommission, enchOwn,
      tools, toolTotal, kept, skills, art, rank, warn, value: commission, sells,
      kg: Math.max(kgTot, base.wt || 0), shelf: base.cp, notes };
  }

  function shareLink(btn) {
    const cf = JSON.stringify({ i: S.item, q: S.q, n: S.qty || 1, m: S.mats, r: S.rent ? 1 : 0, t: S.tools, a: S.artisan || '', k: S.rank, e: S.ench, s: S.spell });
    const url = `${location.origin}${location.pathname}#tab=craft&cf=${encodeURIComponent(cf)}`;
    const ok = () => { btn.textContent = 'Link copied'; setTimeout(() => { btn.textContent = 'Copy a link to this estimate'; }, 1500); };
    try { navigator.clipboard.writeText(url).then(ok, () => window.prompt('Copy this link', url)); } catch (e) { window.prompt('Copy this link', url); }
  }

  function renderList(box, meta) {
    meta.textContent = '';
    document.body.classList.add('cf-wide');
    if (!data) {
      if (!failed) load();
      box.replaceChildren(el('div', { class: 'empty' }, failed ? 'The item list didn’t load. Check your connection and reload.' : 'Opening the item list…'));
      return;
    }
    const D = data;
    // items that have a recipe, grouped
    const groups = new Map();
    for (const id of Object.keys(D.recipes)) {
      const it = D.byId.get(id); if (!it) continue;
      const g = it.vessel ? '_vessel' : it.cat;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(it);
    }
    if (!D.recipes[S.item]) S.item = 'longsword';
    const set = patch => { Object.assign(S, patch); save(); render(); };
    const itemSel = el('select', { class: 'select cf-item', id: 'cf-item', onchange: e => set({ item: e.target.value }) });
    for (const [g, list] of groups) {
      const og = el('optgroup', { label: GROUP_NAME[g] || (D.categories[g] || g) });
      for (const it of list) og.append(el('option', { value: it.id, selected: it.id === S.item }, it.name));
      itemSel.append(og);
    }
    const r = calc();
    const rec = D.recipes[S.item];
    const n = r.n;
    const matSel = c => {
      const all = D.items.filter(i => i.mat === c).sort((a, b) => perKg(a) - perKg(b));
      const cur = r.mats.find(x => x.c === c).m.id;
      const s = el('select', { class: 'select', id: `cf-mat-${c}`, onchange: e => { S.mats[c] = e.target.value; save(); render(); } });
      RARITY.forEach((t, ti) => {
        const list = all.filter(m => m.tier === ti);
        if (!list.length) return;
        const og = el('optgroup', { label: t });
        for (const m of list) og.append(el('option', { value: m.id, selected: m.id === cur }, `${matName(m)} · ${coins(perKg(m))}/kg`));
        s.append(og);
      });
      return el('div', { class: 'cf-field' }, el('label', { for: `cf-mat-${c}` }, D.materialLabels[c], el('span', { class: 'cf-kg' }, ` ${rec[c]} kg`)), s);
    };
    const quals = D.qualities.map((q, i) => [i, q]).filter(([i]) => i > 0);   // no one commissions a broken item

    // making it yourself: workplace, tools and the Artisan feat
    const seg = (label, value, on, onclick) => el('button', { type: 'button', class: 'chip' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick }, label);
    const toolRow = t => el('div', { class: 'cf-tool' },
      el('span', { class: 'cf-tool-name' }, t.tool.name, el('span', { class: 'cf-kg' }, ` for ${t.skill}`)),
      el('div', { class: 'cf-seg', role: 'group', 'aria-label': t.tool.name },
        seg('I have them', 'have', t.how === 'have', () => { S.tools[t.skill] = 'have'; save(); render(); }),
        seg(`Hire · ${coins(t.hireWeek)}/week`, 'hire', t.how === 'hire', () => { S.tools[t.skill] = 'hire'; save(); render(); }),
        seg(`Buy · ${coins(t.tool.cp)}`, 'buy', t.how === 'buy', () => { S.tools[t.skill] = 'buy'; save(); render(); })));
    const artisan = r.skills.length === 1
      ? el('label', { class: 'toggle cf-art' }, el('input', { type: 'checkbox', checked: r.art === r.skills[0].skill, onchange: e => set({ artisan: e.target.checked ? r.skills[0].skill : '' }) }), `I have the Artisan feat for ${r.skills[0].skill}`)
      : el('div', { class: 'cf-field' }, el('label', { for: 'cf-artisan' }, 'Artisan feat'),
        el('select', { class: 'select', id: 'cf-artisan', onchange: e => set({ artisan: e.target.value }) },
          el('option', { value: '', selected: !r.art }, 'I don’t have it for these skills'),
          ...r.skills.map(s => el('option', { value: s.skill, selected: r.art === s.skill }, `I have it for ${s.skill}`))));
    const own = el('fieldset', { class: 'cf-own' },
      el('legend', {}, 'If you make it yourself'),
      el('div', { class: 'cf-field' }, el('label', { for: 'cf-rank' }, `Your rank in ${r.skills.map(s => s.skill).join(' and ')}`),
        el('select', { class: 'select', id: 'cf-rank', onchange: e => set({ rank: +e.target.value }) },
          ...RANKS.slice(1).map((nm, i) => el('option', { value: String(i + 1), selected: r.rank === i + 1 }, nm))),
        el('p', { class: 'cf-hint' }, r.rank >= 2 ? 'Expert and up: the work takes half the time. ' : '', 'The higher your rank, the closer to its worth a merchant pays for your work.')),
      r.warn.length ? el('p', { class: 'notice cf-warn' }, r.warn.join(' ')) : null,
      el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: S.rent, onchange: e => set({ rent: e.target.checked }) }),
        `Rent a ${r.place.what}`, r.place.item ? el('span', { class: 'cf-kg' }, ` · ${coins(r.place.item.cp)} a ${r.place.per === 1 ? 'day' : 'week'}`) : null),
      ...r.tools.map(toolRow),
      artisan);

    // enchantments (or, for a spell vessel, the stored spell)
    const enchBox = (() => {
      const tierOpts = cur => ENCH_TIERS.map((t, i) => el('option', { value: String(i), selected: i === (cur | 0) }, `Tier ${i + 1} · ${t.n}${i >= PLAYER_MAX_TIER ? ' (beyond players)' : ''}`));
      const upd = (e, patch) => { Object.assign(e, patch); save(); render(); };
      const ownNote = x => x && x.ownAsked && !x.own ? el('p', { class: 'notice cf-warn' }, `A party member would need tier ${x.ti + 2} casts, which players can’t reach yet, so this is priced as a hired enchanter.`) : null;
      const limitsBox = () => el('details', { class: 'cf-limits' }, el('summary', {}, 'Daily casting limits'),
        el('div', { class: 'cf-lim-row' }, ...[1, 2, 3, 4, 5, 6].map(n => el('label', {}, `Tier ${n}`, el('input', { type: 'number', min: '0', max: '99', value: String(S.limits[n - 1] | 0), 'aria-label': `Tier ${n} casts a day`, onchange: e => { S.limits[n - 1] = Math.max(0, Math.min(99, parseInt(e.target.value, 10) || 0)); save(); render(); } })))),
        el('p', { class: 'cf-hint' }, 'From the subclass rules: tier 1 has no limit (0 here), then 10, 6, 3, 2 and 1 a day. Druids get 9 and 5 at tiers 2 and 3. A tier N enchantment uses tier N+1 casts and one reagent of tier N.'));
      if (r.base.vessel) {
        const sp = S.spell, mx = VESSEL_MAXT[S.q], counted = sp.kind === 'charges' || sp.kind === 'daily', x = r.ench[0];
        return el('fieldset', { class: 'cf-own cf-ench' }, el('legend', {}, 'Stored spell'),
          mx < 0 ? el('p', { class: 'cf-hint' }, 'A broken vessel can’t hold a spell.') : [
            el('p', { class: 'cf-hint' }, `${r.q.name} vessels hold spells up to tier ${mx + 1}.`),
            el('div', { class: 'cf-field' }, el('label', { for: 'cf-sp-name' }, 'Spell'), el('input', { type: 'text', id: 'cf-sp-name', maxlength: '40', placeholder: 'e.g. Fireball', value: sp.name || '', onchange: e => upd(sp, { name: e.target.value.trim() }) })),
            el('div', { class: 'cf-row2' },
              el('select', { class: 'select', 'aria-label': 'Spell tier', onchange: e => upd(sp, { tier: +e.target.value }) }, ...SPELL_TIERS.map((t, i) => el('option', { value: String(i), selected: i === (sp.tier | 0) }, `Tier ${i + 1} spell${i >= PLAYER_MAX_TIER ? ' (beyond players)' : ''}`))),
              el('select', { class: 'select', 'aria-label': 'How it’s cast', onchange: e => upd(sp, { kind: e.target.value }) }, ...SPELL_KINDS.map(k => el('option', { value: k.id, selected: k.id === sp.kind }, k.n)))),
            counted ? el('label', { class: 'cf-field cf-qty' }, el('span', { class: 'cf-lbl' }, sp.kind === 'charges' ? 'Charges' : 'Uses a day'), el('input', { type: 'number', min: '1', max: sp.kind === 'charges' ? '50' : '10', value: String(sp.n || 3), onchange: e => upd(sp, { n: Math.max(1, parseInt(e.target.value, 10) || 1) }) })) : null,
            el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: !!sp.own, onchange: e => upd(sp, { own: e.target.checked }) }), ` A party caster casts it in (tier ${(sp.tier | 0) + 2} casts and a reagent)`),
            (sp.tier | 0) > mx ? el('p', { class: 'notice cf-warn' }, `Raise the quality to store a tier ${(sp.tier | 0) + 1} spell.`) : null,
            ownNote(x), sp.own ? limitsBox() : null]);
      }
      const free = r.slots - S.ench.length;
      return el('fieldset', { class: 'cf-own cf-ench' }, el('legend', {}, 'Enchantments'),
        el('p', { class: 'cf-hint' }, r.slots ? `${r.q.name} work holds ${plural(r.slots, 'enchantment')}${r.slots > SLOTS_Q[S.q] ? ', one more for its material' : ''}. Each needs a reagent of its tier.` : `${r.q.name} work can’t hold an enchantment. Good quality and up can.`),
        ...S.ench.map((e, i) => {
          const x = r.ench.find(y => y.name === (e.name || '') && y.ti === (e.tier | 0)) || null;
          return el('div', { class: 'cf-ench-one' },
            el('div', { class: 'cf-row2' },
              el('input', { type: 'text', maxlength: '40', placeholder: 'Name, e.g. Keen Edge', value: e.name || '', 'aria-label': `Enchantment ${i + 1} name`, onchange: ev => upd(e, { name: ev.target.value.trim() }) }),
              el('button', { type: 'button', class: 'mini danger', onclick: () => { S.ench.splice(i, 1); save(); render(); } }, 'Remove')),
            el('div', { class: 'cf-row2' },
              el('select', { class: 'select', 'aria-label': `Enchantment ${i + 1} tier`, onchange: ev => upd(e, { tier: +ev.target.value }) }, ...tierOpts(e.tier)),
              el('select', { class: 'select', 'aria-label': `Enchantment ${i + 1}: how it works`, onchange: ev => upd(e, { kind: ev.target.value }) }, ...ENCH_KINDS.map(k => el('option', { value: k.id, selected: k.id === (e.kind || 'perm') }, k.n)))),
            e.kind === 'charges' ? el('label', { class: 'cf-field cf-qty' }, el('span', { class: 'cf-lbl' }, 'Charges'), el('input', { type: 'number', min: '1', max: '50', value: String(e.charges || 3), onchange: ev => upd(e, { charges: Math.max(1, parseInt(ev.target.value, 10) || 1) }) })) : null,
            el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: !!e.cond, onchange: ev => upd(e, { cond: ev.target.checked }) }), ' Only works in certain conditions (−40%)'),
            el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: !!e.draw, onchange: ev => upd(e, { draw: ev.target.checked }) }), ' Has a drawback (−30%)'),
            el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: !!e.own, onchange: ev => upd(e, { own: ev.target.checked }) }), ` A party member enchants it (tier ${(e.tier | 0) + 2} casts and a reagent)`),
            ownNote(x));
        }),
        el('button', { type: 'button', class: 'btn small', disabled: free <= 0, onclick: () => { S.ench.push({ name: '', tier: 0, kind: 'perm' }); save(); render(); } }, free > 0 ? '+ Add an enchantment' : 'No free slots'),
        S.ench.some(e => e.own) ? limitsBox() : null,
        r.aff !== 1 && S.ench.length ? el('p', { class: 'cf-hint' }, `Its materials make enchanting ${r.aff < 1 ? 'easier' : 'harder'}: ×${r.aff.toFixed(2)} on the enchanter’s fees.`) : null);
    })();
    // the enchantment lines in each table
    const reagentOf = x => `${REAG_NAME[x.ti]} enchanting reagent`;
    const enchRows = mine => r.ench.flatMap(x => {
      const nm = x.spell ? `${x.name || 'Stored spell'} (${x.label})` : `${x.name || 'Enchantment'} (${x.label}${x.stack > 1 ? `, extra ×${x.stack}` : ''})`;
      if (mine && x.own) return [row('Reagent', `${reagentOf(x)} for ${x.name || 'the enchantment'}; you spend ${plural(x.party.casts, `tier ${x.party.tier} cast`)}${x.party.lim ? ` at ${x.party.lim} a day, ${when(x.party.days)}` : ''}`, x.reagent * n)];
      return [row(x.spell ? 'Storing the spell' : 'Enchanter’s fee', nm, x.fee * n), row('Reagent', reagentOf(x), x.reagent * n)];
    });

    const form = el('section', { class: 'cf-form' },
      el('div', { class: 'cf-field' }, el('label', { for: 'cf-item' }, 'Item'), itemSel),
      ...D.materialOrder.filter(c => rec[c]).map(matSel),
      el('div', { class: 'cf-field' }, el('span', { class: 'cf-lbl' }, 'Quality'),
        el('div', { class: 'cf-quals', role: 'group', 'aria-label': 'Quality' }, ...quals.map(([i, q]) => el('button', {
          type: 'button', class: 'chip' + (S.q === i ? ' on' : ''), 'aria-pressed': String(S.q === i), title: q.note, onclick: () => set({ q: i }),
        }, q.name))),
        el('p', { class: 'cf-hint' }, r.q.note)),
      el('label', { class: 'cf-field cf-qty' }, el('span', { class: 'cf-lbl' }, 'How many'),
        el('input', { type: 'number', min: '1', max: '100', step: '1', inputmode: 'numeric', value: String(S.qty || 1), onchange: e => set({ qty: Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 1)) }) })),
      own, enchBox);

    const fancy = r.mats.filter(x => x.m.id !== D.standardMaterials[x.c]).map(x => matName(x.m));
    const title = `${r.q.name} ${r.base.name.charAt(0).toLowerCase()}${r.base.name.slice(1)}${fancy.length ? ` (${fancy.join(', ')})` : ''}`;
    const stat = (k, v, sub) => el('div', { class: 'stat' }, el('span', { class: 'k' }, k), el('span', { class: 'v' }, v), sub ? el('span', { class: 'cf-sub' }, sub) : null);
    const profit = r.sells * n - (r.own - r.kept);
    const row = (k, text, cost) => el('tr', {}, el('td', {}, el('span', { class: 'cf-k' }, k), text ? ` ${text}` : ''), el('td', { class: 'num' }, coins(cost)));
    const res = el('section', { class: 'cf-result', 'aria-live': 'polite' },
      el('div', { class: 'd-kicker' }, el('span', { class: 'badge prime' }, 'Estimate'), n > 1 ? `${n} of them` : 'One item'),
      el('h2', { class: 'cf-title' }, title),
      el('p', { class: 'cf-est' }, 'Every figure here is an estimate for an ordinary market. Your DM sets the real price. ',
        el('button', { class: 'linkbtn cf-share', title: 'Copy a link that opens this exact estimate', onclick: e => shareLink(e.currentTarget) }, 'Copy a link to this estimate')),
      el('div', { class: 'stats cf-stats' },
        stat('Commission (est.)', `≈ ${coins(r.commission * n)}`, n > 1 ? `${coins(r.commission)} each` : null),
        stat('Make it (est.)', `≈ ${coins(r.own)}`, n > 1 ? 'for all of them' : null),
        stat('Value (est.)', `≈ ${coins(r.value * n)}`, 'what it’s worth'),
        stat('Merchant pays (est.)', `≈ ${coins(r.sells * n)}`, `if you make and sell it, as ${/^[AEIOU]/.test(RANKS[r.rank]) ? 'an' : 'a'} ${RANKS[r.rank]}`),
        stat('Time', `about ${when(r.days * n)}`, r.myDays !== r.days ? `${when(r.allDays)} if you make it` : n > 1 ? `${when(r.days)} each` : null),
        stat('Weight', `${(r.kg * n < 10 ? (r.kg * n).toFixed(1) : Math.round(r.kg * n).toLocaleString('en-GB'))} kg`)),
      el('h3', { class: 'cf-h' }, 'Commissioning it'),
      el('div', { class: 'prose' }, el('div', { class: 'table-wrap' }, el('table', { class: 'cf-table' },
        el('tbody', {},
          ...r.mats.map(x => row(D.materialLabels[x.c], `${matName(x.m)}, ${x.kg} kg`, x.cost * n)),
          row('Workmanship', `${r.q.name} ×${r.q.mult.toLocaleString('en-GB')}${r.diff > 1 ? `, difficult material ×${r.diff}` : ''}`, r.work * n),
          ...r.fees.map(f => row('Special work', f.daily ? `${f.name}, ${when(r.days)}` : f.name, f.cost * n)),
          ...enchRows(false),
          el('tr', { class: 'tot' }, el('td', {}, 'Estimated total'), el('td', { class: 'num' }, coins(r.commission * n))))))),
      el('h3', { class: 'cf-h' }, 'Making it yourself'),
      el('div', { class: 'prose' }, el('div', { class: 'table-wrap' }, el('table', { class: 'cf-table cf-own-t' },
        el('tbody', {},
          ...r.mats.map(x => row(D.materialLabels[x.c], `${matName(x.m)}${x.artisan ? ', half for Artisan' : ''}`, (x.artisan ? x.cost / 2 : x.cost) * n)),
          ...r.fees.map(f => f.skilled ? row('Special work', `${f.name.replace(/ \(per item\)$/, '')}: you do it yourself`, 0)
            : row('Special work', f.daily ? `${f.name.replace(/ \(day\)$/, '')}, ${f.own.label}` : f.name, f.own.cost)),
          r.rent ? row(`${r.place.what} rent`, r.placeStay.label, r.rent) : null,
          ...r.tools.filter(t => t.cost).map(t => row(t.tool.name, t.how === 'buy' ? 'bought, yours to keep' : `hired, ${plural(r.weeks, 'week')}`, t.cost)),
          ...enchRows(true),
          el('tr', { class: 'tot' }, el('td', {}, 'Estimated total'), el('td', { class: 'num' }, coins(r.own))))))),
      el('p', { class: 'cf-note' }, `There are no wages, since you do the work, but you need the skill${S.rent ? '' : ` and your own ${r.place.what}`}. `, profit >= 0
          ? `Made and sold to a merchant, ${n > 1 ? 'they’d' : 'it’d'} make about ${coins(profit)}${r.kept ? ', not counting the tools you keep' : ''}.`
          : `Made and sold to a merchant, ${n > 1 ? 'they’d' : 'it’d'} lose about ${coins(-profit)}${r.kept ? ', not counting the tools you keep' : ''}.`),
      r.notes.length ? el('div', { class: 'cf-notes' }, el('h3', {}, 'About the materials'), ...r.notes.map(([nm, t]) => el('p', {}, el('strong', {}, nm + '. '), t))) : null,
      el('p', { class: 'cf-fine' }, `An ordinary ${r.base.name.toLowerCase()} off the shelf: about ${coins(r.shelf)}. Prices are for an ordinary market; your DM may adjust them for the town. Hired tools are about a tenth of their price a week. Anything paid by the day can be paid with a week pass (5 days’ price) or a 30-day pass (18 days’ price), whichever is cheaper. A merchant pays about ${Math.round(MAT_SHARE * 100)}% of what the materials and enchantments are worth, and ${WORK_SHARE.slice(1).map((x, i) => `${Math.round(x * 100)}%`).join(', ').replace(/, ([^,]*)$/, ' or $1')} of the workmanship from a Trained to a Legendary maker. An enchanted item is worth the same whoever enchanted it. Reagents are at ordinary market prices: Basic 1.5 gp up to Divine 1,500 pp.`));
    box.replaceChildren(el('div', { class: 'cf' },
      el('p', { class: 'd-note cf-intro' }, 'Pick an item, its materials and the quality you want, for an estimate of what it costs to have it made or to make it yourself, and what it’s worth.'),
      el('div', { class: 'cf-grid' }, form, res),
      Recipes ? Recipes.box(S.item) : null,
      Enchant ? Enchant.box() : null));
    document.title = 'Crafting · Player’s Handbook';
  }

  /* For Downtime: the item list and the same estimate for a character's own choices. opts: { item, q (quality index),
     mats: { metal: id, … }, qty, rank (1–5), rent, tools: { skill: 'have' | 'hire' | 'buy' }, artisan: skill }.
     Returns the estimate (own: what making it costs in copper, allDays: how long, items it needs…), or null until the
     item list has loaded. */
  // the enchanting table (enchant.js): the runes game; also gives the sheet its enchantment lines (window.hbEnchant)
  const Enchant = window.HandbookEnchant ? window.HandbookEnchant({ el, render, Notes: H.Notes, Creator: H.Creator, coins }) : null;
  if (Enchant) window.hbEnchant = Enchant;
  // recipes that must be found (recipes.js)
  const Recipes = window.HandbookRecipes ? window.HandbookRecipes({ el, render, Notes: H.Notes, data: () => data }) : null;

  const api = {
    ready: () => { if (!data) load(); return !!data; },
    data: () => data,
    estimate: opts => { if (!data) { load(); return null; } try { return calc({ item: 'longsword', q: 2, mats: {}, qty: 1, rank: 1, rent: true, tools: {}, artisan: '', ...opts }); } catch (e) { return null; } },
    skillsOf: item => data && data.recipes[item] ? skillsOf(data.recipes[item], { item }) : [],
    RANKS, when, coins, matName,
    // can this character make it? true, false, or null while their recipes load (recipes.js)
    knows: (ch, item) => (Recipes ? Recipes.knows(ch, item) : true),
    hidden: item => (Recipes ? Recipes.hidden(item) : false),
  };

  return { renderList, init: () => {}, ...api };
};
