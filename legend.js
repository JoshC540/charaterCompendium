/* The Legendary forge (DM only): legendary gear and artifacts, made here and given to characters.
   An item is kept whole in Supabase (legend_items, DM only); the character holding it gets it through legend_held(),
   which leaves out every part above the item's stage and every hidden part the DM hasn't revealed.
   Parts: numbers the sheet applies (mods), riders on hit, crit or kill, abilities (passive, active, final trait),
   resource pools, bound spells, forms, drawbacks and a will. Sets (legend_sets) add bonuses by pieces worn.
   Binding an item uses I.M.P.: the race's, plus what the DM and items add, 0 to 10. Each item costs 0 to 10.
   The live side (uses, pool points, charges, the form it's in) is kept on the Play sheet (character_play.data.legend). */
window.HandbookLegend = function (H) {
  'use strict';
  const { el, md, go, render } = H;
  const Notes = H.Notes;
  const sb = () => Notes && Notes.client && Notes.client();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e || 'Something went wrong'));
  const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, num(v)));
  const uid = () => Math.random().toString(36).slice(2, 9);
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  const diceRe = /^[+-]?(\d{0,2}d\d{1,4}|\d{1,4})([+-](\d{0,2}d\d{1,4}|\d{1,4})){0,5}$/i;
  const diceOk = t => diceRe.test(String(t || '').replace(/\s/g, ''));

  /* ---------------- the words the forge uses ---------------- */
  const TIERS = [['legendary', 'Legendary'], ['artifact', 'Artifact']];
  const TIER_LABEL = Object.fromEntries(TIERS);
  const PERS = [['turn', 'Per turn'], ['combat', 'Per combat'], ['rest', 'Per rest'], ['long', 'Per long rest'], ['day', 'Per day'], ['week', 'Per week'], ['month', 'Per month'], ['session', 'Per session'], ['none', 'Doesn’t come back']];
  const PER_LABEL = Object.fromEntries(PERS);
  const PER_SHORT = { turn: '/turn', combat: '/combat', rest: '/rest', long: '/long rest', day: '/day', week: '/week', month: '/month', session: '/session', none: '' };
  const MODS = [['dice', 'Extra damage dice'], ['dmg', 'Extra damage'], ['crit', 'Crits on'], ['def', 'Defence'], ['minHit', 'Min hit'], ['thp', 'Temp HP each long rest'],
    ['stat', 'Improves a stat'], ['hp', 'Max HP'], ['speed', 'Speed (ft)'], ['imp', 'I.M.P.'], ['spellUses', 'Spell uses a day'], ['resist', 'Resistance'], ['immune', 'Immunity'],
    ['statusImmune', 'Immune to a status'], ['note', 'Something else (written)']];
  const MOD_LABEL = Object.fromEntries(MODS);
  const CONDS = [['always', 'Always'], ['half', 'Below half HP'], ['form', 'In a form'], ['status', 'While a status is on you'], ['pool', 'While a pool holds at least'], ['set', 'While the set is complete']];
  const STATS = ['STR', 'DEX', 'INT', 'WIS', 'PER', 'CHA', 'Melee', 'Ranged', 'Dodge', 'Disengage', 'Casting'];
  const AB_KINDS = [['passive', 'Passive'], ['active', 'Active'], ['final', 'Final legendary trait']];
  const ON = [['hit', 'On a hit'], ['crit', 'On a crit'], ['kill', 'On a kill']];
  const SPELL_KINDS = [['charges', 'Charges that recharge'], ['stored', 'Stored, refilled by a caster'], ['will', 'At will'], ['per', 'Uses per period']];
  const SLOTS = [['body', 'Body armour'], ['shield', 'Shield'], ['head', 'Head'], ['hands', 'Hands'], ['arms', 'Arms'], ['legs', 'Legs'], ['neck', 'Neck'], ['mount', 'A mount']];
  const PARTS = ['forms', 'mods', 'riders', 'abilities', 'pools', 'spells', 'drawbacks'];

  /* ---------------- cleaning what comes in ---------------- */
  const part = (x, extra) => ({ id: str(x.id, 16) || uid(), stage: clamp(x.stage, 0, 9), ...(x.hidden ? { hidden: true } : {}), ...(x.dm ? { dm: str(x.dm, 600) } : {}), ...extra });
  const arr = (x, f, n = 40) => (Array.isArray(x) ? x : []).filter(y => y && typeof y === 'object').slice(0, n).map(f);
  const cond = x => ({ cond: CONDS.some(([k]) => k === x.cond) ? x.cond : 'always', ...(x.condV ? { condV: str(x.condV, 40) } : {}), ...(x.condN ? { condN: clamp(x.condN, 0, 999) } : {}) });
  const cleanMod = x => part(x, { k: MOD_LABEL[x.k] ? x.k : 'note', ...(x.v != null && x.v !== '' ? { v: typeof x.v === 'number' ? x.v : str(x.v, 300) } : {}),
    ...(x.stat ? { stat: str(x.stat, 12) } : {}), ...(x.type ? { type: str(x.type, 30) } : {}), ...cond(x), ...(x.pieces ? { pieces: clamp(x.pieces, 1, 9) } : {}) });
  const cleanRider = x => part(x, { on: ON.some(([k]) => k === x.on) ? x.on : 'hit', ...(diceOk(x.dice) ? { dice: str(x.dice, 30).replace(/\s/g, '') } : {}), ...(x.type ? { type: str(x.type, 30) } : {}),
    ...(x.status ? { status: str(x.status, 40), stacks: clamp(x.stacks || 1, 1, 99) } : {}), ...(x.heal ? { heal: str(x.heal, 30) } : {}), ...(x.pool ? { pool: str(x.pool, 16), gain: clamp(x.gain || 1, -99, 99) } : {}),
    ...(x.text ? { text: str(x.text, 400) } : {}), ...cond(x), ...(x.pieces ? { pieces: clamp(x.pieces, 1, 9) } : {}) });
  const cleanAbility = x => part(x, { name: str(x.name, 80), kind: AB_KINDS.some(([k]) => k === x.kind) ? x.kind : 'passive', text: str(x.text, 4000),
    ...(x.upgrades ? { upgrades: str(x.upgrades, 120) } : {}), ...(x.per && PER_LABEL[x.per] ? { per: x.per, uses: clamp(x.uses || 1, 1, 20) } : {}),
    ...(x.pool ? { pool: str(x.pool, 16), cost: clamp(x.cost, 0, 999) } : {}), ...(x.hpCost ? { hpCost: str(x.hpCost, 20) } : {}),
    ...(diceOk(x.dice) ? { dice: str(x.dice, 30).replace(/\s/g, '') } : {}), ...(x.status ? { status: str(x.status, 40), stacks: clamp(x.stacks || 1, 1, 99) } : {}),
    ...(x.heal ? { heal: str(x.heal, 30) } : {}), ...(x.thp ? { thp: str(x.thp, 30) } : {}), ...(x.off ? { off: clamp(x.off, 0, 720) } : {}),
    ...(x.form ? { form: str(x.form, 16) } : {}), ...(x.replaces ? { replaces: str(x.replaces, 80) } : {}), ...(x.pieces ? { pieces: clamp(x.pieces, 1, 9) } : {}) });
  const cleanPool = x => part(x, { name: str(x.name, 40) || 'Pool', ...(x.cap ? { cap: clamp(x.cap, 1, 9999) } : {}), start: clamp(x.start, 0, 9999),
    ...(x.decay ? { decay: clamp(x.decay, 1, 9999), decayPer: PER_LABEL[x.decayPer] ? x.decayPer : 'long' } : {}),
    gainHit: clamp(x.gainHit, 0, 99), gainCrit: clamp(x.gainCrit, 0, 99), gainKill: clamp(x.gainKill, 0, 99), gainHurt: clamp(x.gainHurt, 0, 100), ...(x.text ? { text: str(x.text, 400) } : {}) });
  const cleanSpell = x => part(x, { spell: str(x.spell, 80), kind: SPELL_KINDS.some(([k]) => k === x.kind) ? x.kind : 'charges', n: clamp(x.n || 1, 1, 20),
    per: PER_LABEL[x.per] ? x.per : 'long', ...(diceOk(x.dice) ? { dice: str(x.dice, 30).replace(/\s/g, '') } : {}), ...(x.text ? { text: str(x.text, 400) } : {}) });
  const cleanForm = x => part(x, { name: str(x.name, 40) || 'Form', ...(diceOk(x.dice) ? { dice: str(x.dice, 30).replace(/\s/g, '') } : {}), ...(x.text ? { text: str(x.text, 600) } : {}) });
  const cleanDrawback = x => part(x, { text: str(x.text, 1000), ...(x.off ? { off: clamp(x.off, 0, 720) } : {}) });
  const cleanBase = b => { b = b && typeof b === 'object' ? b : {};
    const kind = ['weapon', 'armour', 'other'].includes(b.kind) ? b.kind : 'other';
    return { ref: str(b.ref, 80), kind, ...(kind === 'weapon' ? { dice: diceOk(b.dice) ? str(b.dice, 30).replace(/\s/g, '') : '', stat: ['Melee', 'Ranged', 'Casting'].includes(b.stat) ? b.stat : 'Melee', hands: num(b.hands) === 2 ? 2 : 1, tags: (Array.isArray(b.tags) ? b.tags : []).map(String).slice(0, 4) } : {}),
      ...(kind === 'armour' ? { slot: SLOTS.some(([k]) => k === b.slot) ? b.slot : 'body', def: clamp(b.def, 0, 20), minHit: clamp(b.minHit, 0, 50), thp: clamp(b.thp, 0, 200) } : {}) }; };
  function clean(d) {
    d = d && typeof d === 'object' ? d : {};
    return {
      name: str(d.name, 80), epithet: str(d.epithet, 120), tier: TIER_LABEL[d.tier] ? d.tier : 'legendary', imp: clamp(d.imp == null || d.imp === '' ? 1 : d.imp, 0, 10),
      base: cleanBase(d.base), appearance: str(d.appearance, 3000), closing: str(d.closing, 600), damage: str(d.damage, 300), intro: str(d.intro, 2000),
      stages: (Array.isArray(d.stages) && d.stages.length ? d.stages : ['Dormant']).map(s => str(s, 40) || 'Stage').slice(0, 10),
      forms: arr(d.forms, cleanForm, 8), mods: arr(d.mods, cleanMod, 60), riders: arr(d.riders, cleanRider, 30), abilities: arr(d.abilities, cleanAbility, 30),
      pools: arr(d.pools, cleanPool, 6), spells: arr(d.spells, cleanSpell, 12), drawbacks: arr(d.drawbacks, cleanDrawback, 12),
      ...(d.will && typeof d.will === 'object' && (d.will.text || d.will.wants) ? { will: { text: str(d.will.text, 1500), wants: str(d.will.wants, 600), ...(d.will.hidden ? { hidden: true } : {}) } } : {}),
      artifact: { bound: !!(d.artifact && d.artifact.bound) },
      ...(d.dm ? { dm: str(d.dm, 4000) } : {}),
    };
  }
  function cleanSet(d) {
    d = d && typeof d === 'object' ? d : {};
    return { name: str(d.name, 80), epithet: str(d.epithet, 120), text: str(d.text, 3000), closing: str(d.closing, 600), size: clamp(d.size, 0, 9),
      mods: arr(d.mods, cleanMod, 30), riders: arr(d.riders, cleanRider, 20), abilities: arr(d.abilities, cleanAbility, 20), pools: arr(d.pools, cleanPool, 6), ...(d.dm ? { dm: str(d.dm, 4000) } : {}) };
  }
  // what a player sees (the same rule as legend_held in setup.sql): for the forge's "as the player sees it"
  function strip(d, stage, rev) {
    const out = { ...d }; delete out.dm;
    for (const k of PARTS.concat(['abilities'])) if (Array.isArray(d[k])) out[k] = d[k].filter(x => (x.stage | 0) <= stage && (!x.hidden || rev.includes(x.id))).map(x => { const y = { ...x }; delete y.dm; return y; });
    if (d.will && d.will.hidden && !rev.includes('will')) delete out.will;
    if (Array.isArray(d.stages)) out.stages = d.stages.slice(0, stage + 1);
    return out;
  }

  /* ---------------- what characters hold (legend_held) ---------------- */
  const held = new Map();        // character id → [{ id, stage, bound, refuses, note, data, set }]
  const byItem = new Map();      // legend item id → { ch, ...row }
  const loading = new Set(), failed = new Set();
  let missing = false;
  function need(ch, force) {
    if (!ch || !sb() || loading.has(ch) || (!force && (held.has(ch) || failed.has(ch)))) return held.get(ch) || null;
    loading.add(ch);
    sb().rpc('legend_held', { ch }).then(r => {
      loading.delete(ch);
      if (r.error) { if (/legend_held|does not exist|schema cache/i.test(String(r.error.message || ''))) missing = true; failed.add(ch); return; }
      const rows = (Array.isArray(r.data) ? r.data : []).map(x => ({ ...x, data: clean(x.data), set: x.set ? { id: x.set.id, data: cleanSet(x.set.data) } : null }));
      for (const [k, v] of byItem) if (v.ch === ch) byItem.delete(k);
      for (const x of rows) byItem.set(x.id, { ch, ...x });
      held.set(ch, rows);
      render();
    }, () => { loading.delete(ch); failed.add(ch); });
    return held.get(ch) || null;
  }
  const refresh = ch => { failed.delete(ch); return need(ch, true); };
  const itemOf = id => byItem.get(id) || null;

  /* ---------------- the numbers an item gives on the sheet ----------------
     c.items: the sheet's inventory ({ id, name, on, leg }); p: the live Play state; maxHp: before legendary items.
     Base numbers (the weapon or armour) count whenever it's equipped; everything else needs it bound too. */
  // does a part's condition hold right now? (null: can't tell, e.g. no HP yet)
  function condMet(x, row, form, p, maxHp, sets) {
    const hp = p && p.hp != null ? num(p.hp) : null, statuses = (p && p.statuses) || {};
    switch (x.cond) {
      case 'half': return hp == null || !(maxHp > 0) ? null : hp * 2 < maxHp;
      case 'form': return form ? form === x.condV : null;
      case 'status': return !!statuses[x.condV];
      case 'pool': return poolVal(p, row, x.condV) >= num(x.condN);
      case 'set': return row && row.set ? ((sets || {})[row.set.id] || 0) >= Math.max(2, row.set.data.size || 2) : false;
      default: return true;
    }
  }
  // a pool's current points: what's been saved, or where it starts
  function poolVal(p, row, poolId) {
    const key = poolKey(row, poolId), P = liveOf(p, key).pool || {};
    if (P[poolId] != null) return num(P[poolId]);
    const x = row ? [...row.data.pools, ...(row.set ? row.set.data.pools : [])].find(y => y.id === poolId) : null;
    return x ? num(x.start) : 0;
  }
  function liveOf(p, key) { const L = p && p.legend && typeof p.legend === 'object' ? p.legend : {}; return L[key] && typeof L[key] === 'object' ? L[key] : {}; }
  function offNow(p, id) { const t = liveOf(p, id).off; return t && Date.parse(t) > Date.now() ? t : null; }
  function effects(items, p, maxHp, ch) {
    if (!p) { const first = (items || []).find(it => it && it.leg && itemOf(it.leg)); p = first && H.Play ? H.Play.get(itemOf(first.leg).ch) : null; }
    const out = { weapons: {}, def: 0, minHit: 0, thp: 0, stats: {}, hp: 0, imp: 0, speed: 0, spellUses: 0, resist: [], immune: [], statusImmune: [], notes: [], waiting: [], list: [], used: 0, sets: {}, src: [] };
    // each item once (a second inventory line for the same item, from giving it again, counts for nothing),
    // and only items this character holds
    const seenLeg = new Set();
    const inv = (items || []).filter(it => it && it.leg && !seenLeg.has(it.leg) && seenLeg.add(it.leg));
    const rows = inv.map(it => ({ it, row: itemOf(it.leg) })).filter(x => x.row && (!ch || x.row.ch === ch));
    // set pieces worn: equipped and bound
    for (const { it, row } of rows) if (row.set && it.on && row.bound && !row.refuses) out.sets[row.set.id] = (out.sets[row.set.id] || 0) + 1;
    const met = (x, row, form) => condMet(x, row, form, p, maxHp, out.sets);
    const apply = (m, row, it, from) => {
      const st = it ? liveOf(p, it.leg) : {}, form = st.form || (row && row.data.forms[0] && row.data.forms[0].id) || '';
      const ok = met(m, row, form);
      const txt = `${from}: ${modText(m, row)}`;
      if (ok === false || ok === null) { if (m.cond !== 'always') out.waiting.push(txt); return; }
      // where each number comes from, for the sheet's breakdowns (creator.js: whyOf)
      if (['def', 'minHit', 'thp', 'stat', 'hp', 'imp', 'spellUses'].includes(m.k)) out.src.push({ k: m.k, stat: m.stat || '', v: num(m.v), from });
      switch (m.k) {
        case 'dice': case 'dmg': case 'crit': {
          if (!it) { out.notes.push(txt); return; }
          const w = out.weapons[it.id] || (out.weapons[it.id] = { dice: [], dmg: 0, crit: 0, notes: [] });
          if (m.k === 'dice' && diceOk(m.v)) w.dice.push(String(m.v).replace(/^\+/, ''));
          if (m.k === 'dmg') w.dmg += num(m.v);
          if (m.k === 'crit') w.crit = w.crit ? Math.min(w.crit, num(m.v)) : num(m.v);
          if (m.type) w.notes.push(`${m.k === 'dice' ? m.v : '+' + m.v} ${m.type}`);
          return; }
        case 'def': out.def += num(m.v); return;
        case 'minHit': out.minHit += num(m.v); return;
        case 'thp': out.thp += num(m.v); return;
        case 'stat': out.stats[m.stat] = (out.stats[m.stat] || 0) + num(m.v); return;
        case 'hp': out.hp += num(m.v); return;
        case 'speed': out.speed += num(m.v); return;
        case 'imp': out.imp += num(m.v); return;
        case 'spellUses': out.spellUses += num(m.v); return;
        case 'resist': out.resist.push(String(m.v || m.type || '')); return;
        case 'immune': out.immune.push(String(m.v || m.type || '')); return;
        case 'statusImmune': out.statusImmune.push(String(m.v || '')); return;
        default: out.notes.push(txt);
      }
    };
    const setsDone = new Set();
    for (const { it, row } of rows) {
      const d = row.data;
      out.list.push({ it, row });
      if (row.bound) { out.used += d.imp; out.src.push({ k: 'used', v: num(d.imp), from: d.name || it.name }); }
      if (!it.on || !row.bound || row.refuses || offNow(p, it.leg)) continue;
      for (const m of d.mods) apply(m, row, it, d.name || it.name);
      if (row.set && !setsDone.has(row.set.id)) {
        setsDone.add(row.set.id);
        const n = out.sets[row.set.id] || 0;
        // a set's damage bonuses go on its first weapon worn
        const wpn = rows.find(x => x.row.set && x.row.set.id === row.set.id && x.it.on && x.row.bound && x.row.data.base.kind === 'weapon');
        for (const m of row.set.data.mods) if (n >= (m.pieces || 2)) apply(m, row, ['dice', 'dmg', 'crit'].includes(m.k) && wpn ? wpn.it : null, row.set.data.name);
      }
    }
    return out;
  }
  const statusName = sid => { const S = ((H.statuses && H.statuses()) || { statuses: [] }).statuses || []; const x = S.find(y => y.id === sid); return x ? x.name : sid; };
  const poolKey = (row, poolId) => row && row.set && row.set.data.pools.some(x => x.id === poolId) ? 'set:' + row.set.id : row ? row.id : '';
  const formName = (row, id) => { const f = row && row.data.forms.find(x => x.id === id); return f ? f.name : id; };
  const poolName = (row, id) => { const P = row ? [...row.data.pools, ...(row.set ? row.set.data.pools : [])] : []; const x = P.find(y => y.id === id); return x ? x.name : id; };
  function condText(m, row) {
    switch (m.cond) {
      case 'half': return 'below half HP';
      case 'form': return `in ${formName(row, m.condV)} form`;
      case 'status': return `while ${m.condV}`;
      case 'pool': return `while ${poolName(row, m.condV)} is ${m.condN || 0} or more`;
      case 'set': return 'with the set complete';
      default: return '';
    }
  }
  function modText(m, row) {
    const v = m.v == null ? '' : m.v, sg = n => (num(n) >= 0 ? '+' : '−') + Math.abs(num(n));
    const t = { dice: `+${String(v).replace(/^\+/, '')}${m.type ? ' ' + m.type : ''} damage`, dmg: `${sg(v)} damage`, crit: `crits on ${v}+`, def: `${sg(v)} Defence`, minHit: `${sg(v)} Min hit`,
      thp: `${sg(v)} temp HP each long rest`, stat: `improves ${m.stat || 'a stat'} by ${v}`, hp: `${sg(v)} max HP`, speed: `${sg(v)} ft speed`, imp: `${sg(v)} I.M.P.`, spellUses: `${sg(v)} spell use${Math.abs(num(v)) === 1 ? '' : 's'} a day`,
      resist: `resistance to ${v || m.type}`, immune: `immunity to ${v || m.type}`, statusImmune: `can’t be ${v}`, note: String(v) }[m.k] || String(v);
    return m.cond && m.cond !== 'always' ? `${t} (${condText(m, row)})` : t;
  }

  /* ---------------- the card ---------------- */
  const prose = t => t ? el('div', { class: 'prose lg-prose', html: md(String(t)) }) : null;
  function usesText(a) {
    const bits = [];
    if (a.per) bits.push(`${a.uses > 1 ? a.uses : 1}${PER_SHORT[a.per] || ''}`);
    return bits.join(', ');
  }
  function abilityLine(a, row) {
    const bits = [];
    if (a.dice) bits.push(`Rolls ${a.dice}`);
    if (a.status) bits.push(`${a.stacks > 1 ? a.stacks + ' ' : ''}${statusName(a.status)} on the target`);
    if (a.heal) bits.push(`heals ${a.heal}`);
    if (a.thp) bits.push(`${a.thp} temp HP`);
    if (a.pool) bits.push(`costs ${a.cost} ${poolName(row, a.pool)}`);
    if (a.hpCost) bits.push(`costs ${a.hpCost} HP`);
    if (a.off) bits.push(`then the item goes quiet for ${a.off} hour${a.off === 1 ? '' : 's'}`);
    return bits.length ? bits.join('; ').replace(/^./, c => c.toUpperCase()) + '.' : '';
  }
  function riderText(r, row) {
    const bits = [];
    if (r.dice) bits.push(`+${r.dice}${r.type ? ' ' + r.type : ''}`);
    if (r.status) bits.push(`${r.stacks > 1 ? r.stacks + ' ' : ''}${statusName(r.status)}`);
    if (r.heal) bits.push(`heal ${r.heal}`);
    if (r.pool) bits.push(`${r.gain >= 0 ? '+' : ''}${r.gain} ${poolName(row, r.pool)}`);
    if (r.text) bits.push(r.text);
    return `${(ON.find(([k]) => k === r.on) || ON[0])[1]}: ${bits.join(', ')}${r.cond && r.cond !== 'always' ? ` (${condText(r, row)})` : ''}`;
  }
  // dm: show everything, marking hidden parts and later stages; row: { stage, revealed, bound, refuses } as far as known
  function card(d, row, opts = {}) {
    const dm = !!opts.dm, stage = row ? row.stage | 0 : 0, rev = row && row.revealed ? row.revealed : [];
    const fake = { id: row && row.id, data: d, set: row && row.set || null };
    const flag = x => {
      if (!dm) return null;
      const bits = [];
      if ((x.stage | 0) > stage) bits.push(`${d.stages[x.stage] || 'Stage ' + (x.stage + 1)}`);
      if (x.hidden) bits.push(rev.includes(x.id) ? 'revealed' : 'hidden');
      return bits.length ? el('span', { class: 'lg-flag' }, bits.join(' · ')) : null;
    };
    const dim = x => dm && (((x.stage | 0) > stage) || (x.hidden && !rev.includes(x.id))) ? ' lg-dim' : '';
    const abil = (a, i) => el('li', { class: 'lg-ab' + dim(a) },
      el('p', { class: 'lg-abh' }, el('strong', {}, a.name || 'Ability'), ' ',
        el('span', { class: 'lg-tag' }, `(${[a.kind === 'active' ? 'Active' : a.kind === 'final' ? 'Final trait' : 'Passive', usesText(a), a.upgrades ? 'upgrades ' + a.upgrades : '', a.form ? formName(fake, a.form) + ' form' : '', a.replaces ? 'replaces ' + a.replaces : '', a.pieces ? a.pieces + ' pieces' : ''].filter(Boolean).join(' · ')})`), flag(a)),
      prose(a.text), abilityLine(a, fake) ? el('p', { class: 'lg-mech' }, abilityLine(a, fake)) : null,
      dm && a.dm ? el('p', { class: 'lg-dmnote' }, 'DM: ' + a.dm) : null);
    const abs = d.abilities.filter(a => a.kind !== 'final'), finals = d.abilities.filter(a => a.kind === 'final');
    const base = d.base || {};
    const baseLine = base.kind === 'weapon' && base.dice ? `${base.dice} ${base.stat || 'Melee'}${base.hands === 2 ? ', two-handed' : ''}` : base.kind === 'armour' ? `${(SLOTS.find(([k]) => k === base.slot) || SLOTS[0])[1]}: +${base.def | 0} Defence, Min hit ${base.minHit | 0}, ${base.thp | 0} temp HP` : '';
    const set = row && row.set;
    return el('article', { class: `lg-card lg-${d.tier}` },
      el('header', { class: 'lg-head' },
        el('h3', { class: 'lg-name' }, d.name || 'Unnamed item'),
        d.epithet ? el('p', { class: 'lg-ep' }, d.epithet) : null,
        el('p', { class: 'lg-meta' }, el('span', { class: 'lg-tier' }, TIER_LABEL[d.tier]), ` · I.M.P. ${d.imp}`, d.stages.length > 1 || stage ? ` · ${d.stages[stage] || ''}` : '',
          row && row.bound != null ? ` · ${row.bound ? 'Bound' : 'Not bound'}` : '', d.artifact.bound ? ' · Bound to one wielder' : '', row && row.refuses ? ' · Refusing its wielder' : '')),
      d.intro ? el('p', { class: 'lg-intro' }, d.intro) : null,
      d.appearance ? el('div', { class: 'lg-appear' }, el('strong', {}, 'Appearance. '), el('span', { html: md(d.appearance).replace(/^<p>|<\/p>\s*$/g, '') })) : null,
      baseLine ? el('p', { class: 'lg-base' }, el('strong', {}, 'Base: '), baseLine) : null,
      d.forms.length ? el('div', { class: 'lg-sec' }, el('h4', {}, 'Forms'), el('ul', { class: 'lg-list' }, ...d.forms.map(f => el('li', { class: dim(f).trim() }, el('strong', {}, f.name), f.dice ? ` (${f.dice})` : '', f.text ? ': ' + f.text : '', flag(f))))) : null,
      d.mods.length ? el('div', { class: 'lg-sec' }, el('h4', {}, 'While bound and equipped'), el('ul', { class: 'lg-list' }, ...d.mods.map(m => el('li', { class: dim(m).trim() }, modText(m, fake).replace(/^./, c => c.toUpperCase()), flag(m))))) : null,
      d.riders.length ? el('ul', { class: 'lg-list lg-riders' }, ...d.riders.map(r => el('li', { class: dim(r).trim() }, riderText(r, fake), flag(r)))) : null,
      abs.length ? el('ol', { class: 'lg-abs' }, ...abs.map(abil)) : null,
      d.pools.length ? el('div', { class: 'lg-sec' }, el('h4', {}, 'Pools'), el('ul', { class: 'lg-list' }, ...d.pools.map(x => el('li', { class: dim(x).trim() }, el('strong', {}, x.name), `: ${poolGains(x)}`, x.text ? ' ' + x.text : '', flag(x))))) : null,
      d.spells.length ? el('div', { class: 'lg-sec' }, el('h4', {}, 'Bound spells'), el('ul', { class: 'lg-list' }, ...d.spells.map(s => el('li', { class: dim(s).trim() }, spellLink(s.spell), ` (${spellText(s)})`, s.text ? ' ' + s.text : '', flag(s))))) : null,
      finals.length ? el('div', { class: 'lg-final' }, el('h4', {}, finals.length > 1 ? 'Final legendary traits' : 'Final legendary trait'), el('ul', { class: 'lg-abs lg-finals' }, ...finals.map(abil))) : null,
      d.drawbacks.length ? el('div', { class: 'lg-sec lg-draw' }, el('h4', {}, 'Drawbacks'), el('ul', { class: 'lg-list' }, ...d.drawbacks.map(x => el('li', { class: dim(x).trim() }, x.text, x.off ? ` (goes quiet for ${x.off} hours)` : '', flag(x))))) : null,
      d.will ? el('div', { class: 'lg-sec lg-will' + (dm && d.will.hidden && !rev.includes('will') ? ' lg-dim' : '') }, el('h4', {}, 'Its will', dm && d.will.hidden ? el('span', { class: 'lg-flag' }, rev.includes('will') ? 'revealed' : 'hidden') : null), prose(d.will.text), d.will.wants ? el('p', {}, el('strong', {}, 'It wants: '), d.will.wants) : null) : null,
      d.damage ? el('p', { class: 'lg-dmg' }, el('strong', {}, 'Damage. '), d.damage) : null,
      d.closing ? el('p', { class: 'lg-closing' }, d.closing) : null,
      set ? setBlock(set, opts.worn, dm) : null,
      dm && d.dm ? el('p', { class: 'lg-dmnote' }, 'DM notes: ' + d.dm) : null);
  }
  function setBlock(set, worn, dm) {
    const s = set.data, rev = set.revealed || [];
    const parts = [...s.mods.map(m => ({ p: m.pieces || 2, node: el('li', { class: dm && m.hidden && !rev.includes(m.id) ? 'lg-dim' : '' }, `${m.pieces || 2} pieces: ${modText(m, null)}`, dm && m.hidden ? el('span', { class: 'lg-flag' }, rev.includes(m.id) ? 'revealed' : 'hidden') : null) })),
      ...s.abilities.map(a => ({ p: a.pieces || 2, node: el('li', { class: 'lg-ab' + (dm && a.hidden && !rev.includes(a.id) ? ' lg-dim' : '') },
        el('p', { class: 'lg-abh' }, el('strong', {}, a.name), ' ', el('span', { class: 'lg-tag' }, `(${[`${a.pieces || 2} pieces`, a.kind === 'active' ? 'Active' : a.kind === 'final' ? 'Final trait' : 'Passive', usesText(a), a.replaces ? 'replaces ' + a.replaces : ''].filter(Boolean).join(' · ')})`),
          dm && a.hidden ? el('span', { class: 'lg-flag' }, rev.includes(a.id) ? 'revealed' : 'hidden') : null), prose(a.text)) }))].sort((a, b) => a.p - b.p);
    return el('section', { class: 'lg-set' },
      el('h4', {}, `Set: ${s.name || 'Unnamed set'}`, worn != null ? el('span', { class: 'lg-worn' }, ` · ${worn} of ${s.size || '?'} worn`) : null),
      s.epithet ? el('p', { class: 'lg-ep' }, s.epithet) : null, prose(s.text),
      s.pools.length ? el('ul', { class: 'lg-list' }, ...s.pools.map(x => el('li', {}, el('strong', {}, x.name), ` (shared by the set): ${poolGains(x)}`))) : null,
      parts.length ? el('ul', { class: 'lg-abs lg-setparts' }, ...parts.map(x => x.node)) : null,
      s.closing ? el('p', { class: 'lg-closing' }, s.closing) : null);
  }
  function poolGains(x) {
    const g = [x.gainHit ? `+${x.gainHit} a hit` : '', x.gainCrit ? `+${x.gainCrit} a crit` : '', x.gainKill ? `+${x.gainKill} a kill` : '', x.gainHurt ? `${x.gainHurt}% of damage taken` : ''].filter(Boolean);
    return [g.length ? 'gains ' + g.join(', ') : 'filled by its abilities', x.cap ? `holds up to ${x.cap}` : 'no limit', x.decay ? `loses ${x.decay} ${(PER_LABEL[x.decayPer] || '').toLowerCase()}` : ''].filter(Boolean).join('; ');
  }
  function spellText(s) {
    if (s.kind === 'will') return 'at will';
    if (s.kind === 'stored') return 'stored: released once, refilled by a caster';
    if (s.kind === 'per') return `${s.n}${PER_SHORT[s.per] || ''}`;
    return `${s.n} charge${s.n === 1 ? '' : 's'}, back ${(PER_LABEL[s.per] || '').toLowerCase().replace(/^per /, 'each ')}`;
  }
  function spellLink(name) {
    const DB = H.DB, n = String(name || '').trim().toLowerCase();
    const sp = DB && DB.items ? DB.items.find(i => i.type === 'spell' && i.name.toLowerCase() === n) : null;
    return sp ? el('a', { href: `#tab=spell&sel=${encodeURIComponent(sp.id)}`, class: 'lg-spell' }, sp.name) : el('strong', {}, name || 'A spell');
  }

  /* ---------------- print a card, or save it for Obsidian ---------------- */
  function printCard(node, title) {
    let root = document.getElementById('print-root');
    if (!root) { root = el('div', { id: 'print-root' }); document.body.append(root); }
    root.replaceChildren(el('div', { class: 'lg-printpage' }, node));
    const was = document.title;
    document.title = String(title || 'Legendary item').replace(/[^\w\- ]+/g, '') + ' – legendary card';
    document.body.classList.add('printing');
    const done = () => { document.body.classList.remove('printing'); document.title = was; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => { window.print(); setTimeout(done, 500); }, 50);
  }
  const fileSafe = t => String(t || 'Legendary item').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Legendary item';
  const yaml = t => JSON.stringify(String(t == null ? '' : t));
  // markdown for an Obsidian vault: frontmatter, then the card in the same order as on screen. dm: everything, marked
  function toMarkdown(d, row, opts = {}) {
    const dm = !!opts.dm, stage = row ? row.stage | 0 : 0, rev = (row && row.revealed) || [];
    const fake = { id: row && row.id, data: d, set: row && row.set || null };
    const tag = x => dm ? [((x.stage | 0) > stage) ? `(${d.stages[x.stage] || 'later stage'})` : '', x.hidden ? (rev.includes(x.id) ? '(revealed)' : '(hidden)') : ''].filter(Boolean).join(' ') : '';
    const L = [];
    L.push('---', `title: ${yaml(d.name || 'Unnamed item')}`, `tier: ${TIER_LABEL[d.tier]}`, `imp: ${d.imp}`, ...(d.epithet ? [`epithet: ${yaml(d.epithet)}`] : []),
      ...(row && row.set ? [`set: ${yaml(row.set.data.name)}`] : []), `stage: ${yaml(d.stages[stage] || '')}`, `tags: [legendary-item, ${d.tier}]`, '---', '');
    L.push(`# ${d.name || 'Unnamed item'}`, '');
    if (d.epithet) L.push(`*${d.epithet}*`, '');
    L.push(`**${TIER_LABEL[d.tier]}** · I.M.P. ${d.imp}${d.artifact.bound ? ' · Bound to one wielder' : ''}${row && row.set ? ` · Part of [[${row.set.data.name}]]` : ''}`, '');
    if (d.intro) L.push(`*${d.intro}*`, '');
    if (d.appearance) L.push(`**Appearance.** ${d.appearance}`, '');
    const b = d.base || {};
    if (b.kind === 'weapon' && b.dice) L.push(`**Base:** ${b.dice} ${b.stat}${b.hands === 2 ? ', two-handed' : ''}`, '');
    if (b.kind === 'armour') L.push(`**Base:** ${(SLOTS.find(([k]) => k === b.slot) || SLOTS[0])[1]}, +${b.def | 0} Defence, Min hit ${b.minHit | 0}, ${b.thp | 0} temp HP`, '');
    if (d.forms.length) { L.push('## Forms', ''); for (const f of d.forms) L.push(`- **${f.name}**${f.dice ? ` (${f.dice})` : ''}${f.text ? ': ' + f.text : ''} ${tag(f)}`.trimEnd()); L.push(''); }
    if (d.mods.length) { L.push('## While bound and equipped', ''); for (const m of d.mods) L.push(`- ${modText(m, fake).replace(/^./, c => c.toUpperCase())} ${tag(m)}`.trimEnd()); L.push(''); }
    if (d.riders.length) { for (const r of d.riders) L.push(`- ${riderText(r, fake)} ${tag(r)}`.trimEnd()); L.push(''); }
    const ab = (a, n) => {
      L.push(`### ${n ? n + '. ' : ''}${a.name || 'Ability'}`, '', `*(${[a.kind === 'active' ? 'Active' : a.kind === 'final' ? 'Final trait' : 'Passive', usesText(a), a.upgrades ? 'upgrades ' + a.upgrades : '', a.replaces ? 'replaces ' + a.replaces : '', a.pieces ? a.pieces + ' pieces' : ''].filter(Boolean).join(' · ')})* ${tag(a)}`.trimEnd(), '');
      if (a.text) L.push(a.text, '');
      if (abilityLine(a, fake)) L.push(`> ${abilityLine(a, fake)}`, '');
      if (dm && a.dm) L.push(`> [!note] DM: ${a.dm}`, '');
    };
    const abs = d.abilities.filter(a => a.kind !== 'final'), finals = d.abilities.filter(a => a.kind === 'final');
    if (abs.length) { L.push('## Abilities', ''); abs.forEach((a, i) => ab(a, i + 1)); }
    if (d.pools.length) { L.push('## Pools', ''); for (const x of d.pools) L.push(`- **${x.name}**: ${poolGains(x)}${x.text ? '. ' + x.text : ''} ${tag(x)}`.trimEnd()); L.push(''); }
    if (d.spells.length) { L.push('## Bound spells', ''); for (const x of d.spells) L.push(`- [[${x.spell}]] (${spellText(x)})${x.text ? ' ' + x.text : ''} ${tag(x)}`.trimEnd()); L.push(''); }
    if (finals.length) { L.push(finals.length > 1 ? '## Final legendary traits' : '## Final legendary trait', ''); finals.forEach(a => ab(a)); }
    if (d.drawbacks.length) { L.push('## Drawbacks', ''); for (const x of d.drawbacks) L.push(`- ${x.text}${x.off ? ` (goes quiet for ${x.off} hours)` : ''} ${tag(x)}`.trimEnd()); L.push(''); }
    if (d.will && (d.will.text || d.will.wants)) { L.push(`## Its will ${dm && d.will.hidden ? (rev.includes('will') ? '(revealed)' : '(hidden)') : ''}`.trimEnd(), ''); if (d.will.text) L.push(d.will.text, ''); if (d.will.wants) L.push(`**It wants:** ${d.will.wants}`, ''); }
    if (d.damage) L.push(`**Damage.** ${d.damage}`, '');
    if (d.closing) L.push(`*${d.closing}*`, '');
    if (row && row.set) {
      const S = row.set.data;
      L.push(`## Set: ${S.name}`, '');
      if (S.text) L.push(S.text, '');
      for (const x of S.pools) L.push(`- **${x.name}** (shared by the set): ${poolGains(x)}`);
      for (const m of S.mods) L.push(`- ${m.pieces || 2} pieces: ${modText(m, null)}`);
      if (S.pools.length || S.mods.length) L.push('');
      for (const a of S.abilities) ab(a);
    }
    if (dm && d.dm) L.push('> [!note] DM notes', `> ${d.dm}`, '');
    return L.join('\n').replace(/\n{3,}/g, '\n\n');
  }
  function saveMarkdown(d, row, opts) {
    const blob = new Blob([toMarkdown(d, row, opts)], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = fileSafe(d.name) + (opts && opts.dm ? ' (DM)' : '') + '.md';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  const cardTools = (d, row, opts = {}) => el('div', { class: 'lg-tools' },
    el('button', { class: 'mini', onclick: () => printCard(opts.dm ? card(d, row, { dm: true }) : card(d, { ...row, revealed: [] }, { worn: opts.worn }), d.name) }, 'Print'),
    el('button', { class: 'mini', onclick: () => saveMarkdown(d, row, opts) }, 'Save for Obsidian'));

  /* ---------------- on the character sheet (creator.js calls these) ----------------
     invBadge: the gold badge and the bind button on an inventory row; invCard: the card under it. */
  let busyBind = '';
  const bindMsgs = new Map();   // legendary item id → the last bind's error
  async function bind(it, on, imp, ch) {
    busyBind = it.leg; bindMsgs.delete(it.leg); render();
    const r = await sb().rpc('legend_bind', { item: it.leg, on_: on, imp: Math.max(0, Math.min(10, imp | 0)) });
    busyBind = '';
    if (r.error) bindMsgs.set(it.leg, friendly(r.error));
    refresh(ch);
    render();
  }
  function invBadge(it, ctx) {
    const row = itemOf(it.leg);
    if (!row) return el('span', { class: 'lg-badge lg-gone' }, held.has(ctx.ch) ? 'No longer yours' : 'Legendary');
    const fx = ctx.fx || { used: 0 };
    return el('span', { class: 'lg-inv' },
      el('span', { class: `lg-badge lg-${row.data.tier}` }, TIER_LABEL[row.data.tier]),
      ctx.canEdit ? el('button', { class: 'mini' + (row.bound ? '' : ' primary'), disabled: busyBind === it.leg || (row.bound && row.data.artifact.bound && !admin()),
        title: row.bound ? (row.data.artifact.bound && !admin() ? 'It won’t let go of you' : 'Stop binding it: its powers stop, its base numbers still count') : `Bind it: uses ${row.data.imp} I.M.P. (${fx.used} of ${ctx.imp} used)`,
        onclick: () => bind(it, !row.bound, ctx.imp, ctx.ch) }, busyBind === it.leg ? '…' : row.bound ? 'Bound' : `Bind (${row.data.imp} I.M.P.)`) : el('span', { class: 'lg-badge' }, row.bound ? 'Bound' : 'Not bound'),
      bindMsgs.get(it.leg) ? el('span', { class: 'notes-msg error lg-bindmsg', role: 'alert' }, bindMsgs.get(it.leg)) : null);
  }
  function invCard(it, ctx) {
    const row = itemOf(it.leg);
    if (!row) return held.has(ctx.ch) ? el('p', { class: 'hint' }, 'The DM has taken this back. Its powers no longer count; remove it when you like.') : null;
    const worn = row.set ? (ctx.fx && ctx.fx.sets[row.set.id]) || 0 : null;
    return el('div', { class: 'lg-oncard' }, row.note ? el('p', { class: 'notice' }, row.note) : null,
      card(row.data, { ...row, revealed: [] }, { worn }), cardTools(row.data, { ...row, revealed: [] }, { worn }));
  }

  /* ---------------- at the table (play.js shows this on the Play sheet) ---------------- */
  // who is in the DM's fight (fight_view), so a rider's status can name its target
  const fightCache = new Map();   // campaign → { at, order, busy }
  function fightTargets(c) {
    if (!c || !sb()) return [];
    let F = fightCache.get(c);
    if (!F) { F = { at: 0, order: [], busy: false }; fightCache.set(c, F); }
    if (!F.busy && Date.now() - F.at > 10000) {
      F.busy = true;
      sb().from('fight_view').select('data').eq('campaign_id', c).maybeSingle().then(r => {
        F.busy = false; F.at = Date.now();
        const d = r && !r.error && r.data && r.data.data;
        const was = JSON.stringify(F.order);
        F.order = d && d.active && Array.isArray(d.order) ? d.order.filter(x => x && x.name && x.health !== 'Down').map(x => ({ name: String(x.name), foe: x.side === 'foe', charId: x.charId || null })) : [];
        if (JSON.stringify(F.order) !== was) render();
      }, () => { F.busy = false; F.at = Date.now(); });
    }
    return F.order;
  }
  const strikeTo = new Map();     // character id → the target picked
  const playMsg = new Map();
  function playBox(id, opts) {
    const p = opts.p || {}, items = opts.items || [], edit = !!opts.canEdit;
    const rows = items.filter(it => it.leg && it.on).map(it => ({ it, row: itemOf(it.leg) })).filter(x => x.row && x.row.bound);
    if (!rows.length) return null;
    const L = { ...(p.legend && typeof p.legend === 'object' ? p.legend : {}) };
    const put = (key, patch) => { L[key] = { ...(L[key] || {}), ...patch }; return H.Play.change(id, 0, { legend: { ...L } }); };
    const say = (t) => { playMsg.set(id, t); render(); };
    const roll = async (what, dice) => {
      if (!dice || !opts.campaign) return null;
      try { const r = await sb().rpc('roll_dice', { c: opts.campaign, ch: id, what: what.slice(0, 80), dice, need: null, mode: 'normal', bonus: 0, exh: 0, halve: false, secret: false }); return r && !r.error && r.data ? r.data.total : null; } catch (e) { return null; }
    };
    const setShown = new Set();   // a set's shared pools and bonuses show once, under its first piece
    const blocks = rows.map(({ it, row }) => {
      const d = row.data, st = L[it.leg] || {}, off = offNow(p, it.leg);
      const firstOfSet = row.set && !setShown.has(row.set.id);
      if (row.set) setShown.add(row.set.id);
      const pools = [...d.pools.map(x => ({ x, key: it.leg })), ...(firstOfSet ? row.set.data.pools.map(x => ({ x, key: 'set:' + row.set.id })) : [])];
      const worn = row.set ? (opts.fx && opts.fx.sets[row.set.id]) || 0 : 0;
      const setAbsAll = row.set ? row.set.data.abilities.filter(a => worn >= (a.pieces || 2)) : [];
      const setAbs = firstOfSet ? setAbsAll : [];
      const replaced = new Set(setAbsAll.filter(a => a.replaces).map(a => a.replaces.toLowerCase()));
      const form = st.form || (d.forms[0] && d.forms[0].id) || '';
      const actives = [...d.abilities.filter(a => (a.kind !== 'passive' || a.per) && !replaced.has(a.name.toLowerCase()) && (!a.form || a.form === form)).map(a => ({ a, key: it.leg })),
        ...setAbs.filter(a => a.kind !== 'passive' || a.per).map(a => ({ a, key: 'set:' + row.set.id }))];
      const useAb = async ({ a, key }) => {
        const S = L[key] || {}, used = { ...(S.used || {}) };
        if (a.per && (used[a.id] | 0) >= (a.uses || 1)) return say(`${a.name}: no uses left.`);
        let pool = null;
        if (a.pool) { const pk = poolKey(row, a.pool), P = { ...((L[pk] || {}).pool || {}) }; if (num(P[a.pool]) < a.cost) return say(`${a.name}: not enough ${poolName(row, a.pool)}.`); P[a.pool] = num(P[a.pool]) - a.cost; pool = [pk, P]; }
        if (a.per) used[a.id] = (used[a.id] | 0) + 1;
        L[key] = { ...S, used };
        if (pool) L[pool[0]] = { ...(L[pool[0]] || {}), pool: pool[1] };
        if (a.off) L[it.leg] = { ...(L[it.leg] || {}), off: new Date(Date.now() + a.off * 3600e3).toISOString() };
        let hpd = 0;
        if (a.hpCost) { const n = /d/i.test(a.hpCost) ? null : num(a.hpCost); if (n) hpd -= n; }
        await H.Play.change(id, hpd, { legend: { ...L } });
        const t = a.dice ? await roll(`${d.name}: ${a.name}`, a.dice) : null;
        say(`${a.name}${t != null ? `: rolled ${t} (in the dice log)` : a.dice && !opts.campaign ? `: roll ${a.dice}` : ''}.${a.status ? ` Put ${a.stacks > 1 ? a.stacks + ' ' : ''}${a.status} on the target.` : ''}${a.heal ? ` Heal ${a.heal}.` : ''}`);
      };
      const poolRow = ({ x, key }) => {
        const v = poolVal({ legend: L }, row, x.id), cap = x.cap || 0;
        const set = n => { const P = { ...((L[key] || {}).pool || {}) }; P[x.id] = Math.max(0, cap ? Math.min(cap, n) : n); put(key, { pool: P }); };
        const gains = [x.gainHit ? `+${x.gainHit} a hit` : '', x.gainCrit ? `+${x.gainCrit} a crit` : '', x.gainKill ? `+${x.gainKill} a kill` : ''].filter(Boolean).join(', ');
        return el('div', { class: 'lg-pool' }, el('span', { class: 'nm' }, x.name), el('span', { class: 'v', 'aria-live': 'polite' }, cap ? `${v} / ${cap}` : String(v)),
          edit ? el('span', { class: 'btns' },
            el('button', { class: 'mini', 'aria-label': `${x.name} minus 1`, onclick: () => set(v - 1) }, '−1'),
            el('button', { class: 'mini', 'aria-label': `${x.name} plus 1`, onclick: () => set(v + 1) }, '+1')) : null,
          gains ? el('span', { class: 'left' }, gains) : null);
      };
      // struck with it: a hit, a crit (a hit too) or a kill fills the pools and fires the riders
      const liveRiders = [...d.riders.map(r => ({ r, row })), ...(firstOfSet ? row.set.data.riders.filter(r => worn >= (r.pieces || 2)).map(r => ({ r, row })) : [])]
        .filter(({ r }) => condMet(r, row, form, p, opts.maxHp, opts.fx && opts.fx.sets) !== false);
      const gainers = pools.filter(({ x }) => x.gainHit || x.gainCrit || x.gainKill);
      const strike = async kind => {
        const ons = kind === 'crit' ? ['hit', 'crit'] : [kind];
        const bits = []; let heal = 0;
        for (const { x, key } of gainers) {
          const n = (ons.includes('hit') ? x.gainHit : 0) + (ons.includes('crit') ? x.gainCrit : 0) + (ons.includes('kill') ? x.gainKill : 0);
          if (!n) continue;
          const P = { ...((L[key] || {}).pool || {}) }; P[x.id] = Math.max(0, x.cap ? Math.min(x.cap, num(P[x.id], x.start || 0) + n) : num(P[x.id], x.start || 0) + n);
          L[key] = { ...(L[key] || {}), pool: P }; bits.push(`${x.name} +${n}`);
        }
        const target = strikeTo.get(id) || '';
        for (const { r } of liveRiders.filter(({ r }) => ons.includes(r.on))) {
          if (r.pool) { const pk = poolKey(row, r.pool), P = { ...((L[pk] || {}).pool || {}) }; P[r.pool] = Math.max(0, num(P[r.pool]) + num(r.gain)); L[pk] = { ...(L[pk] || {}), pool: P }; bits.push(`${poolName(row, r.pool)} ${r.gain >= 0 ? '+' : ''}${r.gain}`); }
          if (!(r.dice || r.heal || r.status)) { if (r.text) bits.push(r.text); continue; }
          if (!opts.campaign) { bits.push(riderText(r, row).replace(/^[^:]*: /, '')); continue; }
          const res = await sb().rpc('legend_rider', { item: it.leg, rid: r.id, on_: r.on, target: target || null });
          if (res.error) { bits.push(friendly(res.error)); continue; }
          const g = (res.data && res.data.detail && res.data.detail.legend) || {};
          if (g.heal) { heal += num(res.data.total); bits.push(`healed ${res.data.total}`); }
          else if (r.dice) bits.push(`+${res.data.total}${r.type ? ' ' + r.type : ''}`);
          if (r.status) bits.push(`${r.stacks > 1 ? r.stacks + ' ' : ''}${statusName(r.status)}${target ? ` on ${target} (sent to the DM’s tracker)` : ' on the target'}`);
          if (r.text && !r.status) bits.push(r.text);
        }
        await H.Play.change(id, heal, { legend: { ...L } });
        say(`${d.name}, ${kind === 'crit' ? 'a crit' : kind === 'kill' ? 'a kill' : 'a hit'}: ${bits.length ? bits.join('; ') : 'nothing extra'}.`);
      };
      const targets = liveRiders.some(({ r }) => r.status) && opts.campaign ? fightTargets(opts.campaign).filter(x => x.charId !== id) : [];
      if (targets.length && !targets.some(x => x.name === strikeTo.get(id))) strikeTo.set(id, (targets.find(x => x.foe) || targets[0]).name);
      const strikeRow = edit && (liveRiders.length || gainers.length) ? el('div', { class: 'lg-strike', role: 'group', 'aria-label': `Struck with ${d.name}` },
        el('span', { class: 'k' }, 'Struck with it:'),
        el('button', { class: 'mini', onclick: () => strike('hit') }, 'Hit'),
        el('button', { class: 'mini', onclick: () => strike('crit') }, 'Crit'),
        el('button', { class: 'mini', onclick: () => strike('kill') }, 'Kill'),
        targets.length ? el('label', { class: 'lg-target' }, 'on ', el('select', { class: 'select', 'aria-label': `Target for ${d.name}`, onchange: e => strikeTo.set(id, e.target.value) },
          el('option', { value: '' }, 'no one in the fight'), ...targets.map(x => el('option', { value: x.name, selected: strikeTo.get(id) === x.name }, x.name)))) : null) : null;
      const spellRow = s => {
        const ch = { ...(st.ch || {}) }, stored = { ...(st.stored || {}) };
        const left = s.kind === 'will' ? null : s.kind === 'stored' ? (stored[s.id] === false ? 0 : 1) : Math.max(0, s.n - (ch[s.id] | 0));
        const cast = async () => {
          if (left === 0) return say(`${s.spell}: nothing left in it.`);
          if (s.kind === 'stored') stored[s.id] = false; else if (s.kind !== 'will') ch[s.id] = (ch[s.id] | 0) + 1;
          await put(it.leg, { ch, stored });
          const t = s.dice ? await roll(`${d.name}: ${s.spell}`, s.dice) : null;
          say(`Cast ${s.spell} from ${d.name}${t != null ? `: rolled ${t}` : ''}.`);
        };
        return el('div', { class: 'lg-spellrow' }, spellLink(s.spell), el('span', { class: 'left' }, left == null ? 'at will' : s.kind === 'stored' ? (left ? 'stored' : 'empty') : `${left} of ${s.n}`),
          edit ? el('button', { class: 'mini', disabled: left === 0, onclick: cast }, 'Cast') : null,
          edit && s.kind === 'stored' && !left ? el('button', { class: 'mini', onclick: () => { stored[s.id] = true; put(it.leg, { stored }); } }, 'Refilled') : null);
      };
      return el('div', { class: 'lg-play' + (off || row.refuses ? ' lg-quiet' : '') },
        el('p', { class: 'lg-playh' }, el('strong', {}, d.name), firstOfSet && setAbs.length ? el('span', { class: 'lg-flag' }, `${row.set.data.name}: ${worn} worn`) : null, off ? el('span', { class: 'lg-flag' }, `quiet until ${new Date(off).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`) : null,
          row.refuses ? el('span', { class: 'lg-flag' }, 'refusing you') : null),
        d.forms.length > 1 ? el('div', { class: 'lg-forms', role: 'group', 'aria-label': `${d.name} form` }, ...d.forms.map(f => el('button', { class: 'chip' + (f.id === form ? ' on' : ''), 'aria-pressed': f.id === form ? 'true' : 'false', disabled: !edit, onclick: () => put(it.leg, { form: f.id }) }, f.name, f.dice ? ` ${f.dice}` : ''))) : null,
        pools.length ? el('div', { class: 'lg-pools' }, ...pools.map(poolRow)) : null,
        strikeRow,
        actives.length ? el('div', { class: 'lg-acts' }, ...actives.map(x => {
          const used = (((L[x.key] || {}).used) || {})[x.a.id] | 0, max = x.a.uses || 1;
          return el('div', { class: 'lg-act' },
            el('button', { class: 'btn small' + (x.a.kind === 'final' ? ' lg-finalbtn' : ''), disabled: !edit || !!off || row.refuses || (x.a.per && used >= max), title: abilityLine(x.a, row) || x.a.name, onclick: () => useAb(x) }, x.a.name),
            x.a.per ? el('span', { class: 'left' }, `${Math.max(0, max - used)} of ${max} ${(PER_LABEL[x.a.per] || '').toLowerCase()}`.trim()) : null);
        })) : null,
        d.spells.length ? el('div', { class: 'lg-spells' }, ...d.spells.map(spellRow)) : null);
    });
    const msg = playMsg.get(id);
    return el('section', { class: 'pl-sec lg-playbox' }, el('h2', {}, 'Legendary items'), ...blocks, msg ? el('p', { class: 'pl-restmsg', role: 'status' }, msg) : null,
      edit ? el('div', { class: 'pl-rests' }, el('button', { class: 'mini', onclick: () => H.Play.change(id, 0, restPatch(p, ['week'], items)) }, 'New week'),
        pers(items).has('month') ? el('button', { class: 'mini', onclick: () => H.Play.change(id, 0, restPatch(p, ['month', 'week'], items)) }, 'New month') : null) : null);
  }
  // what a rest (or a new day, week…) brings back: uses, charges, and pool decay. play.js merges this into its own patch.
  function restPatch(p, pers, items) {
    const L = { ...(p && p.legend && typeof p.legend === 'object' ? p.legend : {}) };
    let touched = false;
    const rows = (items || []).filter(it => it && it.leg).map(it => itemOf(it.leg)).filter(Boolean);
    const seen = new Set();
    const resetUses = (key, abs) => { const S = L[key]; if (!S || !S.used) return; const u = { ...S.used }; for (const a of abs) if (a.per && pers.includes(a.per) && u[a.id]) { delete u[a.id]; touched = true; } L[key] = { ...S, used: u }; };
    const decay = (key, pools) => { const S = L[key] || {}; const P = { ...(S.pool || {}) }; let any = false; for (const x of pools) { const v = P[x.id] != null ? num(P[x.id]) : num(x.start); if (x.decay && pers.includes(x.decayPer) && v > 0) { P[x.id] = Math.max(0, v - x.decay); touched = any = true; } } if (any) L[key] = { ...S, pool: P }; };
    for (const row of rows) {
      resetUses(row.id, row.data.abilities); decay(row.id, row.data.pools);
      const S = L[row.id];
      if (S && S.ch) { const c = { ...S.ch }; for (const s of row.data.spells) if ((s.kind === 'charges' || s.kind === 'per') && pers.includes(s.per) && c[s.id]) { delete c[s.id]; touched = true; } L[row.id] = { ...L[row.id], ch: c }; }
      if (row.set && !seen.has(row.set.id)) { seen.add(row.set.id); resetUses('set:' + row.set.id, row.set.data.abilities); decay('set:' + row.set.id, row.set.data.pools); }
    }
    return touched ? { legend: L } : {};
  }

  /* ---------------- the forge (DM) ---------------- */
  let list = null, sets = null, chars = null, listBusy = false, tableMissing = false;
  let sel = null;          // item id, 'new', 'set:<id>' or 'set:new'
  let draft = null;        // { kind: 'item'|'set', id, data, stage, revealed, set_id, holder, bound, state, setRevealed }
  let fmsg = '', fbusy = false, confirmDel = false, giveTo = '', showPlayer = false;
  const DRAFT = 'hb-legend-draft';
  async function loadForge(force) {
    if (listBusy || (!force && list)) return;
    listBusy = true;
    const [a, b, c] = await Promise.all([sb().from('legend_items').select('*').order('created_at'), sb().from('legend_sets').select('*').order('created_at'),
      sb().from('characters').select('id, name, owner_id, campaign_id').order('name')]);
    listBusy = false;
    if (a.error || b.error) { tableMissing = /legend_|does not exist|schema cache/i.test(String((a.error || b.error).message || '')); list = []; sets = []; fmsg = tableMissing ? '' : friendly(a.error || b.error); render(); return; }
    tableMissing = false;
    list = a.data.map(x => ({ ...x, data: clean(x.data) }));
    sets = b.data.map(x => ({ ...x, data: cleanSet(x.data) }));
    chars = c.error ? [] : c.data;
    render();
  }
  let dirty = false;
  const keep = () => { dirty = true; try { if (draft) localStorage.setItem(DRAFT, JSON.stringify({ sel, draft })); } catch (e) { /* storage full or off */ } };
  const leaveOk = () => !dirty || !draft || window.confirm('Throw away the changes you haven’t saved?');
  function open(id, force) {
    if (!force && !leaveOk()) return;
    dirty = false;
    fmsg = ''; confirmDel = false; showPlayer = false; giveTo = '';
    sel = id;
    if (id === 'new') draft = { kind: 'item', id: null, data: clean({ name: '', stages: ['Dormant'] }), stage: 0, revealed: [], set_id: null, holder: null, bound: false, state: {} };
    else if (id === 'set:new') draft = { kind: 'set', id: null, data: cleanSet({}), revealed: [] };
    else if (id && id.startsWith('set:')) { const s = sets.find(x => x.id === id.slice(4)); draft = s ? { kind: 'set', id: s.id, data: cleanSet(JSON.parse(JSON.stringify(s.data))), revealed: s.revealed.slice() } : null; }
    else { const x = list.find(y => y.id === id); draft = x ? { kind: 'item', id: x.id, data: clean(JSON.parse(JSON.stringify(x.data))), stage: x.stage, revealed: x.revealed.slice(), set_id: x.set_id, holder: x.holder, bound: x.bound, state: { ...x.state } } : null; }
    if (!draft) sel = null;
    try { localStorage.removeItem(DRAFT); } catch (e) { /* ignore */ }
    render();
  }
  async function save() {
    if (!draft) return;
    const D = draft;
    if (!String(D.data.name || '').trim()) { fmsg = 'Give it a name first.'; render(); return; }
    fbusy = true; fmsg = ''; render();
    let r;
    if (D.kind === 'set') {
      const size = list.filter(x => x.set_id === D.id).length;
      const row = { data: cleanSet({ ...D.data, size: D.id ? size : 0 }), revealed: D.revealed };
      r = D.id ? await sb().from('legend_sets').update(row).eq('id', D.id).select().single() : await sb().from('legend_sets').insert(row).select().single();
    } else {
      const row = { data: clean(D.data), stage: Math.min(D.stage | 0, D.data.stages.length - 1), revealed: D.revealed, set_id: D.set_id || null, state: D.state };
      r = D.id ? await sb().from('legend_items').update(row).eq('id', D.id).select().single() : await sb().from('legend_items').insert(row).select().single();
    }
    fbusy = false;
    if (r.error) { fmsg = friendly(r.error); render(); return; }
    // the set's size: how many items belong to it
    await loadForge(true);
    for (const s of sets) { const n = list.filter(x => x.set_id === s.id).length; if (n !== s.data.size) await sb().from('legend_sets').update({ data: { ...s.data, size: n } }).eq('id', s.id); }
    await loadForge(true);
    if (D.holder) refresh(D.holder);
    fmsg = 'Saved.';
    open(D.kind === 'set' ? 'set:' + r.data.id : r.data.id, true);
    fmsg = 'Saved.';
    render();
  }
  async function remove() {
    if (!draft || !draft.id) return;
    fbusy = true; render();
    const r = await sb().from(draft.kind === 'set' ? 'legend_sets' : 'legend_items').delete().eq('id', draft.id);
    fbusy = false;
    if (r.error) { fmsg = friendly(r.error); render(); return; }
    if (draft.holder) refresh(draft.holder);
    sel = null; draft = null; dirty = false;
    await loadForge(true);
  }
  async function give() {
    if (!draft || !draft.id || !giveTo) return;
    fbusy = true; render();
    const r = await sb().rpc('legend_give', { item: draft.id, ch: giveTo });
    fbusy = false;
    if (r.error) { fmsg = friendly(r.error); render(); return; }
    const was = draft.holder;
    draft.holder = giveTo; draft.bound = false; draft.state = {};
    if (was) refresh(was);
    refresh(giveTo);
    fmsg = `Given to ${charName(giveTo)}. It waits on their sheet until they add it to their inventory.`;
    await loadForge(true);
  }
  async function takeBack() {
    if (!draft || !draft.id || !draft.holder) return;
    fbusy = true; render();
    const r = await sb().from('legend_items').update({ holder: null, bound: false, state: {} }).eq('id', draft.id);
    fbusy = false;
    if (r.error) { fmsg = friendly(r.error); render(); return; }
    refresh(draft.holder);
    fmsg = `Taken back from ${charName(draft.holder)}.`;
    draft.holder = null; draft.bound = false; draft.state = {};
    await loadForge(true);
  }
  // quick changes that save straight away: stage, reveals, binding, refusing, the note to the player
  async function quick(patch, what) {
    if (!draft || !draft.id) { Object.assign(draft, patch); render(); return; }
    const tbl = draft.kind === 'set' ? 'legend_sets' : 'legend_items';
    const r = await sb().from(tbl).update(patch).eq('id', draft.id);
    if (r.error) { fmsg = friendly(r.error); render(); return; }
    Object.assign(draft, patch);
    const L = (draft.kind === 'set' ? sets : list).find(x => x.id === draft.id); if (L) Object.assign(L, patch);
    if (draft.holder) refresh(draft.holder);
    if (draft.kind === 'set') for (const x of list.filter(y => y.set_id === draft.id && y.holder)) refresh(x.holder);
    fmsg = what || '';
    render();
  }
  const charName = id => { const c = (chars || []).find(x => x.id === id); return c ? c.name : 'a character'; };

  // small form helpers. Text fields change the draft as you type (no redraw, so buttons still take the first click);
  // lists, selects and tick boxes redraw.
  let pvT = 0;
  const repaint = () => { keep(); clearTimeout(pvT); pvT = setTimeout(paintPreview, 250); };
  const field = (label, input, cls) => el('label', { class: 'lg-f' + (cls ? ' ' + cls : '') }, el('span', { class: 'k' }, label), input);
  const txt = (o, k, opts = {}) => el(opts.area ? 'textarea' : 'input', { ...(opts.area ? { rows: String(opts.rows || 3) } : { type: 'text', value: o[k] == null ? '' : String(o[k]) }), maxlength: String(opts.max || 200),
    placeholder: opts.ph || '', 'aria-label': opts.label || k, class: opts.area ? 'lg-area' : '', oninput: e => { o[k] = e.target.value; repaint(); } }, opts.area ? String(o[k] || '') : null);
  const nbr = (o, k, lo, hi, label) => el('input', { type: 'number', class: 'num', min: String(lo), max: String(hi), value: o[k] == null ? '' : String(o[k]), 'aria-label': label || k, oninput: e => { o[k] = e.target.value === '' ? '' : num(e.target.value); repaint(); } });
  const pick = (o, k, opts, label, redraw = true) => el('select', { class: 'select', 'aria-label': label || k, onchange: e => { o[k] = e.target.value; keep(); if (redraw) render(); else repaint(); } },
    ...opts.map(([v, l]) => el('option', { value: v, selected: String(o[k] == null ? '' : o[k]) === String(v) }, l)));
  const tick = (o, k, label, after) => el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: !!o[k], onchange: e => { if (e.target.checked) o[k] = true; else delete o[k]; keep(); if (after) after(e.target.checked); render(); } }), ' ' + label);

  // the stage, hidden and revealed controls every part has
  function partCtl(x, D, isSet) {
    const rev = D.revealed;
    return el('div', { class: 'lg-pctl' },
      !isSet && D.data.stages.length > 1 ? field('Stage', pick(x, 'stage', D.data.stages.map((s, i) => [i, s]), 'Stage')) : null,
      isSet ? field('Pieces', nbr(x, 'pieces', 1, 9, 'Pieces worn')) : null,
      tick(x, 'hidden', 'Hidden'),
      x.hidden ? el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: rev.includes(x.id), onchange: e => { D.revealed = e.target.checked ? [...new Set([...rev, x.id])] : rev.filter(y => y !== x.id); if (D.id) quick({ revealed: D.revealed }, e.target.checked ? 'Revealed to the player.' : 'Hidden again.'); else render(); } }), ' Revealed') : null);
  }
  const condCtl = (x, D) => el('div', { class: 'lg-row' }, field('When', pick(x, 'cond', D.kind === 'set' ? CONDS.filter(([k]) => k !== 'form') : CONDS, 'When it counts')),
    x.cond === 'form' && D.kind !== 'set' ? field('Form', pick(x, 'condV', [['', 'Choose…'], ...(D.data.forms || []).map(f => [f.id, f.name])], 'Form')) : null,
    x.cond === 'status' ? field('Status', statusPick(x, 'condV')) : null,
    x.cond === 'pool' ? [field('Pool', pick(x, 'condV', [['', 'Choose…'], ...poolsFor(D).map(p => [p.id, p.name])], 'Pool')), field('At least', nbr(x, 'condN', 0, 999, 'At least'))] : null);
  function poolsFor(D) { const own = D.kind === 'set' ? D.data.pools : D.data.pools; const s = D.kind === 'item' && D.set_id ? (sets || []).find(x => x.id === D.set_id) : null; return [...own, ...(s ? s.data.pools : [])]; }
  function statusPick(o, k) {
    const S = ((H.statuses && H.statuses()) || { statuses: [] }).statuses || [];
    return pick(o, k, [['', 'Choose…'], ...S.map(s => [s.id, s.name])], 'Status', false);
  }
  const rm = (arrRef, i) => { const x = arrRef[i] || {}; const what = x.name || x.spell || x.text || MOD_LABEL[x.k] || 'this part'; return el('button', { class: 'mini danger', 'aria-label': `Remove ${String(what).slice(0, 40)}`, onclick: () => { arrRef.splice(i, 1); keep(); render(); } }, 'Remove'); };
  const mv = (arrRef, i, dir) => el('button', { class: 'mini', disabled: i + dir < 0 || i + dir >= arrRef.length, 'aria-label': dir < 0 ? 'Move up' : 'Move down', onclick: () => { const j = i + dir; [arrRef[i], arrRef[j]] = [arrRef[j], arrRef[i]]; keep(); render(); } }, dir < 0 ? '↑' : '↓');
  const rowBtns = (a, i) => el('span', { class: 'lg-rbtns' }, mv(a, i, -1), mv(a, i, 1), rm(a, i));
  const dmNote = x => field('DM note (only you see it)', txt(x, 'dm', { max: 600, label: 'DM note' }), 'wide');

  function modEditor(x, i, a, D, isSet) {
    const k = x.k;
    const vIn = ['resist', 'immune', 'note'].includes(k) ? txt(x, 'v', { max: 300, ph: k === 'note' ? 'What it does' : 'fire, necrotic…', label: 'What' })
      : k === 'statusImmune' ? statusPick(x, 'v')
      : k === 'dice' ? txt(x, 'v', { max: 30, ph: '1d6', label: 'Dice' }) : nbr(x, 'v', -99, 999, 'Amount');
    return el('div', { class: 'lg-item' }, el('div', { class: 'lg-row' }, field('Gives', pick(x, 'k', MODS, 'What it gives')),
      k === 'stat' ? field('Stat', pick(x, 'stat', [['', 'Choose…'], ...STATS.map(s => [s, s])], 'Stat')) : null,
      field(k === 'crit' ? 'On a roll of' : k === 'stat' ? 'By' : 'Value', vIn),
      k === 'dice' || k === 'dmg' ? field('Type', txt(x, 'type', { max: 30, ph: 'void, bleed…', label: 'Damage type' })) : null, rowBtns(a, i)),
      condCtl(x, D), partCtl(x, D, isSet), dmNote(x));
  }
  function riderEditor(x, i, a, D, isSet) {
    return el('div', { class: 'lg-item' }, el('div', { class: 'lg-row' }, field('When', pick(x, 'on', ON, 'When')), field('Extra dice', txt(x, 'dice', { max: 30, ph: '2d8', label: 'Extra dice' })),
      field('Type', txt(x, 'type', { max: 30, label: 'Damage type' })), field('Status', statusPick(x, 'status')), field('Stacks', nbr(x, 'stacks', 1, 99, 'Stacks')), rowBtns(a, i)),
      el('div', { class: 'lg-row' }, field('Heals', txt(x, 'heal', { max: 30, ph: '1d6', label: 'Heals' })), field('Fills pool', pick(x, 'pool', [['', 'None'], ...poolsFor(D).map(p => [p.id, p.name])], 'Pool', false)), field('By', nbr(x, 'gain', -99, 99, 'Pool gain')),
        field('Also', txt(x, 'text', { max: 400, label: 'Anything else' }), 'wide')),
      condCtl(x, D), partCtl(x, D, isSet), dmNote(x));
  }
  function abilityEditor(x, i, a, D, isSet) {
    return el('div', { class: 'lg-item' },
      el('div', { class: 'lg-row' }, field('Name', txt(x, 'name', { max: 80, label: 'Ability name' }), 'grow'), field('Kind', pick(x, 'kind', AB_KINDS, 'Kind')), rowBtns(a, i)),
      field('What it does', txt(x, 'text', { area: true, rows: 4, max: 4000, label: 'What it does' }), 'wide'),
      el('div', { class: 'lg-row' }, field('Upgrades', txt(x, 'upgrades', { max: 120, ph: 'Forceful Shot', label: 'Upgrades which ability' })),
        field('Uses', pick(x, 'per', [['', 'No limit'], ...PERS], 'Uses per')), x.per ? field('How many', nbr(x, 'uses', 1, 20, 'How many uses')) : null,
        D.data.forms && D.data.forms.length && !isSet ? field('Only in form', pick(x, 'form', [['', 'Any'], ...D.data.forms.map(f => [f.id, f.name])], 'Form', false)) : null,
        isSet ? field('Replaces', txt(x, 'replaces', { max: 80, ph: 'a piece’s ability, by name', label: 'Replaces' })) : null),
      el('details', { class: 'lg-mechs', open: !!(x.dice || x.pool || x.status || x.heal || x.hpCost || x.thp || x.off) },
        el('summary', {}, 'What the button does on the Play sheet'),
        el('div', { class: 'lg-row' }, field('Rolls', txt(x, 'dice', { max: 30, ph: '3d20+10', label: 'Rolls' })), field('Status', statusPick(x, 'status')), field('Stacks', nbr(x, 'stacks', 1, 99, 'Stacks')),
          field('Heals', txt(x, 'heal', { max: 30, label: 'Heals' })), field('Temp HP', txt(x, 'thp', { max: 30, label: 'Temp HP' }))),
        el('div', { class: 'lg-row' }, field('Costs pool', pick(x, 'pool', [['', 'Nothing'], ...poolsFor(D).map(p => [p.id, p.name])], 'Pool', false)), field('Points', nbr(x, 'cost', 0, 999, 'Pool cost')),
          field('Costs HP', txt(x, 'hpCost', { max: 20, label: 'HP cost' })), field('Goes quiet (hours)', nbr(x, 'off', 0, 720, 'Hours it goes quiet')))),
      partCtl(x, D, isSet), dmNote(x));
  }
  function poolEditor(x, i, a, D) {
    return el('div', { class: 'lg-item' }, el('div', { class: 'lg-row' }, field('Name', txt(x, 'name', { max: 40, label: 'Pool name' })), field('Starts at', nbr(x, 'start', 0, 9999, 'Starts at')), field('Holds up to', nbr(x, 'cap', 0, 9999, 'Cap (blank for no limit)')), rowBtns(a, i)),
      el('div', { class: 'lg-row' }, field('A hit', nbr(x, 'gainHit', 0, 99, 'Gain on a hit')), field('A crit', nbr(x, 'gainCrit', 0, 99, 'Gain on a crit')), field('A kill', nbr(x, 'gainKill', 0, 99, 'Gain on a kill')), field('% of damage taken', nbr(x, 'gainHurt', 0, 100, 'Percent of damage taken')),
        field('Loses', nbr(x, 'decay', 0, 9999, 'Loses')), field('Each', pick(x, 'decayPer', PERS, 'Loses each', false))),
      field('Notes', txt(x, 'text', { max: 400, label: 'Pool notes' }), 'wide'), partCtl(x, D, D.kind === 'set'));
  }
  function spellEditor(x, i, a, D) {
    return el('div', { class: 'lg-item' }, el('div', { class: 'lg-row' }, field('Spell', txt(x, 'spell', { max: 80, label: 'Spell name' })), field('How', pick(x, 'kind', SPELL_KINDS, 'How it’s cast')),
      x.kind === 'charges' || x.kind === 'per' ? [field(x.kind === 'per' ? 'Uses' : 'Charges', nbr(x, 'n', 1, 20, 'How many')), field('Back', pick(x, 'per', PERS, 'Comes back', false))] : null,
      field('Rolls', txt(x, 'dice', { max: 30, label: 'Rolls' })), rowBtns(a, i)), field('Notes', txt(x, 'text', { max: 400, label: 'Spell notes' }), 'wide'), partCtl(x, D));
  }
  function formEditor(x, i, a, D) {
    return el('div', { class: 'lg-item' }, el('div', { class: 'lg-row' }, field('Name', txt(x, 'name', { max: 40, label: 'Form name' })), field('Damage', txt(x, 'dice', { max: 30, label: 'Form damage' })), rowBtns(a, i)),
      field('What changes', txt(x, 'text', { max: 600, label: 'What changes in this form' }), 'wide'), partCtl(x, D));
  }
  function drawbackEditor(x, i, a, D) {
    return el('div', { class: 'lg-item' }, el('div', { class: 'lg-row' }, field('Drawback', txt(x, 'text', { area: true, rows: 2, max: 1000, label: 'Drawback' }), 'grow'), rowBtns(a, i)), partCtl(x, D));
  }
  const NEW = {
    mods: () => cleanMod({ k: 'def', v: 1 }), riders: () => cleanRider({ on: 'hit' }), abilities: () => cleanAbility({ name: '', kind: 'passive' }), pools: () => cleanPool({ name: 'Pool' }),
    spells: () => cleanSpell({ spell: '', kind: 'charges', n: 1, per: 'long' }), forms: () => cleanForm({ name: 'Form' }), drawbacks: () => cleanDrawback({ text: '' }),
  };
  function listSec(title, key, D, ed, hint, isSet) {
    const a = D.data[key];
    return el('section', { class: 'lg-esec' }, el('h3', {}, title, el('span', { class: 'n' }, a.length ? ` · ${a.length}` : '')), hint ? el('p', { class: 'hint' }, hint) : null,
      ...a.map((x, i) => ed(x, i, a, D, isSet)),
      el('button', { class: 'btn small', onclick: () => { a.push(NEW[key]()); keep(); render(); } }, '+ Add'));
  }

  let previewHost = null;
  function previewArgs() {
    const D = draft, d = clean(D.data), set = D.set_id ? (sets || []).find(x => x.id === D.set_id) : null;
    const row = { id: D.id, stage: D.stage | 0, revealed: D.revealed, bound: D.holder ? D.bound : null, refuses: !!(D.state && D.state.refuses), set: set ? { id: set.id, data: set.data, revealed: set.revealed } : null };
    const prow = { ...row, set: set ? { id: set.id, data: strip(set.data, 9, set.revealed), revealed: set.revealed } : null };
    return { d, pd: strip(d, D.stage | 0, D.revealed), row, prow };
  }
  function paintPreview() {
    if (!previewHost || !draft) return;
    const D = draft;
    let node;
    if (D.kind === 'set') {
      node = setBlock({ id: D.id, data: cleanSet(D.data), revealed: D.revealed }, null, true);
    } else {
      const d = clean(D.data), set = D.set_id ? (sets || []).find(x => x.id === D.set_id) : null;
      const row = { id: D.id, stage: D.stage | 0, revealed: D.revealed, bound: D.holder ? D.bound : null, refuses: !!(D.state && D.state.refuses), set: set ? { id: set.id, data: showPlayer ? strip(set.data, 9, set.revealed) : set.data, revealed: set.revealed } : null };
      node = showPlayer ? card(strip(d, D.stage | 0, D.revealed), { ...row, revealed: [] }) : card(d, row, { dm: true });
    }
    previewHost.replaceChildren(node);
  }

  function itemEditor(D) {
    const d = D.data, b = d.base;
    const cat = catalogue();
    const fightItems = cat ? cat.items.filter(x => x.fight && (x.fight.kind === 'weapon' || x.fight.kind === 'armour')) : [];
    const baseRef = el('input', { type: 'text', list: 'lg-base-list', value: b.ref ? ((fightItems.find(x => x.id === b.ref) || {}).name || b.ref) : '', placeholder: 'Search the item list (or leave blank)', 'aria-label': 'Base item',
      onchange: e => { const v = e.target.value.trim(); const hit = fightItems.find(x => x.name.toLowerCase() === v.toLowerCase()); if (hit) { b.ref = hit.id; Object.assign(b, cleanBase({ ...hit.fight, ref: hit.id })); } else if (!v) b.ref = ''; keep(); setTimeout(render, 0); } });
    const holder = D.holder;
    return [
      el('section', { class: 'lg-esec' }, el('h3', {}, 'The item'),
        el('div', { class: 'lg-row' }, field('Name', txt(d, 'name', { max: 80, label: 'Name' }), 'grow'), field('Epithet', txt(d, 'epithet', { max: 120, ph: 'the Fang of the Moon-Eater', label: 'Epithet' }), 'grow')),
        el('div', { class: 'lg-row' }, field('Kind', pick(d, 'tier', TIERS, 'Legendary or Artifact', false)), field('I.M.P. to bind', nbr(d, 'imp', 0, 10, 'I.M.P. cost')),
          field('Set', el('select', { class: 'select', 'aria-label': 'Set', onchange: e => { D.set_id = e.target.value || null; keep(); render(); } }, el('option', { value: '' }, 'None'), ...(sets || []).map(s => el('option', { value: s.id, selected: s.id === D.set_id }, s.data.name || 'Unnamed set'))))),
        field('Opening line', txt(d, 'intro', { area: true, rows: 2, max: 2000, label: 'Opening line' }), 'wide'),
        field('Appearance', txt(d, 'appearance', { area: true, rows: 4, max: 3000, label: 'Appearance' }), 'wide'),
        el('div', { class: 'lg-row' }, field('Damage line', txt(d, 'damage', { max: 300, ph: 'Twin 1d20 + 1d6 bleed (×2) | Maw 1d50 + 2d10', label: 'Damage line' }), 'grow')),
        field('Closing line', txt(d, 'closing', { max: 600, label: 'Closing line' }), 'wide')),
      el('section', { class: 'lg-esec' }, el('h3', {}, 'Base weapon or armour'),
        el('p', { class: 'hint' }, 'Its numbers count whenever it’s equipped, bound or not, with the Legendary (+3) or Artifact (+4) quality bonus. Pick one from the item list, or make your own.'),
        el('div', { class: 'lg-row' }, field('From the item list', baseRef, 'grow'), b.ref ? el('button', { class: 'mini', onclick: () => { d.base = cleanBase({ kind: b.kind }); keep(); render(); } }, 'Make my own') : null),
        el('datalist', { id: 'lg-base-list' }, ...fightItems.map(x => el('option', { value: x.name }))),
        !b.ref ? el('div', { class: 'lg-row' }, field('It is', el('select', { class: 'select', 'aria-label': 'It is', onchange: e => { d.base = cleanBase({ kind: e.target.value }); keep(); render(); } },
          ...[['weapon', 'A weapon'], ['armour', 'Armour or a shield'], ['other', 'Something else (a ring, an amulet…)']].map(([v, l]) => el('option', { value: v, selected: b.kind === v }, l)))),
          b.kind === 'weapon' ? [field('Damage', txt(b, 'dice', { max: 30, ph: '1d20', label: 'Base damage' })), field('Hits with', pick(b, 'stat', [['Melee', 'Melee'], ['Ranged', 'Ranged'], ['Casting', 'Casting']], 'Hits with', false)),
            el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: b.hands === 2, onchange: e => { b.hands = e.target.checked ? 2 : 1; keep(); } }), ' Two-handed')] : null,
          b.kind === 'armour' ? [field('Worn on', pick(b, 'slot', SLOTS, 'Worn on', false)), field('Defence', nbr(b, 'def', 0, 20, 'Defence')), field('Min hit', nbr(b, 'minHit', 0, 50, 'Min hit')), field('Temp HP', nbr(b, 'thp', 0, 200, 'Temp HP'))] : null)
          : el('p', { class: 'bs-fine' }, `${(fightItems.find(x => x.id === b.ref) || { name: b.ref }).name}: ${b.kind === 'weapon' ? `${b.dice} ${b.stat}` : b.kind === 'armour' ? `+${b.def} Defence, Min hit ${b.minHit}, ${b.thp} temp HP` : ''}`)),
      el('section', { class: 'lg-esec' }, el('h3', {}, 'Stages'),
        el('p', { class: 'hint' }, 'Every part belongs to a stage. Players only see the stages it has reached; you move it on when the story says so.'),
        ...d.stages.map((s, i) => el('div', { class: 'lg-row' }, field(`Stage ${i + 1}`, el('input', { type: 'text', value: s, maxlength: '40', 'aria-label': `Stage ${i + 1} name`, oninput: e => { d.stages[i] = e.target.value; repaint(); } })),
          d.stages.length > 1 ? el('button', { class: 'mini danger', 'aria-label': `Remove stage ${i + 1} (${s})`, onclick: () => { d.stages.splice(i, 1); for (const k of PARTS) for (const x of d[k]) if (x.stage >= i && x.stage > 0) x.stage -= 1; if ((D.stage | 0) > i) D.stage -= 1; if (D.stage >= d.stages.length) D.stage = d.stages.length - 1; keep(); render(); } }, 'Remove') : null)),
        d.stages.length < 10 ? el('button', { class: 'btn small', onclick: () => { d.stages.push(['Awakened', 'Ascended', 'Transcendent'][d.stages.length - 1] || `Stage ${d.stages.length + 1}`); keep(); render(); } }, '+ Add a stage') : null,
        el('div', { class: 'lg-row lg-now' }, field('It’s at', el('select', { class: 'select', 'aria-label': 'Current stage', onchange: e => { const n = num(e.target.value); if (D.id) quick({ stage: n }, `Now at ${d.stages[n]}.`); else { D.stage = n; render(); } } },
          ...d.stages.map((s, i) => el('option', { value: String(i), selected: (D.stage | 0) === i }, s)))))),
      listSec('Forms', 'forms', D, formEditor, 'For items with modes, like a weapon that becomes a greataxe or a claw. The player switches form on the Play sheet.'),
      listSec('Numbers on the sheet', 'mods', D, modEditor, 'Applied automatically while it’s bound and equipped. Damage bonuses go on this item’s attack.'),
      listSec('On a hit, crit or kill', 'riders', D, riderEditor, 'Shown with the attack; pool gains get their own buttons on the Play sheet.'),
      listSec('Abilities', 'abilities', D, abilityEditor, 'Passive, active, or the final legendary trait. Anything with uses or a roll gets a button on the Play sheet.'),
      listSec('Pools', 'pools', D, poolEditor, 'Points the item fills and spends, like Tithe or Embers. A pool on the set is shared by every piece.'),
      listSec('Bound spells', 'spells', D, spellEditor, 'By name, as in the spell list, so the card links to the spell.'),
      el('section', { class: 'lg-esec' }, el('h3', {}, 'Artifact'), el('p', { class: 'hint' }, 'Any item can have these; they suit artifacts best.'),
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: d.artifact.bound, onchange: e => { d.artifact.bound = e.target.checked; keep(); repaint(); } }), ' Bound to one wielder: once bound it won’t let go, and it can’t be sold, stashed or traded'),
        listSec('Drawbacks and curses', 'drawbacks', D, drawbackEditor),
        el('div', { class: 'lg-item' }, el('h4', {}, 'A will of its own'),
          field('Its personality', (() => { d.will = d.will || { text: '', wants: '' }; return txt(d.will, 'text', { area: true, rows: 3, max: 1500, label: 'Its personality' }); })(), 'wide'),
          field('What it wants', txt(d.will, 'wants', { max: 600, label: 'What it wants' }), 'wide'),
          el('div', { class: 'lg-pctl' }, tick(d.will, 'hidden', 'Hidden'), d.will.hidden ? el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: D.revealed.includes('will'), onchange: e => { D.revealed = e.target.checked ? [...new Set([...D.revealed, 'will'])] : D.revealed.filter(y => y !== 'will'); if (D.id) quick({ revealed: D.revealed }); else render(); } }), ' Revealed') : null))),
      el('section', { class: 'lg-esec' }, el('h3', {}, 'DM notes'), txt(d, 'dm', { area: true, rows: 3, max: 4000, label: 'DM notes' })),
      D.id ? el('section', { class: 'lg-esec lg-holder' }, el('h3', {}, 'Who has it'),
        holder ? el('p', {}, el('strong', {}, charName(holder)), D.bound ? ' has it bound.' : ' has it, not bound.') : el('p', { class: 'hint' }, 'Nobody yet.'),
        el('div', { class: 'lg-row' }, field(holder ? 'Give it to someone else' : 'Give it to', el('select', { class: 'select', 'aria-label': 'Give it to', onchange: e => { giveTo = e.target.value; render(); } },
          el('option', { value: '' }, 'Choose a character…'), ...(chars || []).filter(c => c.id !== holder).map(c => el('option', { value: c.id, selected: giveTo === c.id }, c.name)))),
          el('button', { class: 'btn small primary', disabled: !giveTo || fbusy, onclick: give }, 'Give'),
          holder ? el('button', { class: 'btn small', disabled: fbusy, onclick: takeBack }, 'Take it back') : null),
        holder ? el('div', { class: 'lg-row' },
          el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: D.bound, onchange: e => quick({ bound: e.target.checked }, e.target.checked ? 'Bound.' : 'Unbound.') }), ' Bound'),
          el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: !!D.state.refuses, onchange: e => quick({ state: { ...D.state, refuses: e.target.checked } }, e.target.checked ? 'It refuses its wielder: its powers stop until you say.' : 'It answers again.') }), ' Refusing its wielder')) : null,
        holder ? field('A note on their card (optional)', el('input', { type: 'text', maxlength: '300', value: D.state.note || '', 'aria-label': 'Note to the player', onchange: e => quick({ state: { ...D.state, note: e.target.value.trim() || undefined } }, 'Note saved.') }), 'wide') : null) : null,
    ];
  }
  function setEditor(D) {
    const d = D.data;
    const pieces = (list || []).filter(x => x.set_id === D.id);
    return [
      el('section', { class: 'lg-esec' }, el('h3', {}, 'The set'),
        el('div', { class: 'lg-row' }, field('Name', txt(d, 'name', { max: 80, label: 'Set name' }), 'grow'), field('Epithet', txt(d, 'epithet', { max: 120, label: 'Set epithet' }), 'grow')),
        field('About it', txt(d, 'text', { area: true, rows: 4, max: 3000, label: 'About the set' }), 'wide'),
        field('Closing line', txt(d, 'closing', { max: 600, label: 'Closing line' }), 'wide'),
        el('p', { class: 'hint' }, pieces.length ? `Pieces: ${pieces.map(x => x.data.name).join(', ')}. Put an item in this set from the item’s own page.` : 'No pieces yet: put an item in this set from the item’s own page.')),
      listSec('Set pools (shared by every piece)', 'pools', D, poolEditor),
      listSec('Numbers on the sheet', 'mods', D, modEditor, 'Each counts once enough pieces are bound and equipped.', true),
      listSec('On a hit, crit or kill', 'riders', D, riderEditor, 'Each fires once enough pieces are bound and equipped.', true),
      listSec('Set bonuses', 'abilities', D, abilityEditor, 'A set ability can replace one of a piece’s own (for example its final trait) while the set is complete.', true),
      el('section', { class: 'lg-esec' }, el('h3', {}, 'DM notes'), txt(d, 'dm', { area: true, rows: 3, max: 4000, label: 'DM notes' })),
    ];
  }
  let cat = null, catBusy = false;
  function catalogue() {
    if (!cat && !catBusy) { catBusy = true; (window.hbItems ? window.hbItems() : fetch('content/items.json').then(r => r.json())).then(j => { cat = j; render(); }, () => { catBusy = false; }); }
    return cat;
  }
  const SETUP = 'The Legendary forge needs the latest supabase/setup.sql run in Supabase (it adds legend_items and legend_sets).';
  function renderList(box, meta) {
    meta.textContent = '';
    if (!admin()) { box.replaceChildren(el('div', { class: 'empty' }, el('strong', {}, 'DM only'), 'The Legendary forge is for the DM.')); return; }
    if (!sb()) { box.replaceChildren(el('div', { class: 'empty' }, 'Sign in to use the forge.')); return; }
    if (!list) { loadForge(); box.replaceChildren(el('p', { class: 'hint' }, 'Loading the forge…')); return; }
    if (tableMissing) { box.replaceChildren(el('div', { class: 'empty' }, el('strong', {}, 'Not set up yet'), SETUP)); return; }
    if (!draft && sel == null) { try { const k = JSON.parse(localStorage.getItem(DRAFT) || 'null'); if (k && k.draft) { sel = k.sel; draft = k.draft; draft.data = draft.kind === 'set' ? cleanSet(draft.data) : clean(draft.data); fmsg = 'Picked up where you left off (not saved yet).'; dirty = true; } } catch (e) { /* ignore */ } }
    const bySet = new Map();
    for (const x of list) { const k = x.set_id || ''; if (!bySet.has(k)) bySet.set(k, []); bySet.get(k).push(x); }
    const itemBtn = x => el('button', { class: 'lg-li' + (sel === x.id ? ' on' : ''), 'aria-current': sel === x.id ? 'true' : null, onclick: () => open(x.id) },
      el('span', { class: `lg-dot lg-${x.data.tier}`, 'aria-hidden': 'true' }), el('span', { class: 'nm' }, x.data.name || 'Unnamed'),
      el('span', { class: 'sub' }, [TIER_LABEL[x.data.tier], x.holder ? charName(x.holder) + (x.bound ? ' (bound)' : '') : 'not given', x.data.stages[x.stage] || ''].filter(Boolean).join(' · ')));
    const side = el('nav', { class: 'lg-side', 'aria-label': 'Legendary items' },
      el('div', { class: 'lg-new' }, el('button', { class: 'btn small primary', onclick: () => open('new') }, '+ New item'), el('button', { class: 'btn small', onclick: () => open('set:new') }, '+ New set')),
      ...sets.map(s => el('div', { class: 'lg-grp' }, el('button', { class: 'lg-seth' + (sel === 'set:' + s.id ? ' on' : ''), onclick: () => open('set:' + s.id) }, 'Set: ', s.data.name || 'Unnamed'),
        ...(bySet.get(s.id) || []).map(itemBtn))),
      (bySet.get('') || []).length ? el('div', { class: 'lg-grp' }, sets.length ? el('p', { class: 'lg-seth plain' }, 'Not in a set') : null, ...(bySet.get('') || []).map(itemBtn)) : null,
      !list.length && !sets.length ? el('p', { class: 'hint' }, 'Nothing made yet.') : null);
    let main;
    if (!draft) main = el('div', { class: 'lg-main' }, el('h2', {}, 'Legendary forge'),
      el('p', {}, 'Make legendary gear and artifacts, then give them to a character. Each item’s numbers count on their sheet while it’s bound and equipped, and its abilities, pools and bound spells get buttons on their Play sheet.'),
      el('p', { class: 'hint' }, 'Binding uses I.M.P.: a character’s race gives theirs, and you can add or take some away under “DM: give this character something” on their sheet (0 to 10 in all).'));
    else {
      const D = draft;
      previewHost = el('div', { class: 'lg-preview' });
      main = el('div', { class: 'lg-main' },
        el('div', { class: 'lg-top' }, el('h2', {}, D.kind === 'set' ? (D.id ? 'Set' : 'New set') : D.id ? 'Item' : 'New item'),
          el('div', { class: 'lg-btns' },
            el('button', { class: 'btn small primary', disabled: fbusy, onclick: save }, fbusy ? 'Saving…' : 'Save'),
            el('button', { class: 'btn small ghost', onclick: () => { if (!leaveOk()) return; sel = null; draft = null; dirty = false; try { localStorage.removeItem(DRAFT); } catch (e) { /* ignore */ } render(); } }, 'Close'),
            D.id && D.kind === 'item' ? el('button', { class: 'btn small', onclick: () => { const copy = JSON.parse(JSON.stringify(D)); copy.id = null; copy.holder = null; copy.bound = false; copy.state = {}; copy.data.name = (copy.data.name + ' (copy)').slice(0, 80); draft = copy; sel = 'new'; dirty = true; fmsg = 'A copy: save it to keep it.'; render(); } }, 'Duplicate') : null,
            D.id ? (confirmDel ? el('span', { class: 'lg-confirm' }, 'Delete for good? ', el('button', { class: 'btn small danger', onclick: remove }, 'Yes, delete'), el('button', { class: 'btn small ghost', onclick: () => { confirmDel = false; render(); } }, 'No'))
              : el('button', { class: 'btn small danger', onclick: () => { confirmDel = true; render(); } }, 'Delete')) : null)),
        fmsg ? el('p', { class: 'notes-msg' + (/^Saved|^Given|^Taken|^Now|^Revealed|^Hidden|^Bound|^Unbound|^It |^Note|^A copy|^Picked/.test(fmsg) ? '' : ' error'), role: 'status' }, fmsg) : null,
        el('div', { class: 'lg-cols' },
          el('div', { class: 'lg-form' }, ...(D.kind === 'set' ? setEditor(D) : itemEditor(D))),
          el('aside', { class: 'lg-side2' },
            D.kind === 'item' ? el('div', { class: 'lg-pvt', role: 'group', 'aria-label': 'Preview' },
              el('button', { class: 'chip' + (!showPlayer ? ' on' : ''), 'aria-pressed': !showPlayer ? 'true' : 'false', onclick: () => { showPlayer = false; render(); } }, 'Everything'),
              el('button', { class: 'chip' + (showPlayer ? ' on' : ''), 'aria-pressed': showPlayer ? 'true' : 'false', onclick: () => { showPlayer = true; render(); } }, 'As the player sees it')) : null,
            previewHost,
            D.kind === 'item' ? el('div', { class: 'lg-tools' },
              el('button', { class: 'mini', onclick: () => { const x = previewArgs(); printCard(showPlayer ? card(x.pd, { ...x.prow, revealed: [] }) : card(x.d, x.row, { dm: true }), x.d.name); } }, 'Print this card'),
              el('button', { class: 'mini', onclick: () => { const x = previewArgs(); if (showPlayer) saveMarkdown(x.pd, { ...x.prow, revealed: [] }); else saveMarkdown(x.d, x.row, { dm: true }); } }, 'Save for Obsidian'),
              el('span', { class: 'bs-fine' }, showPlayer ? 'As the player sees it.' : 'Everything, hidden parts marked.')) : null)));
    }
    box.replaceChildren(el('div', { class: 'lg-forge' }, side, main));
    paintPreview();
  }

  // the periods bound, equipped items' uses come back on (for the Play sheet's rest buttons)
  function pers(items) {
    const out = new Set();
    for (const it of items || []) {
      if (!it || !it.leg || !it.on) continue;
      const row = itemOf(it.leg); if (!row || !row.bound) continue;
      for (const a of [...row.data.abilities, ...(row.set ? row.set.data.abilities : [])]) if (a.per) out.add(a.per);
      for (const x of row.data.spells) if (x.kind === 'charges' || x.kind === 'per') out.add(x.per);
      for (const x of [...row.data.pools, ...(row.set ? row.set.data.pools : [])]) if (x.decay) out.add(x.decayPer);
    }
    return out;
  }
  return { renderList, need, refresh, itemOf, effects, pers, toMarkdown, invBadge, invCard, playBox, restPatch, card, clean, missing: () => missing };
};
