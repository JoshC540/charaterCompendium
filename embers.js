/* Embers, the tavern card game (Party → Card games → Embers). Two players, a deck of 20 each, three lanes: the Hearth, the Road and
   the Crown. Each round both play up to four cards face down into the lanes, then reveal; the higher total takes a lane,
   two lanes take the round, two rounds take the game. The cards are in content/cards.json (Draft); the DM makes legend
   cards here, and they stay hidden until someone owns one.
   - Your cards: a collection for each character (a starter deck, packs paid from their purse, cards from the DM, and
     cards won), and a deck of 20 built from it.
   - Play a house player: the DM sets them up (how good they are, their favourite suit, the most they'll stake, whether
     they wager cards, the house they play for). The game runs in this browser and ember_npc_end settles it. Once a game
     you can cheat (peek at a lane, or palm two cards) on a Sleight of Hand roll at the table; caught, you lose the round
     and the DM hears of it.
   - Play another player: a challenge with an optional stake and an optional card wager (off unless ticked). Each round's
     cards stay hidden until both have played (ember_place); both browsers work the round out the same way and report it
     (ember_report), and when the reports agree the game settles.
   The engine (resolve, the house players' choices) is plain functions, exported as _engine for tests. */
window.HandbookEmbers = function (H) {
  'use strict';
  const { el, state, Notes, Calendar, Games } = H;
  const render = () => H.render && H.render();
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e || 'Something went wrong'));
  const missing = e => /does not exist|schema cache|could not find the function/i.test(String((e && e.message) || e));
  const SETUP = 'Run the latest supabase/setup.sql to switch on Embers.';
  const GP = 10000;
  const gpText = cp => { const g = Number(cp) / GP; return `${Number.isInteger(g) ? g.toLocaleString('en-GB') : g.toFixed(2)} gp`; };

  /* ---------- the cards ---------- */
  let CAT = null, catLoading = false, catErr = '';
  function loadCat() {
    if (CAT || catLoading) return;
    catLoading = true;
    fetch('content/cards.json').then(r => r.json()).then(j => { CAT = j; catLoading = false; render(); })
      .catch(() => { catLoading = false; catErr = 'The cards didn’t load. Check your connection and reload.'; render(); });
  }
  let legends = new Map();   // key → legend card (the DM's, or those the party owns)
  const LEGEND = { key: '', name: 'An unknown card', suit: 'stars', power: 0, abilities: [], rarity: 'l' };
  function cardOf(key) {
    if (CAT) { const c = CAT.cards.find(x => x.key === key); if (c) return c; }
    const l = legends.get(key);
    return l ? { ...l, rarity: 'l' } : { ...LEGEND, key };
  }
  const RULES = () => (CAT && CAT.rules) || { deck: 20, firstHand: 6, drawEachRound: 3, maxHand: 8, perRound: 4, roundsToWin: 2, maxRounds: 5, copies: { c: 2, r: 1, l: 1 } };
  const LANES = () => (CAT && CAT.lanes) || [{ key: 'hearth', name: 'the Hearth', suit: 'coins' }, { key: 'road', name: 'the Road', suit: 'blades' }, { key: 'crown', name: 'the Crown', suit: 'stars' }];
  const SUIT = s => ((CAT && CAT.suits) || {})[s] || s;
  const ABIL = a => (((CAT && CAT.abilities) || {})[a] || a).split(':')[0];
  const ABIL_TEXT = a => ((CAT && CAT.abilities) || {})[a] || a;
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  /* ---------- the engine ---------- */
  // board: { a: [[keys], [keys], [keys]], b: […] }. Returns each lane's cards and totals, the lane winners, the round
  // winner ('a', 'b' or null), the cards each side draws next round, and what happened, in order.
  function resolve(board, lookup = cardOf, lanes = LANES()) {
    const log = [];
    let n = 0;
    const inst = [];
    for (const side of ['a', 'b']) (board[side] || [[], [], []]).forEach((keys, lane) => (keys || []).forEach(k => { const c = lookup(k); inst.push({ id: n++, side, lane, key: k, c, base: Number(c.power) || 0, power: Number(c.power) || 0, gone: false }); }));
    const has = (x, a) => (x.c.abilities || []).filter(y => y === a).length;
    const guard = x => has(x, 'guard') > 0;
    const foes = x => inst.filter(y => !y.gone && y.side !== x.side && y.lane === x.lane);
    const strongest = list => list.reduce((m, y) => (!m || y.power > m.power || (y.power === m.power && y.id < m.id) ? y : m), null);
    const weakest = list => list.reduce((m, y) => (!m || y.power < m.power || (y.power === m.power && y.id < m.id) ? y : m), null);
    // 1. gusts, all from the board as it was revealed
    const moves = new Map();
    for (const x of inst) for (let i = 0; i < has(x, 'gust'); i++) {
      const t = strongest(foes(x).filter(y => !guard(y) && !moves.has(y.id)));
      if (t) { moves.set(t.id, (t.lane + 1) % 3); log.push(`${x.c.name} blows ${t.c.name} from ${lanes[t.lane].name} to ${lanes[(t.lane + 1) % 3].name}.`); }
    }
    for (const [id, l] of moves) inst[id].lane = l;
    // 2. mirrors
    for (const x of inst) if (has(x, 'mirror')) {
      const others = inst.filter(y => y.lane === x.lane && y.id !== x.id && !has(y, 'mirror'));
      const hi = others.reduce((m, y) => Math.max(m, y.base), 0);
      if (hi > x.power) { log.push(`${x.c.name} copies a power of ${hi}.`); x.power = hi; x.base = hi; }
    }
    // 3. burns, all at once
    const burnt = new Set();
    for (const x of inst) for (let i = 0; i < has(x, 'burn'); i++) {
      const t = weakest(foes(x).filter(y => !guard(y) && !burnt.has(y.id)));
      if (t) { burnt.add(t.id); log.push(`${x.c.name} burns ${t.c.name}.`); }
    }
    for (const id of burnt) inst[id].gone = true;
    // 4. scorch and bribes
    for (const x of inst) if (!x.gone) {
      for (let i = 0; i < has(x, 'scorch'); i++) { const hit = foes(x).filter(y => !guard(y)); hit.forEach(y => { y.power -= 1; }); if (hit.length) log.push(`${x.c.name} scorches ${lanes[x.lane].name}: −1 to each card there.`); }
      for (let i = 0; i < has(x, 'bribe'); i++) { const t = strongest(foes(x).filter(y => !guard(y))); if (t) { t.power -= 2; log.push(`${x.c.name} bribes ${t.c.name}: −2.`); } }
    }
    // 5. rally, pair, lone and the lane's own suit
    const live = inst.filter(x => !x.gone);
    for (const x of live) {
      const mine = live.filter(y => y.side === x.side && y.lane === x.lane);
      let add = 0;
      add += mine.filter(y => y.id !== x.id).reduce((a, y) => a + has(y, 'rally'), 0);
      if (has(x, 'pair') && mine.some(y => y.id !== x.id && y.c.suit === x.c.suit)) add += 2 * has(x, 'pair');
      if (has(x, 'lone') && mine.length === 1) add += 3 * has(x, 'lone');
      if (lanes[x.lane].suit === x.c.suit) add += 1;
      x.power = Math.max(0, x.power + add);
    }
    const out = lanes.map((L, i) => {
      const a = live.filter(x => x.lane === i && x.side === 'a'), b = live.filter(x => x.lane === i && x.side === 'b');
      const ta = a.reduce((s, x) => s + x.power, 0), tb = b.reduce((s, x) => s + x.power, 0);
      return { a, b, ta, tb, win: ta > tb ? 'a' : tb > ta ? 'b' : null };
    });
    const wa = out.filter(l => l.win === 'a').length, wb = out.filter(l => l.win === 'b').length;
    const draws = { a: live.filter(x => x.side === 'a').reduce((s, x) => s + has(x, 'draw'), 0), b: live.filter(x => x.side === 'b').reduce((s, x) => s + has(x, 'draw'), 0) };
    return { lanes: out, wa, wb, winner: wa > wb ? 'a' : wb > wa ? 'b' : null, draws, burnt: [...burnt].map(id => inst[id]), log };
  }

  const shuffle = arr => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  // a random way to play some of a hand: up to `max` cards spread over the three lanes
  function randomPlay(hand, max) {
    const h = shuffle(hand), k = Math.min(h.length, max, 1 + Math.floor(Math.random() * max));
    const lanes = [[], [], []];
    h.slice(0, k).forEach(c => lanes[Math.floor(Math.random() * 3)].push(c));
    return lanes;
  }
  // a house player's choice: try plays and keep the one that does best against guesses at yours (better players try
  // more; a card shark knows your hand)
  const TRIES = [[1, 1], [30, 6], [150, 12], [300, 20]];
  function aiPlay(hand, oppPool, skill, max, lookup = cardOf, oppHand) {
    const [tries, guesses] = TRIES[Math.max(0, Math.min(3, skill | 0))];
    if (tries <= 1) return randomPlay(hand, max);
    const guessesOf = () => Array.from({ length: guesses }, () => randomPlay(oppHand && oppHand.length ? oppHand : shuffle(oppPool).slice(0, 6), max));
    const G = guessesOf();
    let best = null, bestScore = -Infinity;
    for (let t = 0; t < tries; t++) {
      const p = randomPlay(hand, max);
      const used = p.reduce((a, l) => a + l.length, 0);
      let s = 0;
      for (const g of G) { const r = resolve({ a: g, b: p }, lookup); s += (r.wb - r.wa) + (r.winner === 'b' ? 3 : r.winner === 'a' ? -3 : 0); }
      s = s / G.length - used * 0.15;   // keep cards back when it costs little
      if (s > bestScore) { bestScore = s; best = p; }
    }
    return best;
  }
  // a house player's deck: 20 cards leaning to their favourite suit, with more rares the better they are
  function npcDeck(npc, pool) {
    const R = RULES(), rares = [0, 1, 2, 4][Math.max(0, Math.min(3, npc.skill | 0))];
    const deck = [], count = {};
    const can = c => (count[c.key] || 0) < (R.copies[c.rarity] || 1);
    const pick = list => { const w = list.map(c => (npc.suit && c.suit === npc.suit ? 3 : 1)); let r = Math.random() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < list.length; i++) { r -= w[i]; if (r <= 0) return list[i]; } return list[list.length - 1]; };
    for (let i = 0; i < rares; i++) { const l = pool.filter(c => c.rarity === 'r' && can(c)); if (!l.length) break; const c = pick(l); deck.push(c.key); count[c.key] = (count[c.key] || 0) + 1; }
    while (deck.length < R.deck) { const l = pool.filter(c => c.rarity === 'c' && can(c)); if (!l.length) break; const c = pick(l); deck.push(c.key); count[c.key] = (count[c.key] || 0) + 1; }
    return deck;
  }
  function packOf(n) {
    const P = (CAT && CAT.pack) || { size: 5, rareChance: 0.15 };
    const com = CAT.cards.filter(c => c.rarity === 'c'), rar = CAT.cards.filter(c => c.rarity === 'r');
    return Array.from({ length: n || P.size }, () => { const l = Math.random() < P.rareChance && rar.length ? rar : com; return l[Math.floor(Math.random() * l.length)].key; });
  }

  /* ---------- data ---------- */
  const C = {};   // campaign id → { chars, all (party characters), coll: Map ch → Map key → n, decks: Map ch → keys, npcs, games, log, at }
  const sel = { ch: '', view: 'play' };
  try { Object.assign(sel, JSON.parse(localStorage.getItem('hb-embers') || '{}')); } catch (e) { /* defaults */ }
  const keep = () => { try { localStorage.setItem('hb-embers', JSON.stringify({ ch: sel.ch, view: sel.view })); } catch (e) { /* this visit only */ } };
  if (Notes && Notes.onAuth) Notes.onAuth(() => { for (const k in C) delete C[k]; G = null; legends = new Map(); });

  async function load(id, force) {
    if (!id || !sb() || !user()) return;
    const c = C[id] || (C[id] = {});
    if (c.busy || (c.at && !force && Date.now() - c.at < 20000)) return;
    c.busy = true;
    try {
      const all = await sb().rpc('campaign_characters', { c: id });
      c.all = all.error ? [] : (all.data || []).map(x => ({ id: x.id, name: x.name || 'Unnamed', owner: x.owner_id }));
      c.chars = admin() ? c.all : c.all.filter(x => x.owner === user().id);
      const ids = c.all.map(x => x.id);
      const [cards, decks, lg, npcs, games, log] = await Promise.all([
        ids.length ? sb().from('ember_cards').select('*').in('character_id', ids) : { data: [] },
        ids.length ? sb().from('ember_decks').select('*').in('character_id', ids) : { data: [] },
        sb().from('ember_legends').select('*').order('name'),
        sb().from('ember_npcs').select('*').eq('campaign_id', id).order('created_at'),
        sb().from('ember_games').select('*').eq('campaign_id', id).order('created_at', { ascending: false }).limit(40),
        sb().from('ember_log').select('*').eq('campaign_id', id).order('id', { ascending: false }).limit(40),
      ]);
      const err = [cards, decks, lg, npcs, games, log].find(r => r.error);
      c.missing = !!(err && missing(err.error));
      c.err = err && !c.missing ? friendly(err.error) : '';
      c.coll = new Map(ids.map(x => [x, new Map()]));
      for (const r of cards.data || []) if (c.coll.has(r.character_id)) c.coll.get(r.character_id).set(r.card, r.n);
      c.decks = new Map((decks.data || []).map(r => [r.character_id, Array.isArray(r.cards) ? r.cards : []]));
      legends = new Map((lg.data || []).map(r => [r.key, r]));
      c.npcs = npcs.data || [];
      c.games = games.data || [];
      c.log = log.data || [];
      if (!c.chars.some(x => x.id === sel.ch)) sel.ch = c.chars[0] ? c.chars[0].id : '';
    } catch (e) { c.err = friendly(e); c.chars = c.chars || []; }
    c.at = Date.now(); c.busy = false;
    render();
  }

  let msg = '', ok = false, busy = false;
  const say = (t, good) => { msg = t; ok = !!good; };
  async function call(fn, okText, id) {
    if (busy) return null;
    busy = true; say(''); render();
    let r;
    try { r = await fn(); } catch (e) { r = { error: e }; }
    busy = false;
    if (r && r.error) { say(missing(r.error) ? SETUP : friendly(r.error)); render(); return null; }
    if (okText) say(okText, true);
    if (id) await load(id, true); else render();
    return r || {};
  }

  /* ---------- a card ---------- */
  function cardEl(key, opts = {}) {
    const c = cardOf(key);
    const kids = [
      el('span', { class: 'em-pow', 'aria-hidden': 'true' }, String(opts.power != null ? opts.power : c.power)),
      el('span', { class: 'em-name' }, c.name),
      el('span', { class: 'em-suit' }, SUIT(c.suit) + (c.rarity === 'r' ? ' · rare' : c.rarity === 'l' ? ' · legend' : '')),
      (c.abilities || []).length ? el('span', { class: 'em-ab' }, [...new Set(c.abilities)].map(a => ABIL(a) + (c.abilities.filter(x => x === a).length > 1 ? ` ×${c.abilities.filter(x => x === a).length}` : '')).join(', ')) : null,
      opts.flavour && c.flavour ? el('span', { class: 'em-fl' }, c.flavour) : null,
      opts.count != null ? el('span', { class: 'em-n' }, `×${opts.count}`) : null,
    ];
    const label = `${c.name}, ${SUIT(c.suit)}, power ${opts.power != null ? opts.power : c.power}${(c.abilities || []).length ? ', ' + c.abilities.map(ABIL).join(', ') : ''}${opts.what ? '. ' + opts.what : ''}`;
    const cls = `em-card s-${c.suit}${c.rarity === 'r' ? ' rare' : c.rarity === 'l' ? ' legend' : ''}${opts.small ? ' small' : ''}${opts.on ? ' on' : ''}${opts.gone ? ' gone' : ''}`;
    return opts.onclick ? el('button', { type: 'button', class: cls, 'aria-label': label, 'aria-pressed': opts.on != null ? String(!!opts.on) : null, disabled: opts.disabled || null, onclick: opts.onclick }, ...kids)
      : el('div', { class: cls, role: 'img', 'aria-label': label, title: (c.abilities || []).map(ABIL_TEXT).join(' ') || null }, ...kids);
  }
  const back = small => el('div', { class: 'em-card back' + (small ? ' small' : ''), role: 'img', 'aria-label': 'A card face down' }, el('span', { class: 'em-back' }, 'Embers'));

  /* ---------- the game on the table ---------- */
  // G: { mode: 'npc' | 'pvp', id, side ('a' = you in npc games), npc, round, score: {a, b}, deck, hand, oppDeck, oppHand,
  //      play: [[], [], []], opp (their play, npc), shown (resolved round), picked (hand index), cheat, caught, history, done }
  let G = null;
  const R0 = () => RULES();
  function draw(deck, hand, n) { const R = R0(); const take = Math.max(0, Math.min(n, R.maxHand - hand.length, deck.length)); return { deck: deck.slice(take), hand: hand.concat(deck.slice(0, take)) }; }

  function startNpc(id, npc, stake, myCard) {
    const c = C[id], deck = (c.decks.get(sel.ch) || []).slice();
    const R = R0();
    if (deck.length !== R.deck) { say(`Build a deck of ${R.deck} cards first (Your cards).`); render(); return; }
    const theirs = npcDeck(npc || { skill: 1 }, CAT.cards);
    let me = draw(shuffle(deck), [], R.firstHand), them = draw(shuffle(theirs), [], R.firstHand);
    const theirCard = npc && npc.cards && myCard ? theirs[Math.floor(Math.random() * theirs.length)] : null;
    G = { mode: 'npc', id: null, side: 'a', npc, camp: id, ch: sel.ch, stake: npc ? stake : 0, myCard: npc && npc.cards ? myCard : null, theirCard,
      round: 1, score: { a: 0, b: 0 }, deck: me.deck, hand: me.hand, oppDeck: them.deck, oppHand: them.hand, oppPool: theirs, play: [[], [], []], opp: null, shown: null, picked: -1,
      cheat: null, cheated: false, caught: false, peek: null, history: [], done: null };
    npcChoose();
    say(''); render();
  }
  function npcChoose() {
    const R = R0(), npc = G.npc || { skill: 1 };
    const known = (npc.skill | 0) >= 3 ? G.hand : null;
    G.opp = aiPlay(G.oppHand, G.deck.concat(G.hand), npc.skill | 0, R.perRound, cardOf, known);
    const used = G.opp.flat();
    const left = G.oppHand.slice(); used.forEach(k => { const i = left.indexOf(k); if (i >= 0) left.splice(i, 1); });
    G.oppHand = left;
  }
  function placed() { return G.play.reduce((a, l) => a + l.length, 0); }
  function place(lane) {
    if (G.picked < 0 || placed() >= R0().perRound) return;
    const k = G.hand[G.picked];
    G.hand = G.hand.filter((_, i) => i !== G.picked);
    G.play[lane] = G.play[lane].concat(k);
    G.picked = -1; saveG(); render();
  }
  function unplace(lane, i) {
    const k = G.play[lane][i];
    G.play[lane] = G.play[lane].filter((_, j) => j !== i);
    G.hand = G.hand.concat(k); saveG(); render();
  }
  // after a round: score it, then deal for the next
  function finishRound(res, forfeited) {
    const w = forfeited ? 'b' : res.winner;
    if (w) G.score[w]++;
    G.history.push({ round: G.round, winner: w, wa: res.wa, wb: res.wb, forfeited: !!forfeited });
    const R = R0();
    const over = G.score.a >= R.roundsToWin || G.score.b >= R.roundsToWin || G.round >= R.maxRounds;
    if (over) G.done = G.score.a > G.score.b ? 'win' : G.score.b > G.score.a ? 'loss' : 'draw';
    return over;
  }
  function nextRound() {
    const R = R0(), res = G.shown;
    G.round++;
    let me = draw(G.deck, G.hand, R.drawEachRound + (res ? res.draws[G.side] : 0) + (G.palm || 0));
    G.deck = me.deck; G.hand = me.hand; G.palm = 0;
    if (G.mode === 'npc') { const t = draw(G.oppDeck, G.oppHand, R.drawEachRound + (res ? res.draws.b : 0)); G.oppDeck = t.deck; G.oppHand = t.hand; npcChoose(); }
    G.play = [[], [], []]; G.shown = null; G.picked = -1; G.peek = null; G.reported = false;
    saveG(); render();
  }
  async function revealNpc() {
    const res = resolve({ a: G.play, b: G.opp });
    G.shown = res; G.shownBoard = { a: G.play, b: G.opp };
    const over = finishRound(res, G.caughtNow);
    G.caughtNow = false;
    render();
    if (over) await endNpc();
  }
  async function endNpc() {
    const npc = G.npc;
    const summary = `${G.score.a}–${G.score.b} in rounds`;
    const r = await call(() => sb().rpc('ember_npc_end', { npc: npc ? npc.id : null, ch: G.ch, result: G.done, stake: G.stake || 0, my_card: G.myCard || null, their_card: G.theirCard || null, caught: !!G.caught, summary }), null, G.camp);
    G.settled = !!r;
  }

  // pvp: each side keeps its own deck order and hand in this browser
  const gKey = (g, s) => `hb-ember-${g}-${s}`;
  function saveG() { if (G && G.mode === 'pvp') { try { localStorage.setItem(gKey(G.id, G.side), JSON.stringify({ deck: G.deck, hand: G.hand, round: G.round, score: G.score, history: G.history, play: G.play, reported: G.reported, done: G.done, lastShown: G.lastShown || 0, palm: 0 })); } catch (e) { /* this visit only */ } } }
  function openPvp(id, g) {
    const c = C[id], mine = c.chars.map(x => x.id);
    const side = mine.includes(g.a_ch) && (!mine.includes(g.b_ch) || sel.ch === g.a_ch) ? 'a' : 'b';
    let st = null;
    try { st = JSON.parse(localStorage.getItem(gKey(g.id, side)) || 'null'); } catch (e) { st = null; }
    const R = R0();
    if (!st) { const d = draw(shuffle((side === 'a' ? g.a_deck : g.b_deck) || []), [], R.firstHand); st = { deck: d.deck, hand: d.hand, round: 1, score: { a: 0, b: 0 }, history: [], play: [[], [], []] }; }
    G = { mode: 'pvp', id: g.id, camp: id, side, g, ch: side === 'a' ? g.a_ch : g.b_ch, round: st.round, score: st.score, deck: st.deck, hand: st.hand, play: st.play || [[], [], []], history: st.history || [], reported: !!st.reported, done: st.done || null,
      shown: null, picked: -1, moves: [] };
    saveG(); poll(); render();
  }
  let pollT = null;
  async function poll() {
    clearTimeout(pollT);
    if (!G || G.mode !== 'pvp' || state.tab !== 'embers') return;
    const r = await sb().from('ember_moves').select('*').eq('game_id', G.id);
    const g = await sb().from('ember_games').select('*').eq('id', G.id).maybeSingle();
    if (!G || G.mode !== 'pvp') return;
    if (!r.error) G.moves = r.data || [];
    if (!g.error && g.data) G.g = g.data;
    const mine = G.moves.find(m => m.round === G.round && m.side === G.side), theirs = G.moves.find(m => m.round === G.round && m.side !== G.side);
    if (mine && theirs && !G.shown) {
      const board = { a: (G.side === 'a' ? mine : theirs).lanes, b: (G.side === 'a' ? theirs : mine).lanes };
      G.shown = resolve(board); G.shownBoard = board; say('');
      if (!G.reported) {
        G.reported = true;
        const w = G.shown.winner;
        if (w) G.score[w]++;
        G.history.push({ round: G.round, winner: w, wa: G.shown.wa, wb: G.shown.wb });
        const R = R0();
        if (G.score.a >= R.roundsToWin || G.score.b >= R.roundsToWin || G.round >= R.maxRounds) G.done = G.score.a > G.score.b ? 'a' : G.score.b > G.score.a ? 'b' : 'draw';
        saveG();
        await sb().rpc('ember_report', { g: G.id, rnd: G.round, who: w || 'draw' });
      }
    }
    render();
    if (G && G.mode === 'pvp' && G.g && G.g.status === 'playing') pollT = setTimeout(poll, 2500);
    else if (G && G.g && G.g.status !== 'playing') load(G.camp, true);
  }
  async function lockIn() {
    const r = await call(() => sb().rpc('ember_place', { g: G.id, rnd: G.round, lanes: { l: G.play } }), 'Played. Waiting for the other side…');
    if (r) { G.locked = G.round; saveG(); poll(); }
  }
  function pvpNext() {
    const R = R0(), res = G.shown;
    G.round++;
    const me = draw(G.deck, G.hand, R.drawEachRound + (res ? res.draws[G.side] : 0));
    G.deck = me.deck; G.hand = me.hand; G.play = [[], [], []]; G.shown = null; G.reported = false; G.picked = -1;
    saveG(); poll(); render();
  }

  /* ---------- the page ---------- */
  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Embers · Player’s Handbook';
    if (!ctx.gate(box, 'Embers', 'Embers, the tavern card game: a collection, a deck, and games against house players and each other. Sign in to play.')) return;
    if (!CAT) { loadCat(); box.replaceChildren(el('div', { class: 'empty' }, catErr || 'Shuffling the cards…')); return; }
    const id = ctx.campId();
    if (!C[id] || !C[id].at) { load(id); box.replaceChildren(el('div', { class: 'empty' }, 'Opening Embers…')); return; }
    load(id);
    const c = C[id], dm = admin();
    if (c.missing) { box.replaceChildren(el('div', { class: 'empty' }, SETUP)); return; }
    if (Games && !Games.ready()) { box.replaceChildren(el('div', { class: 'empty' }, 'Opening…')); return; }
    if (Games && !Games.open(id, 'embers')) { box.replaceChildren(el('div', { class: 'em' }, ctx.campSel ? ctx.campSel() : null, Games.closed('embers'))); return; }
    const views = [['play', 'Play'], ['cards', 'Your cards'], ['rules', 'How to play']].concat(dm ? [['house', 'House players and cards']] : []);
    if (!views.some(v => v[0] === sel.view)) sel.view = 'play';
    const playing = G && G.camp === id && !(G.mode === 'npc' && G.done && G.closed);
    box.replaceChildren(el('div', { class: 'em' },
      ctx.campSel ? ctx.campSel() : null,
      Games ? Games.switchEl(id, 'embers') : null,
      CAT.draft && dm ? el('p', { class: 'notice' }, el('strong', {}, 'Draft: '), 'the cards and numbers are waiting for your sign-off (content/cards.json). Players don’t see this note.') : null,
      el('p', { class: 'd-note' }, 'Embers is a tavern card game. Each round you both play up to four cards face down into three lanes, then reveal them: the higher total takes a lane, two lanes take the round, and two rounds take the game.'),
      c.err ? el('p', { class: 'en-msg bad' }, c.err) : null,
      msg ? el('p', { class: 'en-msg ' + (ok ? 'ok' : 'bad'), role: 'status' }, msg) : null,
      c.chars.length > 1 && !playing ? el('label', { class: 'tb-f em-ch' }, el('span', { class: 'k' }, dm ? 'Character' : 'Playing as'),
        el('select', { class: 'select', onchange: x => { sel.ch = x.target.value; keep(); say(''); render(); } }, ...c.chars.map(x => el('option', { value: x.id, selected: x.id === sel.ch }, x.name)))) : null,
      playing ? board(id) : el('div', {},
        el('div', { class: 'em-tabs', role: 'tablist', 'aria-label': 'Embers' }, ...views.map(([k, t]) => el('button', { type: 'button', role: 'tab', class: 'chip' + (sel.view === k ? ' on' : ''), 'aria-selected': String(sel.view === k), onclick: () => { sel.view = k; keep(); say(''); render(); } }, t))),
        sel.view === 'cards' ? cardsView(id) : sel.view === 'rules' ? rulesView() : sel.view === 'house' ? houseView(id) : playView(id))));
  }

  /* ----- Play ----- */
  const opts = { npc: '', stake: 0, wager: false, myCard: '', vs: '', pvpStake: 0, pvpWager: false, pvpCard: '', answerCard: {} };
  function playView(id) {
    const c = C[id], ch = c.chars.find(x => x.id === sel.ch);
    if (!ch) return el('p', { class: 'pl-none' }, admin() ? 'No characters in this campaign yet.' : 'Put a character in this campaign to play.');
    const R = R0(), deck = c.decks.get(ch.id) || [], coll = c.coll.get(ch.id) || new Map();
    if (!coll.size) return el('div', { class: 'em-start' }, el('p', {}, `${ch.name} has no cards yet. Every player starts with the same deck of ${R.deck}.`),
      el('button', { class: 'btn primary', disabled: busy, onclick: () => call(() => sb().rpc('ember_starter', { ch: ch.id, keys: CAT.starter }), `${ch.name} has a starter deck. Build on it under Your cards.`, id) }, 'Take the starter deck'));
    const npcs = c.npcs.filter(n => !n.hidden || admin());
    const npc = npcs.find(n => n.id === opts.npc) || null;
    const others = c.all.filter(x => x.id !== ch.id && !c.chars.some(m => m.id === x.id && !admin()));
    const games = c.games.filter(g => g.a_ch === ch.id || g.b_ch === ch.id);
    const nm = cid => (c.all.find(x => x.id === cid) || {}).name || 'Someone';
    const myCards = [...coll.keys()].filter(k => coll.get(k) > 0);
    const deckOk = deck.length === R.deck;
    return el('div', { class: 'em-play' },
      !deckOk ? el('p', { class: 'notice' }, `${ch.name}’s deck has ${deck.length} of ${R.deck} cards. Finish it under Your cards to play.`) : null,
      el('section', { class: 'em-box' }, el('h2', { class: 'section-head' }, 'Against a house player'),
        el('div', { class: 'hd-row' },
          el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Opponent'), el('select', { class: 'select', onchange: x => { opts.npc = x.target.value; opts.stake = 0; opts.wager = false; render(); } },
            el('option', { value: '', selected: !npc }, 'A stranger (just for fun)'), ...npcs.map(n => el('option', { value: n.id, selected: n.id === opts.npc }, `${n.name} (${(CAT.skills || [])[n.skill] || ''})`)))),
          npc && npc.max_cp > 0 ? el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Stake in gp (0 for fun)'), el('input', { type: 'number', class: 'input num', min: '0', max: String(npc.max_cp / GP), value: String(opts.stake), onchange: x => { opts.stake = Math.max(0, Math.min(npc.max_cp / GP, Number(x.target.value) || 0)); render(); } })) : null),
        npc ? el('p', { class: 'bs-fine' }, npc.note || '', npc.max_cp > 0 ? ` Plays for up to ${gpText(npc.max_cp)}.` : ' Plays just for fun.', npc.cards ? ' Will wager a card.' : '') : el('p', { class: 'bs-fine' }, 'A stranger plays a fair, ordinary game, for nothing but the fun of it.'),
        npc && npc.cards ? el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: opts.wager, onchange: x => { opts.wager = x.target.checked; render(); } }), ' Wager a card too (the winner takes the other’s)') : null,
        npc && npc.cards && opts.wager ? el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Your card at stake'), el('select', { class: 'select', onchange: x => { opts.myCard = x.target.value; } },
          el('option', { value: '' }, 'Choose…'), ...myCards.map(k => el('option', { value: k, selected: k === opts.myCard }, cardOf(k).name)))) : null,
        el('button', { class: 'btn primary', disabled: busy || !deckOk, onclick: () => {
          if (npc && npc.cards && opts.wager && !opts.myCard) { say('Choose the card you’ll wager.'); render(); return; }
          startNpc(id, npc, Math.round((opts.stake || 0) * GP), npc && npc.cards && opts.wager ? opts.myCard : null);
        } }, 'Sit down and deal')),
      el('section', { class: 'em-box' }, el('h2', { class: 'section-head' }, 'Against another player'),
        games.length ? el('ul', { class: 'em-games' }, ...games.slice(0, 10).map(g => {
          const meA = g.a_ch === ch.id, other = nm(meA ? g.b_ch : g.a_ch);
          const stakeT = `${g.stake_cp ? gpText(g.stake_cp) : 'for fun'}${g.cards ? ', a card each' : ''}`;
          return el('li', {},
            g.status === 'asked' && !meA ? el('span', {}, `${other} challenges ${ch.name} (${stakeT}). `,
              g.cards ? el('select', { class: 'select', 'aria-label': 'Your card at stake', onchange: x => { opts.answerCard[g.id] = x.target.value; } }, el('option', { value: '' }, 'Your card at stake…'), ...myCards.map(k => el('option', { value: k }, cardOf(k).name))) : null,
              el('button', { class: 'mini', disabled: busy || !deckOk, onclick: () => call(() => sb().rpc('ember_answer', { g: g.id, yes: true, my_card: opts.answerCard[g.id] || null }), 'Challenge accepted.', id).then(r => { if (r) { const g2 = C[id].games.find(x => x.id === g.id); if (g2) openPvp(id, g2); } }) }, 'Accept'),
              el('button', { class: 'mini', disabled: busy, onclick: () => call(() => sb().rpc('ember_answer', { g: g.id, yes: false, my_card: null }), 'Turned down.', id) }, 'Turn down'))
            : g.status === 'asked' ? el('span', {}, `Waiting for ${other} to answer (${stakeT}). `, el('button', { class: 'mini', disabled: busy, onclick: () => call(() => sb().rpc('ember_answer', { g: g.id, yes: false, my_card: null }), 'Withdrawn.', id) }, 'Withdraw'))
            : g.status === 'playing' ? el('span', {}, `Playing ${other} (${stakeT}). `, el('button', { class: 'mini', onclick: () => openPvp(id, g) }, 'Open the game'))
            : el('span', {}, `${g.status === 'done' ? (g.winner === 'draw' ? `Drew with ${other}` : (g.winner === 'a') === meA ? `Beat ${other}` : `Lost to ${other}`) : g.status === 'disputed' ? `A dispute with ${other}: your DM will sort it` : `${cap(g.status)}: ${other}`} (${stakeT}).`));
        })) : null,
        others.length ? el('div', {},
          el('div', { class: 'hd-row' },
            el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Challenge'), el('select', { class: 'select', onchange: x => { opts.vs = x.target.value; } }, el('option', { value: '' }, 'Choose…'), ...others.map(x => el('option', { value: x.id, selected: x.id === opts.vs }, x.name)))),
            el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Stake in gp (0 for fun)'), el('input', { type: 'number', class: 'input num', min: '0', value: String(opts.pvpStake), onchange: x => { opts.pvpStake = Math.max(0, Number(x.target.value) || 0); } }))),
          el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: opts.pvpWager, onchange: x => { opts.pvpWager = x.target.checked; render(); } }), ' Wager a card too (the winner takes the other’s)'),
          opts.pvpWager ? el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Your card at stake'), el('select', { class: 'select', onchange: x => { opts.pvpCard = x.target.value; } }, el('option', { value: '' }, 'Choose…'), ...myCards.map(k => el('option', { value: k, selected: k === opts.pvpCard }, cardOf(k).name)))) : null,
          el('button', { class: 'btn', disabled: busy || !deckOk, onclick: () => {
            if (!opts.vs) { say('Choose who to challenge.'); render(); return; }
            call(() => sb().rpc('ember_challenge', { me: ch.id, them: opts.vs, stake: Math.round(opts.pvpStake * GP), cards_on: opts.pvpWager, my_card: opts.pvpWager ? opts.pvpCard || null : null }), 'Challenge sent.', id);
          } }, 'Send the challenge'))
          : el('p', { class: 'bs-fine' }, 'No one else in this campaign to challenge yet.')));
  }

  /* ----- the board ----- */
  function board(id) {
    const R = R0(), L = LANES();
    const npc = G.mode === 'npc', you = G.side, them = you === 'a' ? 'b' : 'a';
    const oppName = npc ? (G.npc ? G.npc.name : 'The stranger') : (C[id].all.find(x => x.id === (G.side === 'a' ? G.g.b_ch : G.g.a_ch)) || {}).name || 'Your opponent';
    const res = G.shown, sb0 = G.shownBoard;
    const mineIn = G.mode === 'pvp' && (G.moves || []).some(m => m.round === G.round && m.side === G.side);
    const canPlay = !res && !G.done && !mineIn;
    const laneEl = (L1, i) => {
      const r = res ? res.lanes[i] : null;
      const theirCards = res ? r[them] : null, myCards = res ? r[you] : null;
      const peekHere = npc && G.peek === i && !res;
      return el('section', { class: 'em-lane l-' + L1.key + (r && r.win === you ? ' won' : r && r.win === them ? ' lost' : ''), 'aria-label': cap(L1.name) },
        el('h3', { class: 'em-lh' }, cap(L1.name), el('span', { class: 'bs-fine' }, ` ${SUIT(L1.suit)} +1`)),
        el('div', { class: 'em-row them' }, ...(res ? theirCards.map(x => cardEl(x.key, { small: true, power: x.power })).concat(res.burnt.filter(x => x.side === them && x.lane === i).map(x => cardEl(x.key, { small: true, gone: true, what: 'burned' })))
          : peekHere ? G.opp[i].map(k => cardEl(k, { small: true })) : npc ? G.opp[i].map(() => back(true)) : [])),
        res ? el('p', { class: 'em-tot' }, `${oppName}: ${r['t' + them]} · You: ${r['t' + you]}`, el('strong', {}, r.win === you ? ' · yours' : r.win === them ? ' · theirs' : ' · tied')) : null,
        el('div', { class: 'em-row you' }, ...(res ? myCards.map(x => cardEl(x.key, { small: true, power: x.power })).concat(res.burnt.filter(x => x.side === you && x.lane === i).map(x => cardEl(x.key, { small: true, gone: true, what: 'burned' })))
          : G.play[i].map((k, j) => cardEl(k, { small: true, what: canPlay ? 'Take it back' : '', onclick: canPlay ? () => unplace(i, j) : null })))),
        canPlay ? el('button', { class: 'btn small em-put', disabled: G.picked < 0 || placed() >= R.perRound, onclick: () => place(i) }, `Play it in ${L1.name}`) : null);
    };
    const end = G.done ? (npc ? G.done : G.done === 'draw' ? 'draw' : G.done === you ? 'win' : 'loss') : null;
    return el('div', { class: 'em-table' },
      el('div', { class: 'em-score', role: 'status' },
        el('strong', {}, `Round ${G.round}`), ` · You ${G.score[you]} – ${G.score[them]} ${oppName}`,
        npc && G.stake ? ` · ${gpText(G.stake)} at stake` : '', npc && G.myCard ? ` · your ${cardOf(G.myCard).name} against their ${cardOf(G.theirCard).name}` : '',
        !npc && G.g ? ` · ${G.g.stake_cp ? gpText(G.g.stake_cp) : 'for fun'}${G.g.cards ? ', a card each' : ''}` : ''),
      el('div', { class: 'em-lanes' }, ...L.map(laneEl)),
      res ? el('div', { class: 'em-res', 'aria-live': 'polite' },
        el('p', {}, el('strong', {}, G.history.length && G.history[G.history.length - 1].forfeited ? 'Caught cheating: the round goes to them.' : res.winner === you ? 'You take the round.' : res.winner === them ? `${oppName} takes the round.` : 'The round is drawn.')),
        res.log.length ? el('ul', { class: 'em-log' }, ...res.log.map(t => el('li', {}, t))) : null,
        end ? el('p', { class: 'em-end ' + end }, end === 'win' ? `You win the game${npc && G.stake ? ` and ${gpText(G.stake)}` : ''}${npc && G.theirCard ? `, and their ${cardOf(G.theirCard).name}` : ''}.` : end === 'loss' ? `${oppName} wins the game.` : 'The game is drawn.') : null,
        end ? el('button', { class: 'btn primary', onclick: () => { clearTimeout(pollT); if (G.mode === 'pvp') { try { localStorage.removeItem(gKey(G.id, G.side)); } catch (e) { /* fine */ } } G = null; say(''); load(id, true); render(); } }, 'Leave the table')
          : el('button', { class: 'btn primary', onclick: () => (npc ? nextRound() : pvpNext()) }, 'Next round')) : null,
      !res && !G.done ? el('div', { class: 'em-hand-wrap' },
        el('h3', { class: 'em-lh' }, mineIn ? `Waiting for ${oppName} to play…` : `Your hand (${G.hand.length}) · play up to ${R.perRound} cards, then ${npc ? 'reveal' : 'lock them in'}`,
          el('span', { class: 'bs-fine' }, ` ${G.deck.length} left in your deck`)),
        el('div', { class: 'em-hand' }, ...G.hand.map((k, i) => cardEl(k, { on: G.picked === i, flavour: true, disabled: !canPlay, what: canPlay ? 'Pick it, then choose a lane' : '', onclick: canPlay ? () => { G.picked = G.picked === i ? -1 : i; render(); } : null }))),
        canPlay ? el('div', { class: 'hd-row' },
          npc ? el('button', { class: 'btn primary', onclick: () => revealNpc() }, placed() ? 'Reveal' : 'Pass and reveal') : el('button', { class: 'btn primary', disabled: busy, onclick: () => lockIn() }, placed() ? 'Lock them in' : 'Pass this round'),
          npc && !G.cheated ? cheatBox() : null,
          el('button', { class: 'btn ghost', onclick: () => { if (confirm(npc ? 'Leave the table? The game ends as a loss.' : 'Leave the table for now? You can open the game again from Play.')) { if (npc) { G.done = 'loss'; endNpc().then(() => { G = null; render(); }); } else { clearTimeout(pollT); G = null; render(); } } } }, 'Leave the table')) : null) : null,
      G.history.length ? el('p', { class: 'bs-fine' }, 'Rounds: ' + G.history.map(h => `${h.round}: ${h.forfeited ? 'caught' : h.winner === you ? 'you' : h.winner === them ? 'them' : 'drawn'}`).join(', ')) : null);
  }
  function cheatBox() {
    if (G.cheat === 'ask') return el('div', { class: 'em-cheat', role: 'group', 'aria-label': 'Cheat' },
      el('p', {}, 'Roll Sleight of Hand at the table. Did it work?'),
      el('div', { class: 'hd-row' },
        el('label', { class: 'tb-f sm' }, el('span', { class: 'k' }, 'The trick'), el('select', { class: 'select', onchange: x => { G.cheatKind = x.target.value; } },
          el('option', { value: 'peek', selected: G.cheatKind !== 'palm' }, 'Peek at one lane'), el('option', { value: 'palm', selected: G.cheatKind === 'palm' }, 'Palm two extra cards'))),
        el('button', { class: 'btn small', onclick: () => {
          G.cheated = true; G.cheat = null;
          if (G.cheatKind === 'palm') { const d = draw(G.deck, G.hand, 2); G.deck = d.deck; G.hand = d.hand; say('Two cards slip into your hand.', true); }
          else { const best = [0, 1, 2].sort((x, y) => G.opp[y].length - G.opp[x].length)[0]; G.peek = best; say(`You catch a glimpse of ${LANES()[best].name}.`, true); }
          render();
        } }, 'It worked'),
        el('button', { class: 'btn small', onclick: () => { G.cheated = true; G.caught = true; G.caughtNow = true; G.cheat = null; say('Caught! This round goes to them, and your DM will hear of it.'); revealNpc(); } }, 'I was caught')));
    return el('button', { class: 'btn ghost', onclick: () => { G.cheat = 'ask'; render(); } }, 'Cheat (once a game)');
  }

  /* ----- Your cards: the collection and the deck ----- */
  let edit = null;   // the deck being built: { ch, keys }
  function cardsView(id) {
    const c = C[id], ch = c.chars.find(x => x.id === sel.ch);
    if (!ch) return el('p', { class: 'pl-none' }, 'Put a character in this campaign to collect cards.');
    const R = R0(), coll = c.coll.get(ch.id) || new Map();
    if (!edit || edit.ch !== ch.id) edit = { ch: ch.id, keys: (c.decks.get(ch.id) || []).filter(k => (coll.get(k) || 0) > 0) };
    const inDeck = k => edit.keys.filter(x => x === k).length;
    const limit = k => Math.min(coll.get(k) || 0, R.copies[cardOf(k).rarity] || 1);
    const keys = [...coll.keys()].filter(k => coll.get(k) > 0).sort((x, y) => { const a = cardOf(x), b = cardOf(y); return a.suit.localeCompare(b.suit) || (b.power - a.power) || a.name.localeCompare(b.name); });
    const P = CAT.pack || { size: 5, price: 5 };
    const dirty = JSON.stringify(edit.keys.slice().sort()) !== JSON.stringify((c.decks.get(ch.id) || []).slice().sort());
    return el('div', { class: 'em-cards' },
      !coll.size ? el('div', { class: 'em-start' }, el('p', {}, `${ch.name} has no cards yet.`),
        el('button', { class: 'btn primary', disabled: busy, onclick: () => call(() => sb().rpc('ember_starter', { ch: ch.id, keys: CAT.starter }), `${ch.name} has a starter deck.`, id).then(() => { edit = null; render(); }) }, 'Take the starter deck')) : null,
      coll.size ? el('section', { class: 'em-box' },
        el('h2', { class: 'section-head' }, `The deck (${edit.keys.length} of ${R.deck})`),
        el('p', { class: 'bs-fine' }, `Up to ${R.copies.c} of an ordinary card, and 1 of a rare or legend card.`),
        el('div', { class: 'em-hand' }, ...edit.keys.slice().sort((x, y) => cardOf(x).name.localeCompare(cardOf(y).name)).map(k => cardEl(k, { small: true, what: 'Take it out of the deck', onclick: () => { const i = edit.keys.indexOf(k); edit.keys.splice(i, 1); render(); } }))),
        el('div', { class: 'hd-row' },
          el('button', { class: 'btn primary', disabled: busy || !dirty, onclick: () => call(() => sb().rpc('ember_deck_save', { ch: ch.id, keys: edit.keys }), edit.keys.length === R.deck ? 'Deck saved.' : `Deck saved. It needs ${R.deck} cards to play.`, id) }, 'Save the deck'),
          dirty ? el('button', { class: 'btn ghost', onclick: () => { edit = null; render(); } }, 'Undo changes') : null)) : null,
      coll.size ? el('section', { class: 'em-box' },
        el('h2', { class: 'section-head' }, `${ch.name}’s cards (${[...coll.values()].reduce((a, b) => a + b, 0)})`),
        el('p', { class: 'bs-fine' }, 'Tap a card to put it in the deck.'),
        el('div', { class: 'em-hand' }, ...keys.map(k => cardEl(k, { count: coll.get(k), flavour: true, disabled: inDeck(k) >= limit(k) || edit.keys.length >= R.deck, what: inDeck(k) >= limit(k) ? 'As many as the deck can hold' : 'Put it in the deck', onclick: () => { edit.keys.push(k); render(); } })))) : null,
      coll.size ? el('section', { class: 'em-box' },
        el('h2', { class: 'section-head' }, 'More cards'),
        el('p', { class: 'bs-fine' }, `A pack is ${P.size} cards, about one in seven of them rare, for ${P.price} gp from ${ch.name}’s purse. You can also win cards from house players who wager them, and from other players. Legend cards come only from the story.`),
        el('button', { class: 'btn', disabled: busy, onclick: () => { const keys2 = packOf(P.size); call(() => sb().rpc('ember_pack', { ch: ch.id, keys: keys2, price_cp: Math.round(P.price * GP) }), `In the pack: ${keys2.map(k => cardOf(k).name).join(', ')}.`, id).then(() => { edit = null; render(); }); } }, `Buy a pack (${P.price} gp)`)) : null);
  }

  /* ----- How to play ----- */
  function rulesView() {
    const R = R0(), L = LANES();
    return el('div', { class: 'em-rules' },
      el('h2', { class: 'section-head' }, 'How to play'),
      el('ol', {},
        el('li', {}, `Each player brings a deck of ${R.deck} cards and draws ${R.firstHand}.`),
        el('li', {}, `Each round, both players play up to ${R.perRound} cards face down into the three lanes: ${L.map(x => x.name).join(', ')}. Then both reveal.`),
        el('li', {}, 'Abilities happen in order: Gust, then Mirror, then Burn, then Scorch and Bribe, then Rally, Pair and Lone.'),
        el('li', {}, `Each lane favours a suit: ${L.map(x => `${SUIT(x.suit)} get +1 in ${x.name}`).join(', ')}.`),
        el('li', {}, 'The higher total takes a lane. Take more lanes than the other player to win the round.'),
        el('li', {}, `Win ${R.roundsToWin} rounds to win the game. After ${R.maxRounds} rounds, whoever has won more rounds wins.`),
        el('li', {}, `Cards played are discarded. At the start of each new round you draw ${R.drawEachRound}, plus one for each Draw card you played, up to a hand of ${R.maxHand}.`)),
      el('h3', { class: 'cf-h' }, 'Abilities'),
      el('ul', {}, ...Object.keys(CAT.abilities || {}).map(a => el('li', {}, ABIL_TEXT(a)))),
      el('h3', { class: 'cf-h' }, 'Playing for stakes'),
      el('p', {}, 'Games can be just for fun. A house player may play for coin, and some will wager a card, but only if you tick it. Against another player, you choose the stake and whether a card is at stake. The winner takes the coin, and the wagered card.'),
      el('h3', { class: 'cf-h' }, 'Cheating'),
      el('p', {}, 'Once a game against a house player, you can try a trick: peek at one of their lanes, or palm two extra cards. Roll Sleight of Hand at the table. If you’re caught, you lose the round, and the house hears of it.'));
  }

  /* ----- the DM: house players, giving cards, legends, the log ----- */
  const nf = { name: '', skill: 1, suit: '', max: 0, cards: false, faction: '', note: '' };
  const gv = { ch: '', card: '', n: 1 };
  const lf = { name: '', suit: 'blades', power: 5, abilities: [], flavour: '' };
  function houseView(id) {
    const c = C[id];
    const F = H.Standing && H.Standing.factions ? H.Standing.factions() : [];
    const all = (CAT.cards || []).map(x => x.key).concat([...legends.keys()]);
    if (!c.all.some(x => x.id === gv.ch)) gv.ch = c.all[0] ? c.all[0].id : '';
    const abil = Object.keys(CAT.abilities || {});
    return el('div', { class: 'em-house' },
      el('section', { class: 'em-box' }, el('h2', { class: 'section-head' }, 'House players'),
        el('p', { class: 'bs-fine' }, 'The card players the party can sit down with: in a tavern, on a ship, at court. Hidden ones aren’t offered to players.'),
        c.npcs.length ? el('ul', { class: 'em-games' }, ...c.npcs.map(n => el('li', {}, el('strong', {}, n.name), ` · ${(CAT.skills || [])[n.skill]}${n.suit ? ', favours ' + SUIT(n.suit) : ''} · ${n.max_cp ? 'up to ' + gpText(n.max_cp) : 'for fun'}${n.cards ? ' · wagers cards' : ''}${n.faction_id ? ' · plays for ' + ((F.find(f => f.id === n.faction_id) || {}).name || 'a faction') : ''}${n.hidden ? ' · hidden' : ''} `,
          el('button', { class: 'mini', disabled: busy, onclick: () => call(() => sb().from('ember_npcs').update({ hidden: !n.hidden }).eq('id', n.id), null, id) }, n.hidden ? 'Show to players' : 'Hide'),
          el('button', { class: 'mini', disabled: busy, onclick: () => { if (confirm(`Remove ${n.name}?`)) call(() => sb().from('ember_npcs').delete().eq('id', n.id), 'Removed.', id); } }, 'Remove')))) : el('p', { class: 'pl-none' }, 'None yet. Players can still play a stranger, just for fun.'),
        el('div', { class: 'hd-row' },
          el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Name'), el('input', { type: 'text', maxlength: '60', value: nf.name, placeholder: 'e.g. One-Eyed Marl', oninput: x => { nf.name = x.target.value; } })),
          el('label', { class: 'tb-f sm' }, el('span', { class: 'k' }, 'How good'), el('select', { class: 'select', onchange: x => { nf.skill = +x.target.value; } }, ...(CAT.skills || []).map((s, i) => el('option', { value: String(i), selected: i === nf.skill }, s)))),
          el('label', { class: 'tb-f sm' }, el('span', { class: 'k' }, 'Favourite suit'), el('select', { class: 'select', onchange: x => { nf.suit = x.target.value; } }, el('option', { value: '' }, 'None'), ...Object.keys(CAT.suits || {}).map(s => el('option', { value: s, selected: s === nf.suit }, SUIT(s))))),
          el('label', { class: 'tb-f sm' }, el('span', { class: 'k' }, 'Most they’ll stake (gp)'), el('input', { type: 'number', class: 'input num', min: '0', value: String(nf.max), onchange: x => { nf.max = Math.max(0, Number(x.target.value) || 0); } }))),
        el('div', { class: 'hd-row' },
          el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'The house they play for (optional)'), el('select', { class: 'select', onchange: x => { nf.faction = x.target.value; } }, el('option', { value: '' }, 'None'), ...F.map(f => el('option', { value: f.id, selected: f.id === nf.faction }, f.name)))),
          el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'A line about them (optional)'), el('input', { type: 'text', maxlength: '300', value: nf.note, oninput: x => { nf.note = x.target.value; } }))),
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: nf.cards, onchange: x => { nf.cards = x.target.checked; } }), ' Wagers a card when the player asks'),
        el('button', { class: 'btn primary', disabled: busy, onclick: () => {
          if (!nf.name.trim()) { say('Name the house player.'); render(); return; }
          call(() => sb().from('ember_npcs').insert({ campaign_id: id, name: nf.name.trim(), skill: nf.skill, suit: nf.suit || null, max_cp: Math.round(nf.max * GP), cards: nf.cards, faction_id: nf.faction || null, note: nf.note.trim() || null }), `${nf.name.trim()} is at the table.`, id).then(r => { if (r) Object.assign(nf, { name: '', note: '', max: 0, cards: false }); });
        } }, 'Add the house player')),
      el('section', { class: 'em-box' }, el('h2', { class: 'section-head' }, 'Give cards'),
        el('div', { class: 'hd-row' },
          el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'To'), el('select', { class: 'select', onchange: x => { gv.ch = x.target.value; } }, ...c.all.map(x => el('option', { value: x.id, selected: x.id === gv.ch }, x.name)))),
          el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Card'), el('select', { class: 'select', onchange: x => { gv.card = x.target.value; } }, el('option', { value: '' }, 'Choose…'), ...all.map(k => el('option', { value: k, selected: k === gv.card }, `${cardOf(k).name}${cardOf(k).rarity === 'l' ? ' (legend)' : ''}`)))),
          el('label', { class: 'tb-f sm' }, el('span', { class: 'k' }, 'How many (− takes away)'), el('input', { type: 'number', class: 'input num', min: '-20', max: '20', value: String(gv.n), onchange: x => { gv.n = Math.max(-20, Math.min(20, parseInt(x.target.value, 10) || 1)); } }))),
        el('div', { class: 'hd-row' },
          el('button', { class: 'btn', disabled: busy, onclick: () => { if (!gv.card) { say('Choose the card.'); render(); return; } call(() => sb().rpc('ember_give', { ch: gv.ch, card_k: gv.card, d: gv.n }), `${gv.n > 0 ? 'Gave' : 'Took'} ${Math.abs(gv.n)} ${cardOf(gv.card).name}.`, id); } }, 'Give'),
          el('button', { class: 'btn', disabled: busy, onclick: async () => { const keys = packOf(); for (const k of keys) { const r = await call(() => sb().rpc('ember_give', { ch: gv.ch, card_k: k, d: 1 }), null); if (!r) return; } say(`Gave a pack: ${keys.map(k => cardOf(k).name).join(', ')}.`, true); load(id, true); } }, 'Give a free pack'))),
      el('section', { class: 'em-box' }, el('h2', { class: 'section-head' }, 'Legend cards'),
        el('p', { class: 'bs-fine' }, 'One of a kind, made by you, and seen by players only once someone in the campaign owns one. Give them with Give cards.'),
        legends.size ? el('div', { class: 'em-hand' }, ...[...legends.keys()].map(k => cardEl(k, { flavour: true }))) : null,
        el('div', { class: 'hd-row' },
          el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Name'), el('input', { type: 'text', maxlength: '60', value: lf.name, oninput: x => { lf.name = x.target.value; } })),
          el('label', { class: 'tb-f sm' }, el('span', { class: 'k' }, 'Suit'), el('select', { class: 'select', onchange: x => { lf.suit = x.target.value; } }, ...Object.keys(CAT.suits || {}).map(s => el('option', { value: s, selected: s === lf.suit }, SUIT(s))))),
          el('label', { class: 'tb-f sm' }, el('span', { class: 'k' }, 'Power'), el('input', { type: 'number', class: 'input num', min: '0', max: '9', value: String(lf.power), onchange: x => { lf.power = Math.max(0, Math.min(9, parseInt(x.target.value, 10) || 0)); } }))),
        el('fieldset', { class: 'em-abil' }, el('legend', {}, 'Abilities (up to 3)'), ...abil.map(a => el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: lf.abilities.includes(a), onchange: x => { lf.abilities = x.target.checked ? lf.abilities.concat(a).slice(0, 3) : lf.abilities.filter(y => y !== a); render(); } }), ' ' + ABIL(a)))),
        el('label', { class: 'tb-f wide' }, el('span', { class: 'k' }, 'Flavour (optional)'), el('input', { type: 'text', maxlength: '300', value: lf.flavour, oninput: x => { lf.flavour = x.target.value; } })),
        el('button', { class: 'btn primary', disabled: busy, onclick: () => {
          const n = lf.name.trim(); if (!n) { say('Name the legend.'); render(); return; }
          const key = 'L-' + (n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'card') + '-' + Math.random().toString(36).slice(2, 6);
          call(() => sb().from('ember_legends').insert({ key, name: n, suit: lf.suit, power: lf.power, abilities: lf.abilities, flavour: lf.flavour.trim() || null }), `${n} is ready to give.`, id).then(r => { if (r) Object.assign(lf, { name: '', abilities: [], flavour: '' }); });
        } }, 'Make the legend card')),
      el('section', { class: 'em-box' }, el('h2', { class: 'section-head' }, 'What happened'),
        c.log.length ? el('ul', { class: 'em-log' }, ...c.log.map(l => el('li', {}, l.text))) : el('p', { class: 'pl-none' }, 'Nothing yet.')));
  }

  return { page, load, _engine: { resolve, aiPlay, npcDeck, randomPlay, cardOf, setCat: j => { CAT = j; } } };
};
