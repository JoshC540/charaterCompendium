/* Classic card games (Party → Card games): Blackjack and Poker (Texas hold 'em), with an ordinary 52-card deck.
   Both are played like Fates: a player sits one of their characters with the Embers house players (or strangers,
   just for fun), the game runs in this browser, and the database settles any stake (classic_end). The DM can also
   run a table of several characters on one screen, passed round (classic_table_end).
   - Blackjack: a dealer (a house player, or the tavern's own dealer for fun) against everyone else. Hit, stand,
     double on two cards, split a pair once. Blackjack pays 3 to 2; the dealer stands on every 17. Four decks in the shoe.
   - Poker: Texas hold 'em, fixed limit. The stake is the small bet (blinds half and one stake; the turn and river bet
     two stakes; three bets a round at most). Each hand is settled as it ends.
   Once a game, a player at a house table may cheat on a Sleight of Hand roll at the table (DM says if it worked).
   The engine (deck, hand values, hands of poker, the house players' choices) is plain functions, exported as _engine. */
window.HandbookClassic = function (H) {
  'use strict';
  const { el, Notes, Games } = H;
  const render = () => H.render && H.render();
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e || 'Something went wrong'));
  const missing = e => /does not exist|schema cache|could not find the function/i.test(String((e && e.message) || e));
  const SETUP = 'Run the latest supabase/setup.sql to switch on Blackjack and Poker.';
  const GP = 10000;
  const gpText = cp => { const g = Number(cp) / GP; return `${Number.isInteger(g) ? g.toLocaleString('en-GB') : g.toFixed(2)} gp`; };
  const SKILLS = ['Novice', 'Regular', 'Sharp', 'Card shark'];
  const NAME = { blackjack: 'Blackjack', poker: 'Poker' };

  /* ---------- playing cards ---------- */
  // a card is { r: 2…14 (11 jack, 12 queen, 13 king, 14 ace), s: 0 hearts, 1 diamonds, 2 clubs, 3 spades }
  const SUIT = ['♥', '♦', '♣', '♠'];
  const SUIT_NAME = ['Hearts', 'Diamonds', 'Clubs', 'Spades'];
  const RANK = r => (r <= 10 ? String(r) : ['J', 'Q', 'K', 'A'][r - 11]);
  const RANK_NAME = r => (r <= 10 ? String(r) : ['Jack', 'Queen', 'King', 'Ace'][r - 11]);
  const cardText = c => `${RANK(c.r)}${SUIT[c.s]}`;
  const cardLong = c => `${RANK_NAME(c.r)} of ${SUIT_NAME[c.s]}`;
  const red = c => c.s < 2;
  function makeDeck(decks = 1) {
    const d = [];
    for (let k = 0; k < decks; k++) for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) d.push({ r, s });
    return d;
  }
  const shuffle = arr => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  function cardEl(c, opts = {}) {
    if (!c || opts.back) return el('div', { class: 'pc back' + (opts.small ? ' small' : ''), role: 'img', 'aria-label': 'A card face down' }, el('span', { class: 'pc-back', 'aria-hidden': 'true' }));
    return el('div', { class: `pc ${red(c) ? 'red' : 'black'}${opts.small ? ' small' : ''}${opts.hi ? ' hi' : ''}`, role: 'img', 'aria-label': cardLong(c) },
      el('span', { class: 'pc-r', 'aria-hidden': 'true' }, RANK(c.r)),
      el('span', { class: 'pc-s', 'aria-hidden': 'true' }, SUIT[c.s]));
  }

  /* ================================================================== */
  /* Blackjack                                                           */
  /* ================================================================== */
  const bjVal = c => (c.r === 14 ? 11 : c.r >= 10 ? 10 : c.r);
  function handValue(cards) {
    let t = 0, aces = 0;
    for (const c of cards) { t += bjVal(c); if (c.r === 14) aces++; }
    while (t > 21 && aces) { t -= 10; aces--; }
    return { total: t, soft: aces > 0 };
  }
  const natural = h => h.cards.length === 2 && !h.split && handValue(h.cards).total === 21;

  // seats: [{ id, name, npc, skill }] (the players); dealer: { id, name, skill }
  function bjNew(seats, dealer) {
    return { game: 'blackjack', seats: seats.map(s => Object.assign({ net: 0, hands: [] }, s)), dealer: Object.assign({ cards: [] }, dealer),
      shoe: shuffle(makeDeck(4)), round: 0, phase: 'idle', turn: 0, hand: 0, log: [], cheatUsed: false, cheat: null, caught: false, peek: false, played: 0 };
  }
  function bjCard(T) {
    if (T.shoe.length < 15) { T.shoe = shuffle(makeDeck(4)); T.log.unshift('The dealer shuffles a fresh shoe.'); }
    return T.shoe.pop();
  }
  function bjDeal(T) {
    if (T.shoe.length < 52) { T.shoe = shuffle(makeDeck(4)); T.log.unshift('The dealer shuffles a fresh shoe.'); }
    T.round += 1; T.phase = 'play'; T.turn = 0; T.hand = 0; T.peek = false; T.cheat = null;
    for (const s of T.seats) s.hands = [{ cards: [bjCard(T)], bet: 1, done: false, result: null }];
    T.dealer.cards = [bjCard(T)];
    for (const s of T.seats) s.hands[0].cards.push(bjCard(T));
    T.dealer.cards.push(bjCard(T));
    T.log.unshift(`Hand ${T.round}: ${T.dealer.name} shows ${cardLong(T.dealer.cards[0])}.`);
    for (const s of T.seats) if (natural(s.hands[0])) { s.hands[0].done = true; T.log.unshift(`${s.name} has blackjack!`); }
    // the dealer checks for blackjack under an ace or a ten
    if (bjVal(T.dealer.cards[0]) >= 10 && handValue(T.dealer.cards).total === 21) {
      T.log.unshift(`${T.dealer.name} turns over ${cardLong(T.dealer.cards[1])}: blackjack.`);
      bjFinish(T); return;
    }
    bjSkipDone(T);
  }
  // move the turn on past finished hands; the dealer plays when everyone is done
  function bjSkipDone(T) {
    while (T.turn < T.seats.length) {
      const s = T.seats[T.turn];
      while (T.hand < s.hands.length && s.hands[T.hand].done) T.hand++;
      if (T.hand < s.hands.length) return;
      T.turn++; T.hand = 0;
    }
    bjDealer(T);
  }
  const bjCur = T => (T.phase === 'play' && T.turn < T.seats.length ? T.seats[T.turn].hands[T.hand] : null);
  function bjCan(T) {
    const h = bjCur(T); if (!h) return {};
    const s = T.seats[T.turn];
    return { hit: true, stand: true, double: h.cards.length === 2, split: h.cards.length === 2 && s.hands.length === 1 && bjVal(h.cards[0]) === bjVal(h.cards[1]) };
  }
  function bjAct(T, what) {
    const s = T.seats[T.turn], h = bjCur(T);
    if (!h) return;
    const can = bjCan(T);
    if (what === 'hit') {
      const c = bjCard(T); h.cards.push(c);
      const v = handValue(h.cards).total;
      T.log.unshift(`${s.name} hits: ${cardLong(c)}, ${v}${v > 21 ? ', bust' : ''}.`);
      if (v >= 21) h.done = true;
    } else if (what === 'stand') {
      h.done = true; T.log.unshift(`${s.name} stands on ${handValue(h.cards).total}.`);
    } else if (what === 'double' && can.double) {
      h.bet = 2; const c = bjCard(T); h.cards.push(c); h.done = true;
      const v = handValue(h.cards).total;
      T.log.unshift(`${s.name} doubles: ${cardLong(c)}, ${v}${v > 21 ? ', bust' : ''}.`);
    } else if (what === 'split' && can.split) {
      const b = { cards: [h.cards.pop(), bjCard(T)], bet: 1, done: false, result: null, split: true };
      h.cards.push(bjCard(T)); h.split = true;
      s.hands.push(b);
      T.log.unshift(`${s.name} splits into ${h.cards.map(cardText).join(' ')} and ${b.cards.map(cardText).join(' ')}.`);
      // split aces take one card each
      if (h.cards[0].r === 14) { h.done = true; b.done = true; }
      for (const x of [h, b]) if (handValue(x.cards).total === 21) x.done = true;
    }
    bjSkipDone(T);
  }
  function bjDealer(T) {
    T.phase = 'dealer';
    const live = T.seats.some(s => s.hands.some(h => handValue(h.cards).total <= 21 && !natural(h)));
    T.log.unshift(`${T.dealer.name} turns over ${cardLong(T.dealer.cards[1])}: ${handValue(T.dealer.cards).total}.`);
    if (live) {
      while (handValue(T.dealer.cards).total < 17) {
        const c = bjCard(T); T.dealer.cards.push(c);
        T.log.unshift(`${T.dealer.name} draws ${cardLong(c)}: ${handValue(T.dealer.cards).total}.`);
      }
    }
    bjFinish(T);
  }
  // each hand's result in stakes: blackjack +1.5, win +bet, push 0, loss −bet
  function bjFinish(T) {
    const d = handValue(T.dealer.cards).total, dNat = T.dealer.cards.length === 2 && d === 21;
    for (const s of T.seats) {
      let won = 0;
      for (const h of s.hands) {
        const v = handValue(h.cards).total;
        let r;
        if (natural(h) && !dNat) r = 'blackjack';
        else if (dNat) r = natural(h) ? 'push' : 'loss';
        else if (v > 21) r = 'loss';
        else if (d > 21 || v > d) r = 'win';
        else if (v === d) r = 'push';
        else r = 'loss';
        h.result = r;
        won += r === 'blackjack' ? 1.5 : r === 'win' ? h.bet : r === 'loss' ? -h.bet : 0;
      }
      s.last = won; s.net += won;
    }
    T.phase = 'over'; T.played += 1;
    T.log.unshift(T.seats.map(s => `${s.name} ${s.last > 0 ? 'wins' : s.last < 0 ? 'loses' : 'pushes'}${s.hands.length > 1 ? ` (${s.hands.map(h => h.result).join(', ')})` : ''}`).join('; ') + '.');
  }
  // a house player's choice: 'hit', 'stand', 'double' or 'split'. skill 0 Novice … 3 Card shark.
  function bjAi(T, skill, rnd = Math.random) {
    const h = bjCur(T); const can = bjCan(T);
    const { total, soft } = handValue(h.cards);
    const up = bjVal(T.dealer.cards[0]);
    if (skill === 0) return total < 13 + Math.floor(rnd() * 4) ? 'hit' : 'stand';
    if (skill >= 2 && can.split && (h.cards[0].r === 14 || bjVal(h.cards[0]) === 8)) return 'split';
    if (skill >= 2 && can.double && !soft && (total === 11 || (total === 10 && up <= 9))) return 'double';
    if (soft) return total <= 17 || (total === 18 && up >= 9 && skill >= 2) ? 'hit' : 'stand';
    if (total <= 11) return 'hit';
    if (up >= 7) return total < 17 ? 'hit' : 'stand';
    if (skill >= 1 && total === 12 && up <= 3) return 'hit';
    return 'stand';
  }

  /* ================================================================== */
  /* Poker: Texas hold 'em, fixed limit                                  */
  /* ================================================================== */
  const CATS = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];
  // the best straight's top card from a set of ranks (an ace also counts low), or 0
  function topStraight(ranks) {
    const has = new Set(ranks); if (has.has(14)) has.add(1);
    for (let t = 14; t >= 5; t--) { let ok = true; for (let k = 0; k < 5; k++) if (!has.has(t - k)) { ok = false; break; } if (ok) return t; }
    return 0;
  }
  // the value of the best five cards out of 5 to 7: { score, cat, name, best }
  function evalHand(cards) {
    const by = new Map(); const suits = [[], [], [], []];
    for (const c of cards) { by.set(c.r, (by.get(c.r) || 0) + 1); suits[c.s].push(c.r); }
    const groups = [...by.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    const ranksDesc = [...by.keys()].sort((a, b) => b - a);
    const flushSuit = suits.findIndex(x => x.length >= 5);
    const enc = (cat, ks) => { let n = cat; for (let i = 0; i < 5; i++) n = n * 15 + (ks[i] || 0); return n; };
    let cat, ks;
    const sf = flushSuit >= 0 ? topStraight(suits[flushSuit]) : 0;
    const st = topStraight(ranksDesc);
    if (sf) { cat = 8; ks = [sf]; }
    else if (groups[0][1] === 4) { cat = 7; ks = [groups[0][0], ranksDesc.find(r => r !== groups[0][0])]; }
    else if (groups[0][1] === 3 && groups.length > 1 && groups[1][1] >= 2) { cat = 6; ks = [groups[0][0], groups[1][0]]; }
    else if (flushSuit >= 0) { cat = 5; ks = suits[flushSuit].slice().sort((a, b) => b - a).slice(0, 5); }
    else if (st) { cat = 4; ks = [st]; }
    else if (groups[0][1] === 3) { cat = 3; ks = [groups[0][0], ...ranksDesc.filter(r => r !== groups[0][0]).slice(0, 2)]; }
    else if (groups[0][1] === 2 && groups.length > 1 && groups[1][1] === 2) { const hi = groups[0][0], lo = groups[1][0]; cat = 2; ks = [hi, lo, ranksDesc.find(r => r !== hi && r !== lo)]; }
    else if (groups[0][1] === 2) { cat = 1; ks = [groups[0][0], ...ranksDesc.filter(r => r !== groups[0][0]).slice(0, 3)]; }
    else { cat = 0; ks = ranksDesc.slice(0, 5); }
    const word = r => ['twos', 'threes', 'fours', 'fives', 'sixes', 'sevens', 'eights', 'nines', 'tens', 'jacks', 'queens', 'kings', 'aces'][r - 2];
    const name = cat === 8 ? (ks[0] === 14 ? 'Royal flush' : `Straight flush, ${RANK_NAME(ks[0]).toLowerCase()} high`)
      : cat === 7 ? `Four ${word(ks[0])}` : cat === 6 ? `Full house, ${word(ks[0])} over ${word(ks[1])}`
      : cat === 5 ? `Flush, ${RANK_NAME(ks[0]).toLowerCase()} high` : cat === 4 ? `Straight, ${RANK_NAME(ks[0]).toLowerCase()} high`
      : cat === 3 ? `Three ${word(ks[0])}` : cat === 2 ? `Two pair, ${word(ks[0])} and ${word(ks[1])}`
      : cat === 1 ? `A pair of ${word(ks[0])}` : `${RANK_NAME(ks[0])} high`;
    return { score: enc(cat, ks), cat, name };
  }
  // the chance this hand wins against n others, by dealing out the rest many times
  function equity(hole, board, n, sims = 160, rnd = Math.random) {
    if (n <= 0) return 1;
    const used = new Set([...hole, ...board].map(c => c.r * 4 + c.s));
    const rest = makeDeck(1).filter(c => !used.has(c.r * 4 + c.s));
    let won = 0;
    for (let k = 0; k < sims; k++) {
      // a partial shuffle: just the cards we need
      const need = 5 - board.length + 2 * n;
      for (let i = 0; i < need; i++) { const j = i + Math.floor(rnd() * (rest.length - i)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
      const b = board.concat(rest.slice(0, 5 - board.length));
      const mine = evalHand(hole.concat(b)).score;
      let best = 0, ties = 0, beat = false;
      for (let o = 0; o < n; o++) {
        const at = 5 - board.length + 2 * o;
        const sc = evalHand([rest[at], rest[at + 1]].concat(b)).score;
        if (sc > mine) { beat = true; break; }
        if (sc === mine) ties++;
        best = Math.max(best, sc);
      }
      if (!beat) won += 1 / (ties + 1);
    }
    return won / sims;
  }

  // amounts are in half-stakes ("chips"): the small blind 1, the big blind and a small bet 2, a big bet 4
  const CAP = 3;   // bets a round
  function pkNew(seats) {
    return { game: 'poker', seats: seats.map(s => Object.assign({ net: 0, hole: [], folded: false, put: 0, bet: 0, acted: false }, s)),
      button: -1, board: [], deck: [], street: 0, turn: 0, cur: 0, bets: 0, pot: 0, phase: 'idle', round: 0, log: [], played: 0,
      cheatUsed: false, cheat: null, caught: false, shown: -1, peekAt: -1, done: null };
  }
  const pkLive = T => T.seats.filter(s => !s.folded);
  const pkNext = (T, i) => (i + 1) % T.seats.length;
  const pkSize = T => (T.street >= 2 ? 4 : 2);
  function pkPay(T, s, n) { s.put += n; s.bet += n; T.pot += n; }
  function pkDeal(T) {
    T.round += 1; T.phase = 'play'; T.board = []; T.deck = shuffle(makeDeck(1)); T.street = 0; T.pot = 0; T.done = null; T.cheat = null; T.peekAt = -1; T.shown = -1;
    for (const s of T.seats) Object.assign(s, { hole: [], folded: false, put: 0, bet: 0, acted: false, last: 0 });
    T.button = pkNext(T, T.button);
    const n = T.seats.length;
    const sbI = n === 2 ? T.button : pkNext(T, T.button), bbI = pkNext(T, sbI);
    pkPay(T, T.seats[sbI], 1); pkPay(T, T.seats[bbI], 2);
    for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) T.seats[(T.button + 1 + i) % n].hole.push(T.deck.pop());
    T.cur = 2; T.bets = 1; T.turn = pkNext(T, bbI);
    T.log.unshift(`Hand ${T.round}: ${T.seats[T.button].name} deals. ${T.seats[sbI].name} and ${T.seats[bbI].name} put in the blinds.`);
  }
  function pkCan(T) {
    const s = T.seats[T.turn], call = T.cur - s.bet;
    return { call, check: call === 0, raise: T.bets < CAP, raiseTo: T.cur + pkSize(T), word: T.cur === 0 ? 'Bet' : 'Raise' };
  }
  function pkAct(T, what) {
    const s = T.seats[T.turn], can = pkCan(T);
    if (what === 'fold') { s.folded = true; T.log.unshift(`${s.name} folds.`); }
    else if (what === 'call') { pkPay(T, s, can.call); T.log.unshift(can.call ? `${s.name} calls.` : `${s.name} checks.`); }
    else if (what === 'raise' && can.raise) {
      pkPay(T, s, can.raiseTo - s.bet); T.cur = can.raiseTo; T.bets += 1;
      for (const x of T.seats) if (x !== s) x.acted = false;
      T.log.unshift(`${s.name} ${can.word === 'Bet' ? 'bets' : 'raises'}.`);
    } else { pkPay(T, s, can.call); T.log.unshift(can.call ? `${s.name} calls.` : `${s.name} checks.`); }
    s.acted = true;
    pkAdvance(T);
  }
  function pkAdvance(T) {
    const live = pkLive(T);
    if (live.length === 1) { pkEnd(T, [live[0]]); return; }
    const open = live.some(x => !x.acted || x.bet !== T.cur);
    if (open) { do T.turn = pkNext(T, T.turn); while (T.seats[T.turn].folded); return; }
    // the betting round is over
    for (const x of T.seats) { x.bet = 0; x.acted = false; }
    T.cur = 0; T.bets = 0;
    if (T.street === 3) { pkShowdown(T); return; }
    T.street += 1;
    const add = T.street === 1 ? 3 : 1;
    for (let k = 0; k < add; k++) T.board.push(T.deck.pop());
    T.log.unshift(`${['', 'The flop', 'The turn', 'The river'][T.street]}: ${T.board.slice(-add).map(cardLong).join(', ')}.`);
    T.turn = T.button; do T.turn = pkNext(T, T.turn); while (T.seats[T.turn].folded);
  }
  function pkShowdown(T) {
    const live = pkLive(T);
    for (const s of live) s.made = evalHand(s.hole.concat(T.board));
    const hi = Math.max(...live.map(s => s.made.score));
    const win = live.filter(s => s.made.score === hi);
    for (const s of live) T.log.unshift(`${s.name} shows ${s.hole.map(cardText).join(' ')}: ${s.made.name.toLowerCase()}.`);
    pkEnd(T, win, true);
  }
  function pkEnd(T, winners, shown) {
    const share = T.pot / winners.length;
    for (const s of T.seats) { s.last = (winners.includes(s) ? share : 0) - s.put; s.net += s.last; }
    T.done = { winners, shown: !!shown, name: shown ? winners[0].made.name : '' };
    T.phase = 'over'; T.played += 1;
    T.log.unshift(winners.length > 1 ? `${winners.map(s => s.name).join(' and ')} split the pot.` : `${winners[0].name} wins the pot${shown ? ` with ${winners[0].made.name.toLowerCase()}` : ''}.`);
  }
  // a house player's choice: 'fold', 'call' or 'raise'. skill 0 Novice … 3 Card shark.
  function pkAi(T, skill, rnd = Math.random) {
    const s = T.seats[T.turn], can = pkCan(T);
    const others = pkLive(T).length - 1;
    const eq = equity(s.hole, T.board, others, skill >= 2 ? 200 : 120, rnd);
    const fair = 1 / (others + 1);
    const odds = can.call / (T.pot + can.call || 1);
    const noise = skill === 0 ? (rnd() - 0.5) * 0.3 : skill === 1 ? (rnd() - 0.5) * 0.1 : 0;
    const e = eq + noise;
    const bluff = [0.03, 0.04, 0.08, 0.12][skill] || 0.05;
    if (can.raise && (e > fair + [0.3, 0.25, 0.2, 0.17][skill] || rnd() < bluff)) return 'raise';
    if (can.check) return 'call';
    if (e >= odds * [0.75, 1, 1, 0.95][skill] || (skill === 0 && rnd() < 0.25)) return 'call';
    return 'fold';
  }

  /* ---------- the campaign's people (as Fates) ---------- */
  const C = {};
  const sel = { ch: '', view: { blackjack: 'play', poker: 'play' } };
  try { const j = JSON.parse(localStorage.getItem('hb-classic') || '{}'); if (j.ch) sel.ch = j.ch; } catch (e) { /* defaults */ }
  const keep = () => { try { localStorage.setItem('hb-classic', JSON.stringify({ ch: sel.ch })); } catch (e) { /* this visit only */ } };
  let G = null;   // the table: bjNew/pkNew plus camp, mode ('house' | 'dm'), stake (cp), npcs (house player ids for settling)
  if (Notes && Notes.onAuth) Notes.onAuth(() => { for (const k in C) delete C[k]; G = null; });
  async function load(id, force) {
    if (!id || !sb() || !user()) return;
    const c = C[id] || (C[id] = {});
    if (c.busy || (c.at && !force && Date.now() - c.at < 20000)) return;
    c.busy = true;
    try {
      const all = await sb().rpc('campaign_characters', { c: id });
      c.all = all.error ? [] : (all.data || []).map(x => ({ id: x.id, name: x.name || 'Unnamed', owner: x.owner_id }));
      c.chars = admin() ? c.all : c.all.filter(x => x.owner === user().id);
      const [npcs, log] = await Promise.all([
        sb().from('ember_npcs').select('*').eq('campaign_id', id).order('created_at'),
        sb().from('ember_log').select('*').eq('campaign_id', id).order('id', { ascending: false }).limit(80),
      ]);
      const err = [npcs, log].find(r => r.error);
      c.missing = !!(err && missing(err.error));
      c.err = err && !c.missing ? friendly(err.error) : '';
      c.npcs = npcs.data || [];
      c.log = log.data || [];
      if (!c.chars.some(x => x.id === sel.ch)) sel.ch = c.chars[0] ? c.chars[0].id : '';
    } catch (e) { c.err = friendly(e); c.chars = c.chars || []; c.npcs = c.npcs || []; c.log = c.log || []; c.all = c.all || []; }
    c.at = Date.now(); c.busy = false;
    render();
  }

  let msg = '', ok = false, busy = false;
  const say = (t, good) => { msg = t; ok = !!good; };
  async function call(fn, okText, id) {
    if (busy) return null;
    busy = true; render();
    let r;
    try { r = await fn(); } catch (e) { r = { error: e }; }
    busy = false;
    if (r && r.error) { say(missing(r.error) ? SETUP : friendly(r.error)); render(); return null; }
    if (okText) say(okText, true);
    if (id) await load(id, true); else render();
    return r || {};
  }

  /* ---------- settling: each staked hand as it ends; a game for fun when the table is left ---------- */
  const cp = (T, units) => Math.round(units * T.stake);   // units: blackjack in stakes, poker in chips (half-stakes)
  async function settleHand() {
    const T = G;
    if (!T || !T.stake) return;
    const per = T.game === 'poker' ? 0.5 : 1;
    const people = T.seats.filter(s => !s.npc);
    const text = s => `${s.last > 0 ? 'won' : s.last < 0 ? 'lost' : 'broke even'}${s.last ? ' ' + gpText(Math.abs(cp(T, s.last * per))) : ''}`;
    if (T.mode === 'house') {
      const me = people[0];
      await call(() => sb().rpc('classic_end', { g: T.game, npcs: T.npcs.length ? T.npcs : null, ch: me.id, net: cp(T, me.last * per), stake: T.stake, caught: !!T.caught, summary: handSummary(T) }),
        `This hand: you ${text(me)}.`, T.camp);
    } else {
      await call(() => sb().rpc('classic_table_end', { camp: T.camp, g: T.game, chars: people.map(s => s.id), nets: people.map(s => cp(T, s.last * per)), stake: T.stake, summary: handSummary(T) }),
        'The hand is settled and logged.', T.camp);
    }
    T.caught = false;
  }
  function handSummary(T) {
    if (T.game === 'blackjack') return `Hand ${T.round}: dealer ${handValue(T.dealer.cards).total}`;
    return T.done ? (T.done.shown ? `Hand ${T.round}: ${T.done.name}` : `Hand ${T.round}: the others folded`) : '';
  }
  async function leave() {
    const T = G;
    if (timer) { clearTimeout(timer); timer = null; }
    G = null; say('');
    // a game for fun is logged once, when the table is left
    if (T && !T.stake && T.played) {
      const people = T.seats.filter(s => !s.npc);
      const per = T.game === 'poker' ? 0.5 : 1;
      const sum = `${T.played} hand${T.played === 1 ? '' : 's'} for fun: ` + people.map(s => `${s.name} ${s.net >= 0 ? '+' : '−'}${Math.abs(s.net * per)}`).join(', ');
      if (T.mode === 'house') await call(() => sb().rpc('classic_end', { g: T.game, npcs: T.npcs.length ? T.npcs : null, ch: people[0].id, net: 0, stake: 0, caught: false, summary: sum }), '', T.camp);
      else await call(() => sb().rpc('classic_table_end', { camp: T.camp, g: T.game, chars: people.map(s => s.id), nets: people.map(() => 0), stake: 0, summary: sum }), '', T.camp);
    }
    render();
  }

  /* ---------- the house players' turns ---------- */
  let timer = null;
  const slow = () => !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function step() {
    timer = null;
    const T = G;
    if (!T || T.phase !== 'play') return;
    if (T.game === 'blackjack') { const s = T.seats[T.turn]; if (!s || !s.npc) return; bjAct(T, bjAi(T, s.skill)); }
    else { const s = T.seats[T.turn]; if (!s.npc) return; pkAct(T, pkAi(T, s.skill)); }
    after();
  }
  function after() {
    const T = G;
    if (!T) return;
    if (T.phase === 'over' && !T.settled) { T.settled = true; settleHand(); }
    else if (T.phase === 'play' && T.seats[T.turn] && T.seats[T.turn].npc && !timer) timer = setTimeout(step, slow() ? 700 : 60);
    render();
  }
  function deal() {
    const T = G; if (!T) return;
    T.settled = false; say('');
    if (T.game === 'blackjack') bjDeal(T); else pkDeal(T);
    after();
  }

  /* ---------- the page ---------- */
  function page(box, meta, ctx, game) {
    meta.textContent = '';
    if (!ctx.gate(box, NAME[game], `${NAME[game]} at the tavern. Sign in to play.`)) return;
    const id = ctx.campId();
    if (!C[id] || !C[id].at) { load(id); box.replaceChildren(el('div', { class: 'empty' }, `Opening ${NAME[game]}…`)); return; }
    load(id);
    const c = C[id], dm = admin();
    if (c.missing) { box.replaceChildren(el('div', { class: 'empty' }, SETUP)); return; }
    if (Games && !Games.ready()) { box.replaceChildren(el('div', { class: 'empty' }, 'Opening…')); return; }
    if (Games && !Games.open(id, game)) { box.replaceChildren(el('div', { class: 'em' }, ctx.campSel ? ctx.campSel() : null, Games.closed(game))); return; }
    const views = [['play', 'Play'], ['rules', 'How to play']].concat(dm ? [['log', 'Games played']] : []);
    if (!views.some(v => v[0] === sel.view[game])) sel.view[game] = 'play';
    const playing = G && G.camp === id && G.game === game;
    box.replaceChildren(el('div', { class: 'em cl' },
      ctx.campSel ? ctx.campSel() : null,
      Games ? Games.switchEl(id, game) : null,
      el('p', { class: 'd-note' }, game === 'blackjack'
        ? 'Blackjack: get closer to 21 than the dealer without going over. Picture cards count 10, an ace 1 or 11. Blackjack pays 3 to 2.'
        : 'Poker, Texas hold ’em: two cards of your own and five shared on the table. Make the best five-card hand, or make everyone else fold.'),
      c.err ? el('p', { class: 'en-msg bad' }, c.err) : null,
      msg ? el('p', { class: 'en-msg ' + (ok ? 'ok' : 'bad'), role: 'status' }, msg) : null,
      playing ? (game === 'blackjack' ? bjBoard() : pkBoard()) : el('div', {},
        el('div', { class: 'em-tabs', role: 'tablist', 'aria-label': NAME[game] }, ...views.map(([k, t]) => el('button', { type: 'button', role: 'tab', class: 'chip' + (sel.view[game] === k ? ' on' : ''), 'aria-selected': String(sel.view[game] === k), onclick: () => { sel.view[game] = k; say(''); render(); } }, t))),
        sel.view[game] === 'rules' ? rulesView(game) : sel.view[game] === 'log' ? logView(id, game) : playView(id, game))));
  }

  /* ----- Play: choose the table ----- */
  const opts = { blackjack: { npcs: [], dealer: '', strangers: 2, stake: 0, dmChars: [], dmStake: 0, dmNpcs: [] }, poker: { npcs: [], strangers: 3, stake: 0, dmChars: [], dmNpcs: [], dmStake: 0 } };
  function playView(id, game) {
    const c = C[id], dm = admin(), O = opts[game], bj = game === 'blackjack';
    const npcs = c.npcs.filter(n => !n.hidden || dm);
    O.npcs = O.npcs.filter(x => npcs.some(n => n.id === x) && x !== O.dealer);
    if (O.dealer && !npcs.some(n => n.id === O.dealer)) O.dealer = '';
    const dealer = bj ? npcs.find(n => n.id === O.dealer) : null;
    const chosen = npcs.filter(n => O.npcs.includes(n.id));
    // who covers the stake: the dealer at blackjack, every house player at poker
    const payers = bj ? (dealer ? [dealer] : []) : chosen;
    const top = payers.length ? Math.min(...payers.map(n => Number(n.max_cp) || 0)) : 0;
    const ch = c.chars.find(x => x.id === sel.ch);
    const max = 6;
    const tick = (list, key, on) => { const i = list.indexOf(key); if (on && i < 0) list.push(key); if (!on && i >= 0) list.splice(i, 1); };
    const npcLabel = n => ` ${n.name} (${SKILLS[n.skill] || 'Regular'}${Number(n.max_cp) > 0 ? `, up to ${gpText(n.max_cp)}` : ', for fun'})${n.hidden ? ' (hidden)' : ''}`;
    const seatsOf = list => list.map(n => ({ id: n.id, name: n.name, npc: true, skill: n.skill }));
    const strangers = k => Array.from({ length: k }, (x, i) => ({ id: 's' + i, name: `Stranger ${i + 1}`, npc: true, skill: 1 }));
    const house = el('section', { class: 'em-box' }, el('h2', { class: 'section-head' }, 'Sit down at a table'),
      !ch ? el('p', { class: 'pl-none' }, dm ? 'No characters in this campaign yet.' : 'Put a character in this campaign to play.') : el('div', { class: 'fa-pick' },
        c.chars.length > 1 ? el('label', { class: 'tb-f em-ch' }, el('span', { class: 'k' }, dm ? 'Character' : 'Playing as'),
          el('select', { class: 'select', onchange: x => { sel.ch = x.target.value; keep(); render(); } }, ...c.chars.map(x => el('option', { value: x.id, selected: x.id === sel.ch }, x.name)))) : el('p', {}, `Playing as ${ch.name}.`),
        bj ? el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Dealer'),
          el('select', { class: 'select', onchange: x => { O.dealer = x.target.value; O.stake = 0; render(); } },
            el('option', { value: '', selected: !O.dealer }, 'The tavern’s dealer (for fun)'),
            ...npcs.map(n => el('option', { value: n.id, selected: n.id === O.dealer }, npcLabel(n).trim())))) : null,
        npcs.filter(n => n.id !== O.dealer).length ? el('fieldset', { class: 'em-abil' }, el('legend', {}, bj ? 'House players beside you (up to 4)' : `House players (up to ${max - 1})`),
          ...npcs.filter(n => n.id !== O.dealer).map(n => el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: O.npcs.includes(n.id), disabled: !O.npcs.includes(n.id) && O.npcs.length >= (bj ? 4 : max - 1) || null,
            onchange: x => { tick(O.npcs, n.id, x.target.checked); O.stake = 0; render(); } }), npcLabel(n)))) : null,
        !bj && !chosen.length ? el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Strangers at the table'), el('select', { class: 'select', onchange: x => { O.strangers = Number(x.target.value); } },
          ...[1, 2, 3, 4, 5].map(k => el('option', { value: String(k), selected: k === O.strangers }, String(k))))) : null,
        !bj && !chosen.length ? el('p', { class: 'bs-fine' }, 'Strangers play a fair, ordinary game, for nothing but the fun of it.') : null,
        top > 0 ? el('label', { class: 'tb-f' }, el('span', { class: 'k' }, bj ? 'Stake a hand in gp (0 for fun)' : 'Stake in gp: the small bet (0 for fun)'), el('input', { type: 'number', class: 'input num', min: '0', max: String(top / GP), value: String(O.stake),
          onchange: x => { O.stake = Math.max(0, Math.min(top / GP, Number(x.target.value) || 0)); render(); } })) : null,
        top > 0 ? el('p', { class: 'bs-fine' }, bj ? `Each hand is settled as it ends: a win pays the stake (twice if you doubled), blackjack pays one and a half. The most ${dealer.name} will cover is ${gpText(top)} a hand.`
          : `Blinds are half the stake and the stake; the turn and river bet twice the stake. Each hand is settled as it ends. The most they’ll all play for is ${gpText(top)}.`)
          : (bj ? dealer : chosen.length) ? el('p', { class: 'bs-fine' }, 'They play just for fun.') : null,
        el('button', { class: 'btn primary', disabled: busy, onclick: () => {
          const me = [{ id: ch.id, name: ch.name }];
          const stake = payers.length ? Math.round(O.stake * GP) : 0;
          if (bj) G = Object.assign(bjNew(me.concat(seatsOf(chosen)), dealer ? { id: dealer.id, name: dealer.name, skill: dealer.skill } : { id: null, name: 'The dealer', skill: 1 }), { camp: id, mode: 'house', stake, npcs: dealer ? [dealer.id] : [] });
          else G = Object.assign(pkNew(me.concat(chosen.length ? seatsOf(chosen) : strangers(O.strangers))), { camp: id, mode: 'house', stake, npcs: chosen.map(n => n.id) });
          say(''); deal();
        } }, 'Deal me in')));
    if (!dm) return el('div', { class: 'em-play' }, house);
    // the DM's table: several characters on one screen
    O.dmChars = O.dmChars.filter(x => c.all.some(m => m.id === x));
    O.dmNpcs = O.dmNpcs.filter(x => npcs.some(n => n.id === x));
    const seated = O.dmChars.length + O.dmNpcs.length;
    const dmBox = el('section', { class: 'em-box' }, el('h2', { class: 'section-head' }, 'Run a table'),
      el('p', { class: 'bs-fine' }, bj ? 'Seat several characters (and house players) against the dealer chosen above, and pass the screen round. Each character’s stake goes to or from the house.'
        : 'Seat several characters (and house players) and pass the screen round. Each player’s cards stay hidden until they tap to see them. Each character’s winnings and losses are settled as each hand ends.'),
      c.all.length ? el('fieldset', { class: 'em-abil' }, el('legend', {}, 'Characters'),
        ...c.all.map(x => el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: O.dmChars.includes(x.id), disabled: !O.dmChars.includes(x.id) && seated >= max || null, onchange: e => { tick(O.dmChars, x.id, e.target.checked); render(); } }), ' ' + x.name))) : null,
      npcs.filter(n => n.id !== O.dealer).length ? el('fieldset', { class: 'em-abil' }, el('legend', {}, 'House players'),
        ...npcs.filter(n => n.id !== O.dealer).map(n => el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: O.dmNpcs.includes(n.id), disabled: !O.dmNpcs.includes(n.id) && seated >= max || null, onchange: e => { tick(O.dmNpcs, n.id, e.target.checked); render(); } }), ' ' + n.name))) : null,
      el('label', { class: 'tb-f' }, el('span', { class: 'k' }, bj ? 'Stake a hand in gp, for each character (0 for fun)' : 'Stake in gp: the small bet (0 for fun)'), el('input', { type: 'number', class: 'input num', min: '0', value: String(O.dmStake), onchange: x => { O.dmStake = Math.max(0, Number(x.target.value) || 0); } })),
      el('button', { class: 'btn', disabled: busy || !O.dmChars.length || (!bj && seated < 2) || null, onclick: () => {
        const seats = O.dmChars.map(k => ({ id: k, name: (c.all.find(x => x.id === k) || {}).name || 'Someone' }))
          .concat(seatsOf(O.dmNpcs.map(k => npcs.find(n => n.id === k)).filter(Boolean)));
        if (bj) G = Object.assign(bjNew(seats, dealer ? { id: dealer.id, name: dealer.name, skill: dealer.skill } : { id: null, name: 'The dealer', skill: 1 }), { camp: id, mode: 'dm', stake: Math.round(O.dmStake * GP), npcs: [] });
        else G = Object.assign(pkNew(shuffle(seats)), { camp: id, mode: 'dm', stake: Math.round(O.dmStake * GP), npcs: [] });
        say(''); deal();
      } }, !bj && seated < 2 ? 'Seat at least two' : `Start the table (${seated})`));
    return el('div', { class: 'em-play' }, house, dmBox);
  }

  // the cheat box, shared: what it does, and the DM's ruling at the table
  function cheatBox(T, text, worked, caught) {
    return el('div', { class: 'em-cheat' },
      el('p', {}, `Roll Sleight of Hand at the table ${text}. Your DM says whether it worked.`),
      el('div', { class: 'hd-row' },
        el('button', { class: 'btn', onclick: () => { T.cheatUsed = true; T.cheat = null; worked(); after(); } }, 'It worked'),
        el('button', { class: 'btn', onclick: () => { T.cheatUsed = true; T.caught = true; T.cheat = null; caught(); after(); } }, 'I was caught'),
        el('button', { class: 'mini', onclick: () => { T.cheat = null; render(); } }, 'Don’t')));
  }
  const logBox = T => el('div', { class: 'fa-log' }, el('h3', { class: 'em-lh' }, 'What happened'), el('ol', { class: 'em-log', reversed: true }, ...T.log.slice(0, 14).map(t => el('li', {}, t))));
  const unitText = (T, n) => (T.stake ? gpText(Math.abs(n) * T.stake) : `${Math.abs(n)} stake${Math.abs(n) === 1 ? '' : 's'}`);
  const netText = (T, n) => (n > 0 ? `up ${unitText(T, n)}` : n < 0 ? `down ${unitText(T, n)}` : 'even');

  /* ----- the blackjack table ----- */
  function bjBoard() {
    const T = G;
    const s = T.phase === 'play' ? T.seats[T.turn] : null, h = bjCur(T);
    const mine = s && !s.npc;
    const can = mine ? bjCan(T) : {};
    const hideHole = T.phase === 'play' && !T.peek;
    const canCheat = T.mode === 'house' && T.phase === 'play' && mine && !T.cheatUsed;
    const dv = handValue(T.dealer.cards).total;
    return el('div', { class: 'em-table cl-table' },
      el('div', { class: 'cl-dealer' }, el('h3', { class: 'em-lh' }, `${T.dealer.name}${T.phase === 'play' ? (T.peek ? `: ${dv} (you peeked)` : `: shows ${bjVal(T.dealer.cards[0])}`) : T.dealer.cards.length ? `: ${dv}${dv > 21 ? ', bust' : ''}` : ''}`),
        el('div', { class: 'fa-row' }, ...T.dealer.cards.map((c, i) => cardEl(c, { back: i === 1 && hideHole })))),
      el('ol', { class: 'cl-seats' }, ...T.seats.map((x, i) => el('li', { class: 'cl-seat' + (T.phase === 'play' && i === T.turn ? ' now' : '') },
        el('div', { class: 'cl-sh' }, el('span', { class: 'fa-nm' }, x.name), x.npc ? null : el('span', { class: 'fa-sc' }, netText(T, x.net))),
        ...x.hands.map((hh, k) => el('div', { class: 'cl-hand' + (T.phase === 'play' && i === T.turn && k === T.hand ? ' now' : '') },
          el('div', { class: 'fa-row' }, ...hh.cards.map(c => cardEl(c, { small: true }))),
          el('span', { class: 'cl-val' }, `${handValue(hh.cards).total}${hh.bet > 1 ? ', doubled' : ''}${hh.result ? ` · ${{ blackjack: 'Blackjack!', win: 'Wins', loss: 'Loses', push: 'Push' }[hh.result]}` : ''}`)))))),
      el('p', { class: 'em-score', 'aria-live': 'polite' }, T.phase === 'over' ? `Hand ${T.round} is over.${T.stake ? '' : ' Playing for fun.'}` : mine ? `${T.mode === 'dm' ? s.name + ', your' : 'Your'} hand: ${handValue(h.cards).total}${handValue(h.cards).soft ? ' (soft)' : ''}.` : `${s ? s.name : T.dealer.name} is playing…`),
      mine ? el('div', { class: 'hd-row' },
        el('button', { class: 'btn primary', onclick: () => { bjAct(T, 'hit'); after(); } }, 'Hit'),
        el('button', { class: 'btn', onclick: () => { bjAct(T, 'stand'); after(); } }, 'Stand'),
        can.double ? el('button', { class: 'btn', onclick: () => { bjAct(T, 'double'); after(); } }, 'Double') : null,
        can.split ? el('button', { class: 'btn', onclick: () => { bjAct(T, 'split'); after(); } }, 'Split') : null) : null,
      canCheat && !T.cheat ? el('div', { class: 'hd-row' }, el('button', { class: 'mini', onclick: () => { T.cheat = 'peek'; render(); } }, 'Cheat: peek at the dealer’s hidden card')) : null,
      canCheat && T.cheat ? cheatBox(T, 'to peek at the dealer’s hidden card',
        () => { T.peek = true; T.log.unshift('You sneak a look under the dealer’s card.'); },
        () => { for (const x of s.hands) { x.done = true; x.cards.push(bjCard(T), bjCard(T)); } T.log.unshift('Caught cheating: your hand is thrown in and lost.'); bjSkipDone(T); }) : null,
      logBox(T),
      T.phase === 'over' ? el('div', { class: 'hd-row' },
        el('button', { class: 'btn primary', disabled: busy || null, onclick: deal }, 'Deal again'),
        el('button', { class: 'btn', disabled: busy || null, onclick: leave }, 'Leave the table')) : null);
  }

  /* ----- the poker table ----- */
  function pkBoard() {
    const T = G;
    const s = T.phase === 'play' ? T.seats[T.turn] : null;
    const mine = s && !s.npc;
    const can = mine ? pkCan(T) : {};
    const showMine = mine && (T.mode === 'house' || T.shown === T.turn);
    const me = T.mode === 'house' ? T.seats.find(x => !x.npc) : null;
    const canCheat = T.mode === 'house' && T.phase === 'play' && mine && !T.cheatUsed;
    const faceUp = (x, i) => (T.phase === 'over' && T.done && T.done.shown && !x.folded) || (T.mode === 'house' && x === me) || (T.mode === 'dm' && T.phase === 'play' && i === T.shown && i === T.turn) || i === T.peekAt;
    return el('div', { class: 'em-table cl-table' },
      el('div', { class: 'cl-board' }, el('h3', { class: 'em-lh' }, `The table${T.phase === 'play' ? ` · pot ${unitText(T, T.pot / 2)}` : ''}`),
        el('div', { class: 'fa-row' }, ...[0, 1, 2, 3, 4].map(i => T.board[i] ? cardEl(T.board[i]) : el('div', { class: 'pc empty', 'aria-hidden': 'true' })))),
      el('ol', { class: 'cl-seats' }, ...T.seats.map((x, i) => el('li', { class: 'cl-seat' + (T.phase === 'play' && i === T.turn ? ' now' : '') + (x.folded ? ' out' : '') + (T.done && T.done.winners.includes(x) ? ' won' : '') },
        el('div', { class: 'cl-sh' }, el('span', { class: 'fa-nm' }, x.name + (i === T.button ? ' (deals)' : '')), x.npc ? null : el('span', { class: 'fa-sc' }, netText(T, x.net / 2))),
        el('div', { class: 'fa-row' }, ...x.hole.map(c => cardEl(c, { small: true, back: !faceUp(x, i) }))),
        el('span', { class: 'cl-val' }, x.folded ? 'Folded' : T.phase === 'over' && x.made && T.done.shown ? x.made.name : x.bet ? `In: ${unitText(T, x.bet / 2)}` : '')))),
      el('p', { class: 'em-score', 'aria-live': 'polite' }, T.phase === 'over' ? `Hand ${T.round} is over.${T.stake ? '' : ' Playing for fun.'}`
        : mine ? `${T.mode === 'dm' ? s.name + ', your' : 'Your'} turn. ${can.call ? `To call: ${unitText(T, can.call / 2)}.` : 'Nothing to call.'}${showMine ? ` You have ${evalHand(s.hole.concat(T.board)).name.toLowerCase()}.` : ''}` : `${s.name} is thinking…`),
      mine && T.mode === 'dm' && T.shown !== T.turn ? el('div', { class: 'hd-row' }, el('button', { class: 'btn primary', onclick: () => { T.shown = T.turn; render(); } }, `I’m ${s.name}: show my cards`)) : null,
      mine && showMine ? el('div', { class: 'hd-row' },
        el('button', { class: 'btn primary', onclick: () => { pkAct(T, 'call'); T.shown = -1; after(); } }, can.call ? 'Call' : 'Check'),
        can.raise ? el('button', { class: 'btn', onclick: () => { pkAct(T, 'raise'); T.shown = -1; after(); } }, `${can.word} (${unitText(T, (can.raiseTo - s.bet) / 2)})`) : null,
        can.call ? el('button', { class: 'btn', onclick: () => { pkAct(T, 'fold'); T.shown = -1; after(); } }, 'Fold') : null) : null,
      canCheat && !T.cheat ? el('div', { class: 'hd-row' },
        el('button', { class: 'mini', onclick: () => { T.cheat = 'peek'; render(); } }, 'Cheat: peek at a player’s cards'),
        el('button', { class: 'mini', onclick: () => { T.cheat = 'swap'; render(); } }, 'Cheat: swap a card from your sleeve')) : null,
      canCheat && T.cheat === 'peek' ? cheatBox(T, 'to peek at the next player’s cards',
        () => { let i = T.turn; do i = pkNext(T, i); while (T.seats[i].folded && i !== T.turn); T.peekAt = i; T.log.unshift(`You catch a glimpse of ${T.seats[i].name}’s cards.`); },
        () => { s.folded = true; T.log.unshift('Caught cheating: your hand is thrown in, and what you put in the pot is lost.'); s.acted = true; pkAdvance(T); }) : null,
      canCheat && T.cheat === 'swap' ? swapPicker(T, s) : null,
      logBox(T),
      T.phase === 'over' ? el('div', { class: 'hd-row' },
        el('button', { class: 'btn primary', disabled: busy || null, onclick: deal }, 'Deal the next hand'),
        el('button', { class: 'btn', disabled: busy || null, onclick: leave }, 'Leave the table')) : null);
  }
  // the sleeve card: pick a rank and suit to swap for your lower hole card (only when the DM says it worked)
  const swap = { r: 14, s: 3 };
  function swapPicker(T, s) {
    return el('div', { class: 'hd-row cl-swap' },
      el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'The card up your sleeve'),
        el('select', { class: 'select', onchange: x => { swap.r = Number(x.target.value); } }, ...[14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map(r => el('option', { value: String(r), selected: r === swap.r }, RANK_NAME(r))))),
      el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Suit'),
        el('select', { class: 'select', onchange: x => { swap.s = Number(x.target.value); } }, ...[0, 1, 2, 3].map(k => el('option', { value: String(k), selected: k === swap.s }, SUIT_NAME[k])))),
      el('button', { class: 'btn', onclick: () => {
        // a card already out (on the table or in someone's hand) can't be up a sleeve as well
        const out = T.board.concat(...T.seats.map(x => x.hole)).some(c => c.r === swap.r && c.s === swap.s);
        if (out) { say('That card is already out. Pick another.'); render(); return; }
        T.cheatUsed = true; T.cheat = null;
        const lo = s.hole[0].r <= s.hole[1].r ? 0 : 1;
        const was = s.hole[lo];
        T.deck = T.deck.filter(c => !(c.r === swap.r && c.s === swap.s)); T.deck.unshift(was);
        s.hole[lo] = { r: swap.r, s: swap.s };
        T.log.unshift('You slip a card from your sleeve.'); say(''); render();
      } }, 'It worked: swap it'),
      el('button', { class: 'btn', onclick: () => { T.cheatUsed = true; T.caught = true; T.cheat = null; s.folded = true; s.acted = true; T.log.unshift('Caught cheating: your hand is thrown in, and what you put in the pot is lost.'); pkAdvance(T); after(); } }, 'I was caught'),
      el('button', { class: 'mini', onclick: () => { T.cheat = null; render(); } }, 'Don’t'));
  }

  /* ----- How to play ----- */
  function rulesView(game) {
    if (game === 'blackjack') return el('div', { class: 'em-rules' },
      el('h2', { class: 'section-head' }, 'How to play'),
      el('ol', {},
        el('li', {}, 'Everyone plays against the dealer, not each other. You and the dealer each get two cards; one of the dealer’s is face down.'),
        el('li', {}, 'Number cards count their number, picture cards 10, and an ace 1 or 11, whichever helps. A hand with an ace counted as 11 is “soft”.'),
        el('li', {}, 'On your turn, Hit for another card or Stand. Over 21 is bust, and you lose at once.'),
        el('li', {}, 'On your first two cards you may Double: the stake doubles and you get exactly one more card. With a pair you may Split once into two hands, each with its own stake; split aces get one card each.'),
        el('li', {}, 'Then the dealer turns over the hidden card and draws until 17 or more. Closer to 21 than the dealer wins; the same total is a push (nobody pays).'),
        el('li', {}, 'An ace and a ten-card as your first two is Blackjack and pays 3 to 2. If the dealer shows an ace or a ten-card they check for Blackjack first.'),
        el('li', {}, 'At a house table you may cheat once a game: peek at the dealer’s hidden card. Roll Sleight of Hand at the table. Caught, your hand is thrown in and lost.')),
      el('p', { class: 'bs-fine' }, 'Four decks in the shoe. House players are set up by the DM on the Embers game (House players and cards). A novice plays on a hunch; a card shark plays the book.'));
    return el('div', { class: 'em-rules' },
      el('h2', { class: 'section-head' }, 'How to play'),
      el('ol', {},
        el('li', {}, 'Everyone gets two cards of their own. Five shared cards come onto the table: three (the flop), then one (the turn), then one (the river).'),
        el('li', {}, 'Your hand is the best five of your two cards and the five on the table.'),
        el('li', {}, 'The two players after the dealer put in blinds (half the stake and the stake) before the cards. There’s a round of betting before the flop, after it, after the turn and after the river.'),
        el('li', {}, 'On your turn, Check (if nothing’s owed), Call (match the bet), Bet or Raise by a fixed amount (the stake before the turn, twice the stake after), or Fold and give up the hand. Three bets a round at most.'),
        el('li', {}, 'If everyone else folds you win the pot. Otherwise the best hand at the end takes it; equal hands share it.'),
        el('li', {}, 'At a house table you may cheat once a game: peek at a player’s cards, or swap your lower card for one up your sleeve. Roll Sleight of Hand at the table. Caught, your hand is thrown in.')),
      el('h3', {}, 'Hands, best first'),
      el('ol', { class: 'cl-ranks' }, ...CATS.slice().reverse().map(n => el('li', {}, n))),
      el('p', { class: 'bs-fine' }, 'House players are set up by the DM on the Embers game. A novice calls too often; a card shark bluffs.'));
  }

  /* ----- the DM's log ----- */
  function logView(id, game) {
    const c = C[id];
    const rows = c.log.filter(r => new RegExp(NAME[game]).test(r.text || '')).slice(0, 25);
    return el('section', { class: 'em-box' }, el('h2', { class: 'section-head' }, 'Games played'),
      rows.length ? el('ol', { class: 'em-log' }, ...rows.map(r => el('li', {}, `${new Date(r.created_at).toLocaleDateString('en-GB')}: ${r.text}`))) : el('p', { class: 'bs-fine' }, `No games of ${NAME[game]} yet.`),
      el('p', { class: 'bs-fine' }, 'House players are set up on the Embers game (House players and cards).'));
  }

  return { page, load, cardEl, makeDeck, shuffle, SUIT, SUIT_NAME, RANK, RANK_NAME, cardLong, cardText,
    _engine: { bjNew, bjDeal, bjAct, bjAi, bjCan, bjCur, handValue, pkNew, pkDeal, pkAct, pkAi, pkCan, evalHand, equity, makeDeck, get G() { return G; } } };
};
