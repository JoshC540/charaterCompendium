/* Masks, the bluffing card game (Party → Card games → Masks). Everyone holds a hidden hand of court cards (Thief, Priest, Knight,
   Queen, King, and wild Fools). In turn, each player bids that there are at least so many of one mask among all the
   hands, raising the last bid, or calls the last bidder a liar. Then every hand is shown: if the bid holds, the caller
   loses a card; if not, the bidder does. Hands get smaller; with no cards you're out; the last one holding cards wins.
   The deck and numbers are in content/masks.json (Draft); the house players are the Embers ones. Played against house
   players (or strangers) in this browser; masks_end settles any stake. Once a game a player may cheat (peek at one
   hand) on a Sleight of Hand roll at the table; caught, they lose a card and the DM hears of it.
   The engine (deal, bids, a call, the house players' choices) is plain functions, exported as _engine for tests. */
window.HandbookMasks = function (H) {
  'use strict';
  const { el, Notes, Games } = H;
  const render = () => H.render && H.render();
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e || 'Something went wrong'));
  const missing = e => /does not exist|schema cache|could not find the function/i.test(String((e && e.message) || e));
  const SETUP = 'Run the latest supabase/setup.sql to switch on Masks.';
  const GP = 10000;
  const gpText = cp => { const g = Number(cp) / GP; return `${Number.isInteger(g) ? g.toLocaleString('en-GB') : g.toFixed(2)} gp`; };

  /* ---------- the deck ---------- */
  let CAT = null, catLoading = false, catErr = '';
  function loadCat() {
    if (CAT || catLoading) return;
    catLoading = true;
    fetch('content/masks.json').then(r => r.json()).then(j => { CAT = j; catLoading = false; render(); })
      .catch(() => { catLoading = false; catErr = 'The masks didn’t load. Check your connection and reload.'; render(); });
  }
  const RULES = () => Object.assign({ hand: 5, maxSeats: 5, eachMask: 6, fools: 6 }, (CAT && CAT.rules) || {});
  const MASKS = () => (CAT && CAT.masks) || [];
  const FOOL = () => (CAT && CAT.fool) || { key: 'fool', name: 'Fool', plural: 'Fools' };
  const rank = m => MASKS().findIndex(x => x.key === m);
  const mName = (m, n) => { const x = m === 'fool' ? FOOL() : MASKS().find(y => y.key === m) || { name: m, plural: m }; return n === 1 ? x.name : x.plural; };
  const SKILLS = () => (CAT && CAT.skills) || ['Novice', 'Regular', 'Sharp', 'Card shark'];
  const bidText = b => `at least ${b.n} ${mName(b.m, b.n)}`;

  function makeDeck() {
    const R = RULES(), d = [];
    for (const m of MASKS()) for (let i = 0; i < R.eachMask; i++) d.push(m.key);
    for (let i = 0; i < R.fools; i++) d.push('fool');
    return d;
  }
  const shuffle = arr => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const alive = T => T.seats.filter(s => s.cards > 0);
  const total = T => alive(T).reduce((a, s) => a + s.cards, 0);
  const holds = (hand, m) => hand.filter(c => c === m || c === 'fool').length;
  const legal = (bid, b) => b.n >= 1 && rank(b.m) >= 0 && (!bid || b.n > bid.n || (b.n === bid.n && rank(b.m) > rank(bid.m)));

  function deal(T) {
    const d = shuffle(makeDeck());
    for (const s of T.seats) s.hand = s.cards > 0 ? d.splice(0, s.cards) : [];
    T.bid = null; T.shown = null; T.peek = null;
  }
  function newTable(seats) {
    const R = RULES();
    const T = { seats: seats.map(s => Object.assign({ cards: R.hand, hand: [] }, s)), turn: 0, round: 1, bid: null, shown: null, log: [], done: null, caught: false, told: {} };
    deal(T);
    T.log.unshift(`${T.seats[0].name} bids first.`);
    return T;
  }
  const nextAlive = (T, i) => { for (let k = 1; k <= T.seats.length; k++) { const j = (i + k) % T.seats.length; if (T.seats[j].cards > 0) return j; } return i; };

  function bid(T, b) {
    const s = T.seats[T.turn];
    if (!legal(T.bid, b)) return false;
    T.bid = { n: b.n, m: b.m, by: T.turn };
    if (!s.npc) T.told[b.m] = (T.told[b.m] || 0) + 1;
    T.log.unshift(`${s.name} bids ${bidText(b)}.`);
    T.turn = nextAlive(T, T.turn);
    return true;
  }
  // the current player calls the last bid a lie: every hand is shown and someone loses a card
  function call(T) {
    if (!T.bid) return false;
    const caller = T.turn, bidder = T.bid.by;
    const count = alive(T).reduce((a, s) => a + holds(s.hand, T.bid.m), 0);
    const holdsUp = count >= T.bid.n;
    const loser = holdsUp ? caller : bidder;
    T.shown = { hands: T.seats.map(s => s.hand.slice()), count, bid: T.bid, caller, loser, holdsUp };
    T.seats[loser].cards -= 1;
    T.log.unshift(`${T.seats[caller].name} calls ${T.seats[bidder].name} a liar. There ${count === 1 ? 'is' : 'are'} ${count} ${mName(T.bid.m, count)} (Fools included): ${holdsUp ? 'the bid holds' : 'the bid was a lie'}. ${T.seats[loser].name} loses a card${T.seats[loser].cards ? '' : ' and is out'}.`);
    T.next = T.seats[loser].cards > 0 ? loser : nextAlive(T, loser);
    checkEnd(T);
    return true;
  }
  function checkEnd(T) {
    const left = alive(T), me = T.seats.find(s => !s.npc);
    if (me && me.cards <= 0) T.done = { win: false, winner: null };
    else if (left.length <= 1) T.done = { win: left[0] === me, winner: left[0] || null };
    if (T.done) {
      T.summary = T.seats.map(s => `${s.name} ${s.cards}`).join(', ');
      T.log.unshift(T.done.win ? 'You are the last one holding cards. You win.' : me && me.cards <= 0 ? 'You are out of cards.' : `${T.done.winner.name} wins.`);
    }
  }
  function nextRound(T) {
    T.round += 1; T.turn = T.next; deal(T);
    T.log.unshift(`Round ${T.round}: new hands. ${T.seats[T.turn].name} bids first.`);
  }

  /* ----- the house players' choices ----- */
  function tail(k, p, need) {   // P(at least `need` successes in k tries)
    if (need <= 0) return 1;
    if (need > k) return 0;
    let c = 1, s = 0;
    for (let i = 0; i <= k; i++) { if (i >= need) s += c * Math.pow(p, i) * Math.pow(1 - p, k - i); c = c * (k - i) / (i + 1); }
    return s;
  }
  // how likely is the bid `b`, from seat s's view (its own hand known, the rest unknown)
  function chance(T, s, b, shark) {
    const R = RULES(), own = holds(s.hand, b.m);
    const deckN = MASKS().length * R.eachMask + R.fools;
    const left = R.eachMask + R.fools - own;
    const p = Math.max(0, left / (deckN - s.hand.length));
    const unknown = total(T) - s.hand.length;
    // a card shark reads the player: a mask they bid is probably in their hand
    const read = shark && T.told[b.m] ? 1 : 0;
    return tail(unknown - read, p, b.n - own - read);
  }
  function aiMove(T, skill, rnd = Math.random) {
    const s = T.seats[T.turn], shark = skill === 3;
    const masks = MASKS().map(m => m.key);
    const tot = total(T);
    if (T.bid) {
      const pt = chance(T, s, T.bid, shark);
      const line = skill === 0 ? 0.25 + rnd() * 0.4 : [0.25, 0.4, 0.35, 0.3][skill];
      if (pt < line) return { call: true };
    }
    const options = masks.map(m => {
      let n = T.bid ? (rank(m) > rank(T.bid.m) ? T.bid.n : T.bid.n + 1) : 1;
      if (!T.bid && skill >= 1) n = Math.max(1, Math.floor(holds(s.hand, m) + (tot - s.hand.length) / 3 * (skill >= 2 ? 0.6 : 0.5)));
      return { n, m, p: chance(T, s, { n, m }, shark), own: holds(s.hand, m) };
    }).filter(o => o.n <= tot);
    if (!options.length) return { call: true };
    if (skill === 0) {
      const mine = options.filter(o => o.own > 0);
      const pick = (mine.length ? mine : options)[Math.floor(rnd() * (mine.length ? mine : options).length)];
      return { bid: { n: pick.n, m: pick.m } };
    }
    options.sort((a, b) => b.p - a.p || b.own - a.own);
    let pick = options[0];
    if (skill >= 2 && rnd() < 0.1) { const bluff = options.find(o => o.own === 0 && o.p >= 0.3); if (bluff) pick = bluff; }
    if (T.bid && pick.p < 0.35 && chance(T, s, T.bid, shark) < 0.6) return { call: true };
    return { bid: { n: pick.n, m: pick.m } };
  }

  /* ---------- the campaign's people ---------- */
  const C = {};
  const sel = { ch: '', view: 'play' };
  try { Object.assign(sel, JSON.parse(localStorage.getItem('hb-masks') || '{}')); } catch (e) { /* defaults */ }
  const keep = () => { try { localStorage.setItem('hb-masks', JSON.stringify({ ch: sel.ch, view: sel.view })); } catch (e) { /* this visit only */ } };
  let G = null;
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
        sb().from('ember_log').select('*').eq('campaign_id', id).order('id', { ascending: false }).limit(60),
      ]);
      const err = [npcs, log].find(r => r.error);
      c.missing = !!(err && missing(err.error));
      c.err = err && !c.missing ? friendly(err.error) : '';
      c.npcs = npcs.data || [];
      c.log = (log.data || []).filter(r => /Masks/.test(r.text || '')).slice(0, 20);
      if (!c.chars.some(x => x.id === sel.ch)) sel.ch = c.chars[0] ? c.chars[0].id : '';
    } catch (e) { c.err = friendly(e); c.chars = c.chars || []; c.npcs = c.npcs || []; c.log = c.log || []; }
    c.at = Date.now(); c.busy = false;
    render();
  }

  let msg = '', ok = false, busy = false;
  const say = (t, good) => { msg = t; ok = !!good; };
  async function callRpc(fn, okText, id) {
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

  /* ---------- the house players' turns ---------- */
  let timer = null;
  const slow = () => !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function stepHouse() {
    timer = null;
    if (!G || G.done || G.shown) return;
    const s = G.seats[G.turn];
    if (!s.npc) return;
    const mv = aiMove(G, s.skill);
    if (mv.call || !mv.bid || !bid(G, mv.bid)) call(G);
    after();
  }
  function after() {
    if (G && G.done) settle();
    else if (G && !G.shown && G.seats[G.turn].npc && !timer) timer = setTimeout(stepHouse, slow() ? 900 : 60);
    render();
  }
  async function settle() {
    if (!G || G.settled) return;
    G.settled = true;
    const T = G, me = T.seats.find(s => !s.npc), result = T.done.win ? 'win' : 'loss';
    await callRpc(() => sb().rpc('masks_end', { npcs: T.npcs.length ? T.npcs : null, ch: me.id, result, stake: T.stake || 0, caught: !!T.caught, summary: T.summary || '' }),
      result === 'win' ? (T.stake ? `You won ${gpText(T.stake * T.npcs.length)}.` : 'You won.') : (T.stake ? `You lost ${gpText(T.stake)}.` : 'You lost.'), T.camp);
  }

  /* ---------- a card ---------- */
  function cardEl(m, opts = {}) {
    const wild = m === 'fool';
    return el('div', { class: `mk-card m-${m}${opts.small ? ' small' : ''}${opts.hit ? ' hit' : ''}`, role: 'img', 'aria-label': `${mName(m, 1)}${wild ? ', wild' : ''}${opts.hit ? ', counts' : ''}` },
      el('span', { class: 'mk-n', 'aria-hidden': 'true' }, mName(m, 1)), wild ? el('span', { class: 'mk-w', 'aria-hidden': 'true' }, 'wild') : null);
  }

  /* ---------- the page ---------- */
  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Masks · Player’s Handbook';
    if (!ctx.gate(box, 'Masks', 'Masks, the bluffing card game: bid on the hidden hands, or call a liar. Sign in to play.')) return;
    if (!CAT) { loadCat(); box.replaceChildren(el('div', { class: 'empty' }, catErr || 'Shuffling the masks…')); return; }
    const id = ctx.campId();
    if (!C[id] || !C[id].at) { load(id); box.replaceChildren(el('div', { class: 'empty' }, 'Opening Masks…')); return; }
    load(id);
    const c = C[id], dm = admin();
    if (c.missing) { box.replaceChildren(el('div', { class: 'empty' }, SETUP)); return; }
    if (Games && !Games.ready()) { box.replaceChildren(el('div', { class: 'empty' }, 'Opening…')); return; }
    if (Games && !Games.open(id, 'masks')) { box.replaceChildren(el('div', { class: 'em mk' }, ctx.campSel ? ctx.campSel() : null, Games.closed('masks'))); return; }
    const views = [['play', 'Play'], ['rules', 'How to play']].concat(dm ? [['log', 'Games played']] : []);
    if (!views.some(v => v[0] === sel.view)) sel.view = 'play';
    const playing = G && G.camp === id;
    box.replaceChildren(el('div', { class: 'em mk' },
      ctx.campSel ? ctx.campSel() : null,
      Games ? Games.switchEl(id, 'masks') : null,
      CAT.draft && dm ? el('p', { class: 'notice' }, el('strong', {}, 'Draft: '), 'the masks and numbers are waiting for your sign-off (content/masks.json). Players don’t see this note.') : null,
      el('p', { class: 'd-note' }, 'Masks is a bluffing card game. Bid how many of a mask are hidden across every hand, Fools counting as any, or call the last bid a lie. Whoever is wrong loses a card; the last one holding cards wins.'),
      c.err ? el('p', { class: 'en-msg bad' }, c.err) : null,
      msg ? el('p', { class: 'en-msg ' + (ok ? 'ok' : 'bad'), role: 'status' }, msg) : null,
      playing ? board(id) : el('div', {},
        el('div', { class: 'em-tabs', role: 'tablist', 'aria-label': 'Masks' }, ...views.map(([k, t]) => el('button', { type: 'button', role: 'tab', class: 'chip' + (sel.view === k ? ' on' : ''), 'aria-selected': String(sel.view === k), onclick: () => { sel.view = k; keep(); say(''); render(); } }, t))),
        sel.view === 'rules' ? rulesView() : sel.view === 'log' ? logView(id) : playView(id))));
  }

  /* ----- Play: choose the table ----- */
  const opts = { npcs: [], strangers: 2, stake: 0 };
  function playView(id) {
    const c = C[id], dm = admin();
    const npcs = c.npcs.filter(n => !n.hidden || dm);
    opts.npcs = opts.npcs.filter(x => npcs.some(n => n.id === x));
    const chosen = npcs.filter(n => opts.npcs.includes(n.id));
    const top = chosen.length ? Math.min(...chosen.map(n => Number(n.max_cp) || 0)) : 0;
    const ch = c.chars.find(x => x.id === sel.ch);
    const max = RULES().maxSeats;
    const tick = (key, on) => { const i = opts.npcs.indexOf(key); if (on && i < 0) opts.npcs.push(key); if (!on && i >= 0) opts.npcs.splice(i, 1); };
    return el('div', { class: 'em-play' }, el('section', { class: 'em-box' }, el('h2', { class: 'section-head' }, 'Sit down at a table'),
      !ch ? el('p', { class: 'pl-none' }, dm ? 'No characters in this campaign yet.' : 'Put a character in this campaign to play.') : el('div', { class: 'fa-pick' },
        c.chars.length > 1 ? el('label', { class: 'tb-f em-ch' }, el('span', { class: 'k' }, dm ? 'Character' : 'Playing as'),
          el('select', { class: 'select', onchange: x => { sel.ch = x.target.value; keep(); render(); } }, ...c.chars.map(x => el('option', { value: x.id, selected: x.id === sel.ch }, x.name)))) : el('p', {}, `Playing as ${ch.name}.`),
        npcs.length ? el('fieldset', { class: 'em-abil' }, el('legend', {}, `House players (up to ${max - 1})`),
          ...npcs.map(n => el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: opts.npcs.includes(n.id), disabled: !opts.npcs.includes(n.id) && opts.npcs.length >= max - 1 || null,
            onchange: x => { tick(n.id, x.target.checked); opts.stake = 0; render(); } }), ` ${n.name} (${SKILLS()[n.skill] || 'Regular'}${Number(n.max_cp) > 0 ? `, up to ${gpText(n.max_cp)}` : ', for fun'})${n.hidden ? ' (hidden)' : ''}`))) : null,
        !chosen.length ? el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Strangers at the table'), el('select', { class: 'select', onchange: x => { opts.strangers = Number(x.target.value); } },
          ...[1, 2, 3].map(k => el('option', { value: String(k), selected: k === opts.strangers }, String(k))))) : null,
        !chosen.length ? el('p', { class: 'bs-fine' }, 'Strangers play a fair, ordinary game, for nothing but the fun of it.') : null,
        top > 0 ? el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Stake in gp, from each player (0 for fun)'), el('input', { type: 'number', class: 'input num', min: '0', max: String(top / GP), value: String(opts.stake),
          onchange: x => { opts.stake = Math.max(0, Math.min(top / GP, Number(x.target.value) || 0)); render(); } })) : null,
        top > 0 ? el('p', { class: 'bs-fine' }, `Win and you take the stake from each house player; lose and you pay it. The most they’ll all play for is ${gpText(top)}.`) : chosen.length ? el('p', { class: 'bs-fine' }, 'They play just for fun.') : null,
        el('button', { class: 'btn primary', disabled: busy, onclick: () => {
          const seats = [{ id: ch.id, name: ch.name }].concat(chosen.length ? chosen.map(n => ({ id: n.id, name: n.name, npc: true, skill: n.skill }))
            : Array.from({ length: opts.strangers }, (x, i) => ({ id: 's' + i, name: `Stranger ${i + 1}`, npc: true, skill: 1 })));
          G = Object.assign(newTable(seats), { camp: id, stake: chosen.length ? Math.round(opts.stake * GP) : 0, npcs: chosen.map(n => n.id) });
          bidForm.n = 1; bidForm.m = (MASKS()[0] || {}).key; say(''); after();
        } }, 'Deal me in'))));
  }

  /* ----- the table ----- */
  const bidForm = { n: 1, m: '', key: '' };
  function board(id) {
    const T = G, me = T.seats.find(s => !s.npc), s = T.seats[T.turn];
    const mine = !s.npc && !T.done && !T.shown;
    const tot = total(T);
    const bidKey = T.bid ? `${T.round}-${T.bid.n}-${T.bid.m}-${T.bid.by}` : `${T.round}`;
    if (mine && bidForm.key !== bidKey) {   // a new bid to beat: start the form on the lowest legal raise
      bidForm.key = bidKey;
      if (!legal(T.bid, bidForm)) { if (T.bid) { const up = MASKS().find(m => rank(m.key) > rank(T.bid.m)); bidForm.n = up ? T.bid.n : T.bid.n + 1; bidForm.m = up ? up.key : MASKS()[0].key; } }
    }
    const leave = () => { if (timer) { clearTimeout(timer); timer = null; } G = null; say(''); render(); };
    const peekSeat = T.bid ? T.bid.by : nextAlive(T, T.turn);
    const canCheat = mine && !T.cheatUsed && T.seats[peekSeat] && T.seats[peekSeat].npc;
    const sh = T.shown;
    return el('div', { class: 'em-table mk-table' },
      el('ol', { class: 'fa-seats', 'aria-label': 'Players' }, ...T.seats.map((x, i) => el('li', { class: 'fa-seat' + (i === T.turn && !T.done && !sh ? ' now' : '') + (x.cards <= 0 ? ' out' : '') + (T.done && T.done.winner === x ? ' won' : '') },
        el('span', { class: 'fa-nm' }, x.name), el('span', { class: 'fa-sc' }, x.cards > 0 ? `${x.cards} card${x.cards === 1 ? '' : 's'}` : 'out')))),
      el('p', { class: 'em-score' }, T.done ? (T.done.win ? 'You win: the last one holding cards.' : T.done.folded ? 'You folded.' : 'You lost.')
        : sh ? `The hands are shown.` : `Round ${T.round}. ${T.bid ? `${T.seats[T.bid.by].name} bids ${bidText(T.bid)}. ` : 'No bid yet. '}${mine ? 'Your turn.' : `${s.name} is thinking…`} ${tot} cards on the table.`),
      sh ? el('div', { class: 'em-res' },
        el('p', { class: 'em-end ' + (sh.loser === T.seats.indexOf(me) ? 'loss' : 'win') }, `${sh.count} ${mName(sh.bid.m, sh.count)} against a bid of ${sh.bid.n}: ${sh.holdsUp ? 'the bid holds' : 'the bid was a lie'}. ${T.seats[sh.loser].name} loses a card.`),
        el('div', { class: 'mk-hands' }, ...T.seats.map((x, i) => sh.hands[i].length ? el('div', { class: 'mk-hand-row' }, el('span', { class: 'fa-nm' }, x.name),
          el('div', { class: 'fa-row' }, ...sh.hands[i].map(m => cardEl(m, { small: true, hit: m === sh.bid.m || m === 'fool' })))) : null)),
        !T.done ? el('button', { class: 'btn primary', onclick: () => { nextRound(T); after(); } }, 'Next round') : null) : null,
      !sh && !T.done ? el('div', { class: 'fa-pot' },
        el('h3', { class: 'em-lh' }, 'Your hand'),
        el('div', { class: 'fa-row' }, ...me.hand.map(m => cardEl(m))),
        T.peek != null && T.seats[T.peek] ? el('div', { class: 'fa-peek' }, el('p', {}, `${T.seats[T.peek].name}’s hand:`), el('div', { class: 'fa-row' }, ...T.seats[T.peek].hand.map(m => cardEl(m, { small: true })))) : null,
        mine ? el('div', { class: 'hd-row mk-bid' },
          el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'At least'), el('select', { class: 'select', onchange: x => { bidForm.n = Number(x.target.value); render(); } },
            ...Array.from({ length: tot }, (x, i) => i + 1).map(k => el('option', { value: String(k), selected: k === bidForm.n }, String(k))))),
          el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Mask'), el('select', { class: 'select', onchange: x => { bidForm.m = x.target.value; render(); } },
            ...MASKS().map(m => el('option', { value: m.key, selected: m.key === bidForm.m }, m.plural)))),
          el('button', { class: 'btn primary', disabled: !legal(T.bid, bidForm) || null, onclick: () => { bid(T, { n: bidForm.n, m: bidForm.m }); after(); } }, 'Bid'),
          el('button', { class: 'btn', disabled: !T.bid || null, onclick: () => { call(T); after(); } }, T.bid ? `Call ${T.seats[T.bid.by].name} a liar` : 'Call a liar')) : null,
        mine && T.bid && !legal(T.bid, bidForm) ? el('p', { class: 'bs-fine' }, 'Raise the count, or keep it and pick a higher mask (Thief, Priest, Knight, Queen, King).') : null,
        canCheat && !T.cheat ? el('div', { class: 'hd-row' }, el('button', { class: 'mini', onclick: () => { T.cheat = true; render(); } }, `Cheat: peek at ${T.seats[peekSeat].name}’s hand`)) : null,
        canCheat && T.cheat ? el('div', { class: 'em-cheat' },
          el('p', {}, `Roll Sleight of Hand at the table to peek at ${T.seats[peekSeat].name}’s hand. Your DM says whether it worked.`),
          el('div', { class: 'hd-row' },
            el('button', { class: 'btn', onclick: () => { T.cheatUsed = true; T.cheat = false; T.peek = peekSeat; T.log.unshift(`You sneak a look at ${T.seats[peekSeat].name}’s hand.`); render(); } }, 'It worked'),
            el('button', { class: 'btn', onclick: () => {
              T.cheatUsed = true; T.cheat = false; T.caught = true;
              me.cards -= 1; me.hand.pop();
              T.log.unshift('Caught cheating: you lose a card.');
              checkEnd(T); after();
            } }, 'I was caught'),
            el('button', { class: 'mini', onclick: () => { T.cheat = false; render(); } }, 'Don’t'))) : null) : null,
      el('div', { class: 'fa-log' }, el('h3', { class: 'em-lh' }, 'What happened'), el('ol', { class: 'em-log', reversed: true }, ...T.log.slice(0, 14).map(t => el('li', {}, t)))),
      T.done ? el('div', { class: 'hd-row' }, el('button', { class: 'btn primary', disabled: busy || null, onclick: leave }, 'Leave the table'))
        : el('button', { class: 'mini', onclick: () => {
          if (T.stake) { if (timer) { clearTimeout(timer); timer = null; } T.done = { win: false, winner: null, folded: true }; T.summary = 'Folded'; T.log.unshift('You fold.'); after(); return; }
          leave();
        } }, T.stake ? 'Fold (you lose the stake)' : 'Leave the table'));
  }

  /* ----- How to play ----- */
  function rulesView() {
    const R = RULES();
    return el('div', { class: 'em-rules' },
      el('h2', { class: 'section-head' }, 'How to play'),
      el('ol', {},
        el('li', {}, `Everyone is dealt a hidden hand of ${R.hand} cards. Only you see yours.`),
        el('li', {}, 'In turn, bid that there are at least so many of one mask among every hand at the table, for example “at least 4 Knights”. Fools are wild and count as any mask.'),
        el('li', {}, 'Each bid must beat the last: a higher count, or the same count of a higher mask. The masks from low to high: ' + MASKS().map(m => m.name).join(', ') + '.'),
        el('li', {}, 'Instead of bidding, you can call the last bidder a liar. Every hand is shown and the mask is counted. If there are enough, the bid holds and the caller loses a card; if not, the bidder loses one.'),
        el('li', {}, 'Whoever lost a card bids first in the next round, with fresh hands one card smaller for them. With no cards left you are out. The last one holding cards wins.'),
        el('li', {}, 'Once a game you may cheat: peek at the hand of the last bidder (or the next player), on a Sleight of Hand roll at the table. Caught, you lose a card.')),
      el('h3', {}, 'The deck'),
      el('div', { class: 'fa-row' }, ...MASKS().map(m => cardEl(m.key, { small: true })), cardEl('fool', { small: true })),
      el('p', {}, `${R.eachMask} of each mask and ${R.fools} Fools: ${MASKS().length * R.eachMask + R.fools} cards.`),
      el('p', { class: 'bs-fine' }, 'House players are set up by the DM on the Embers page. A novice bids on a whim; a card shark does the sums and reads what you bid.'));
  }
  function logView(id) {
    const c = C[id];
    return el('section', { class: 'em-box' }, el('h2', { class: 'section-head' }, 'Games played'),
      c.log.length ? el('ol', { class: 'em-log' }, ...c.log.map(r => el('li', {}, `${new Date(r.created_at).toLocaleDateString('en-GB')}: ${r.text}`))) : el('p', { class: 'bs-fine' }, 'No games of Masks yet.'),
      el('p', { class: 'bs-fine' }, 'House players are set up on the Embers page (House players and cards).'));
  }

  return { page, load, _engine: { newTable, deal, bid, call, nextRound, aiMove, chance, legal, setCat: j => { CAT = j; } } };
};
