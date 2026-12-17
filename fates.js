/* Fates, the push-your-luck card game (Party → Card games → Fates). One shared fate deck: on your turn you draw cards into your pot,
   one at a time, and after each you may bank the pot into your score or draw again. Draw a card whose omen is already
   in your pot and the pot is lost. First to the target ends the game at the end of that round; the highest score wins.
   The deck and the numbers are in content/fates.json (Draft); the house players are the Embers ones.
   - A player sits one of their characters with house players (or strangers, just for fun). The game runs in this
     browser and fates_end settles any stake. Once a game they can cheat (peek at the top card, or slip it to the
     bottom) on a Sleight of Hand roll at the table; caught, they lose their pot and some score, and the DM hears of it.
   - The DM can run a table of several characters (and house players) on one screen; fates_table_end settles it.
   The engine (the deck, a draw, the house players' choices) is plain functions, exported as _engine for tests. */
window.HandbookFates = function (H) {
  'use strict';
  const { el, Notes, Games } = H;
  const render = () => H.render && H.render();
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e || 'Something went wrong'));
  const missing = e => /does not exist|schema cache|could not find the function/i.test(String((e && e.message) || e));
  const SETUP = 'Run the latest supabase/setup.sql to switch on Fates.';
  const GP = 10000;
  const gpText = cp => { const g = Number(cp) / GP; return `${Number.isInteger(g) ? g.toLocaleString('en-GB') : g.toFixed(2)} gp`; };

  /* ---------- the deck ---------- */
  let CAT = null, catLoading = false, catErr = '';
  function loadCat() {
    if (CAT || catLoading) return;
    catLoading = true;
    fetch('content/fates.json').then(r => r.json()).then(j => { CAT = j; catLoading = false; render(); })
      .catch(() => { catLoading = false; catErr = 'The fate deck didn’t load. Check your connection and reload.'; render(); });
  }
  const RULES = () => Object.assign({ target: 40, maxSeats: 6, caughtPenalty: 5 }, (CAT && CAT.rules) || {});
  const OMEN = o => (((CAT && CAT.omens) || []).find(x => x.key === o) || { name: o }).name;
  const SPEC = k => ((CAT && CAT.specials) || []).find(x => x.key === k) || { key: k, name: k, value: 0, text: '' };
  const SKILLS = () => (CAT && CAT.skills) || ['Novice', 'Regular', 'Sharp', 'Card shark'];

  function makeDeck(cat = CAT) {
    const d = [];
    let n = 0;
    for (const o of cat.omens) for (const v of cat.values) d.push({ id: n++, o: o.key, v });
    for (const s of cat.specials) for (let i = 0; i < (s.count || 0); i++) d.push({ id: n++, sp: s.key, v: Number(s.value) || 0 });
    return d;
  }
  const shuffle = arr => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const cardName = c => (c.sp ? SPEC(c.sp).name : `${OMEN(c.o)} ${c.v}`);
  const potSum = (pot, fortune) => pot.reduce((s, c) => s + c.v, 0) * (fortune ? 2 : 1);
  const hasWard = pot => pot.some(c => c.sp === 'ward');
  // would this card cost the pot? (a clash or Doom, with no Ward to spend)
  const breaks = (pot, c) => !!c && (c.sp === 'doom' || (!!c.o && pot.some(x => x.o === c.o)));

  // the top of the deck is its end; an empty deck is made again from the thrown-away cards
  function refill(T) { if (!T.deck.length && T.disc.length) { T.deck = shuffle(T.disc); T.disc = []; T.log.unshift('The thrown-away cards are shuffled into a new deck.'); } }
  function top(T) { refill(T); return T.deck[T.deck.length - 1] || null; }

  // one draw into the current pot. Returns 'bust', 'ok' or 'empty'.
  function drawOne(T) {
    refill(T);
    const c = T.deck.pop();
    if (!c) return 'empty';
    const who = T.seats[T.turn].name, pot = T.pot;
    T.peek = null;
    const broke = breaks(pot, c);
    pot.push(c);
    let line = `${who} draws ${cardName(c)}.`;
    if (c.sp === 'fortune') { T.fortune = true; line += ' Fortune: the pot counts double if banked.'; }
    if (c.sp === 'wind') {
      const rest = pot.filter(x => x !== c && x.v > 0);
      if (rest.length) { const hi = rest.reduce((m, x) => (x.v > m.v ? x : m)); pot.splice(pot.indexOf(hi), 1); T.disc.push(hi); line += ` Ill Wind blows away ${cardName(hi)}.`; }
    }
    if (c.sp === 'lantern') { T.peek = top(T); line += ' The Lantern shows the next card.'; }
    if (broke) {
      if (hasWard(pot)) {
        const w = pot.find(x => x.sp === 'ward');
        pot.splice(pot.indexOf(w), 1); pot.splice(pot.indexOf(c), 1); T.disc.push(w, c);
        line += ' The Ward breaks instead of the pot.';
      } else {
        T.disc.push(...pot); T.pot = []; T.fortune = false; T.peek = null;
        T.log.unshift(line + (c.sp === 'doom' ? ' Doom: the pot is lost.' : ` A second ${OMEN(c.o)}: the pot is lost.`));
        return 'bust';
      }
    }
    T.log.unshift(line);
    return 'ok';
  }

  function newTable(seats) {
    const T = { seats: seats.map(s => Object.assign({ score: 0 }, s)), turn: 0, round: 1, deck: shuffle(makeDeck()), disc: [], pot: [], fortune: false, peek: null,
      drew: false, final: false, done: null, log: [], cheat: null, caught: false, summary: '' };
    T.log.unshift(`${T.seats[0].name} goes first.`);
    return T;
  }

  // the turn ends: bank (true) or not; then the next seat, or the end of the game
  function endTurn(T, banked) {
    const s = T.seats[T.turn], R = RULES();
    if (banked) {
      const got = potSum(T.pot, T.fortune);
      s.score += got;
      T.log.unshift(`${s.name} banks ${got}${T.fortune ? ' (doubled by Fortune)' : ''}, for ${s.score}.`);
      T.disc.push(...T.pot);
      if (s.score >= R.target && !T.final) { T.final = true; T.log.unshift(`${s.name} reaches ${R.target}. This is the last round.`); }
    }
    T.pot = []; T.fortune = false; T.peek = null; T.drew = false; T.cheat = null; T.shown = null;
    if (T.turn === T.seats.length - 1) {
      if (T.final) { finish(T); return; }
      T.turn = 0; T.round += 1;
    } else T.turn += 1;
  }
  function finish(T) {
    const hi = Math.max(...T.seats.map(s => s.score));
    const tops = T.seats.filter(s => s.score === hi);
    T.done = { hi, winners: tops, draw: tops.length > 1 };
    T.summary = T.seats.map(s => `${s.name} ${s.score}`).join(', ');
    T.log.unshift(tops.length > 1 ? `A draw between ${tops.map(s => s.name).join(' and ')} on ${hi}.` : `${tops[0].name} wins with ${hi}.`);
  }

  // a house player's choice after a draw: true = draw again. skill 0 Novice … 3 Card shark.
  function aiDraws(T, skill, rnd = Math.random) {
    const s = T.seats[T.turn], R = RULES();
    if (!T.drew) return true;
    const sum = potSum(T.pot, T.fortune);
    const lead = Math.max(...T.seats.filter(x => x !== s).map(x => x.score), 0);
    // the last round: bank only once ahead of everyone
    if (T.final && skill >= 1) return s.score + sum <= lead;
    if (skill >= 1 && T.peek) return !breaks(T.pot, T.peek) || hasWard(T.pot);
    if (skill >= 1 && s.score + sum >= R.target) return false;
    if (skill === 0) { if (T.wish == null) T.wish = 5 + Math.floor(rnd() * 8); return sum < T.wish; }
    const omens = new Set(T.pot.filter(c => c.o).map(c => c.o));
    if (skill === 1) return sum < 9 && omens.size < 3;
    // Sharp and Card shark count the cards: what's left is the deck (and the thrown-away cards, once it runs out)
    const left = T.deck.length ? T.deck : T.disc;
    if (!left.length) return false;
    const bad = left.filter(c => breaks(T.pot, c)).length;
    let p = bad / left.length;
    if (hasWard(T.pot)) p *= 0.25;
    const good = left.filter(c => !breaks(T.pot, c));
    const avg = good.length ? good.reduce((a, c) => a + c.v, 0) / good.length : 0;
    let want = (1 - p) * (sum + avg) - sum;
    if (skill === 3 && lead - s.score > 12) want += 1.5;   // a card shark behind takes chances
    return want > 0.4;
  }

  /* ---------- the campaign's people ---------- */
  const C = {};
  const sel = { ch: '', view: 'play' };
  try { Object.assign(sel, JSON.parse(localStorage.getItem('hb-fates') || '{}')); } catch (e) { /* defaults */ }
  const keep = () => { try { localStorage.setItem('hb-fates', JSON.stringify({ ch: sel.ch, view: sel.view })); } catch (e) { /* this visit only */ } };
  let G = null;   // the table: newTable(…) plus camp, mode ('house' | 'dm'), stake, npcs (ids), settled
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
      c.log = (log.data || []).filter(r => /Fates/.test(r.text || '')).slice(0, 20);
      if (!c.chars.some(x => x.id === sel.ch)) sel.ch = c.chars[0] ? c.chars[0].id : '';
    } catch (e) { c.err = friendly(e); c.chars = c.chars || []; c.npcs = c.npcs || []; c.log = c.log || []; }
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

  /* ---------- the house players' turns, a card at a time ---------- */
  let timer = null;
  const slow = () => !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function stepHouse() {
    timer = null;
    if (!G || G.done) return;
    const s = G.seats[G.turn];
    if (!s.npc) return;
    if (aiDraws(G, s.skill)) {
      const r = drawOne(G);
      G.drew = true;
      if (r === 'bust' || r === 'empty') { G.wish = null; endTurn(G, false); }
    } else { G.wish = null; endTurn(G, true); }
    after();
  }
  function after() {
    if (G && G.done) settle();
    else if (G && G.seats[G.turn].npc && !timer) timer = setTimeout(stepHouse, slow() ? 650 : 60);
    render();
  }

  async function settle() {
    if (!G || G.settled) return;
    G.settled = true;
    const T = G, d = T.done;
    if (T.mode === 'house') {
      const me = T.seats.find(s => !s.npc);
      const result = d.winners.includes(me) ? (d.draw ? 'draw' : 'win') : 'loss';
      T.result = result;
      await call(() => sb().rpc('fates_end', { npcs: T.npcs.length ? T.npcs : null, ch: me.id, result, stake: T.stake || 0, caught: !!T.caught, summary: T.summary }),
        result === 'win' ? (T.stake ? `You won ${gpText(T.stake * T.npcs.length)}.` : 'You won.') : result === 'draw' ? 'A draw: nobody pays.' : (T.stake ? `You lost ${gpText(T.stake)}.` : 'You lost.'), T.camp);
    } else {
      const chars = T.seats.filter(s => !s.npc);
      const w = d.draw ? null : d.winners[0];
      const result = d.draw ? 'draw' : w.npc ? 'house' : 'char';
      await call(() => sb().rpc('fates_table_end', { camp: T.camp, chars: chars.map(s => s.id), result, winner: result === 'char' ? w.id : null, stake: T.stake || 0, summary: T.summary }),
        'The table is settled and logged.', T.camp);
    }
  }

  /* ---------- a card ---------- */
  function cardEl(c, opts = {}) {
    const sp = c.sp ? SPEC(c.sp) : null;
    const label = sp ? `${sp.name}${sp.value ? `, worth ${sp.value}` : ''}. ${sp.text}` : `${OMEN(c.o)}, worth ${c.v}`;
    return el('div', { class: `fa-card ${sp ? 'sp sp-' + c.sp : 'o-' + c.o}${opts.small ? ' small' : ''}`, role: 'img', 'aria-label': label, title: sp ? sp.text : null },
      el('span', { class: 'fa-v', 'aria-hidden': 'true' }, sp && !sp.value ? '' : String(c.v)),
      el('span', { class: 'fa-o', 'aria-hidden': 'true' }, sp ? sp.name : OMEN(c.o)));
  }

  /* ---------- the page ---------- */
  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Fates · Player’s Handbook';
    if (!ctx.gate(box, 'Fates', 'Fates, the push-your-luck card game: draw from the fate deck, bank before the omens clash. Sign in to play.')) return;
    if (!CAT) { loadCat(); box.replaceChildren(el('div', { class: 'empty' }, catErr || 'Shuffling the fate deck…')); return; }
    const id = ctx.campId();
    if (!C[id] || !C[id].at) { load(id); box.replaceChildren(el('div', { class: 'empty' }, 'Opening Fates…')); return; }
    load(id);
    const c = C[id], dm = admin();
    if (c.missing) { box.replaceChildren(el('div', { class: 'empty' }, SETUP)); return; }
    if (Games && !Games.ready()) { box.replaceChildren(el('div', { class: 'empty' }, 'Opening…')); return; }
    if (Games && !Games.open(id, 'fates')) { box.replaceChildren(el('div', { class: 'em fa' }, ctx.campSel ? ctx.campSel() : null, Games.closed('fates'))); return; }
    const views = [['play', 'Play'], ['rules', 'How to play']].concat(dm ? [['log', 'Games played']] : []);
    if (!views.some(v => v[0] === sel.view)) sel.view = 'play';
    const playing = G && G.camp === id;
    box.replaceChildren(el('div', { class: 'em fa' },
      ctx.campSel ? ctx.campSel() : null,
      Games ? Games.switchEl(id, 'fates') : null,
      CAT.draft && dm ? el('p', { class: 'notice' }, el('strong', {}, 'Draft: '), 'the fate deck and numbers are waiting for your sign-off (content/fates.json). Players don’t see this note.') : null,
      el('p', { class: 'd-note' }, `Fates is a push-your-luck card game. Draw from the fate deck into your pot, then bank it or draw again. A second card of the same omen loses the pot. First to ${RULES().target} ends the game.`),
      c.err ? el('p', { class: 'en-msg bad' }, c.err) : null,
      msg ? el('p', { class: 'en-msg ' + (ok ? 'ok' : 'bad'), role: 'status' }, msg) : null,
      playing ? board(id) : el('div', {},
        el('div', { class: 'em-tabs', role: 'tablist', 'aria-label': 'Fates' }, ...views.map(([k, t]) => el('button', { type: 'button', role: 'tab', class: 'chip' + (sel.view === k ? ' on' : ''), 'aria-selected': String(sel.view === k), onclick: () => { sel.view = k; keep(); say(''); render(); } }, t))),
        sel.view === 'rules' ? rulesView() : sel.view === 'log' ? logView(id) : playView(id))));
  }

  /* ----- Play: choose the table ----- */
  const opts = { npcs: [], strangers: 2, stake: 0, dmChars: [], dmNpcs: [], dmStake: 0 };
  function playView(id) {
    const c = C[id], dm = admin();
    const npcs = c.npcs.filter(n => !n.hidden || dm);
    opts.npcs = opts.npcs.filter(x => npcs.some(n => n.id === x));
    const chosen = npcs.filter(n => opts.npcs.includes(n.id));
    const top = chosen.length ? Math.min(...chosen.map(n => Number(n.max_cp) || 0)) : 0;
    const ch = c.chars.find(x => x.id === sel.ch);
    const max = RULES().maxSeats;
    const tick = (list, key, on) => { const i = list.indexOf(key); if (on && i < 0) list.push(key); if (!on && i >= 0) list.splice(i, 1); };
    const house = el('section', { class: 'em-box' }, el('h2', { class: 'section-head' }, 'Sit down at a table'),
      !ch ? el('p', { class: 'pl-none' }, dm ? 'No characters in this campaign yet.' : 'Put a character in this campaign to play.') : el('div', { class: 'fa-pick' },
        c.chars.length > 1 ? el('label', { class: 'tb-f em-ch' }, el('span', { class: 'k' }, dm ? 'Character' : 'Playing as'),
          el('select', { class: 'select', onchange: x => { sel.ch = x.target.value; keep(); render(); } }, ...c.chars.map(x => el('option', { value: x.id, selected: x.id === sel.ch }, x.name)))) : el('p', {}, `Playing as ${ch.name}.`),
        npcs.length ? el('fieldset', { class: 'em-abil' }, el('legend', {}, `House players (up to ${max - 1})`),
          ...npcs.map(n => el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: opts.npcs.includes(n.id), disabled: !opts.npcs.includes(n.id) && opts.npcs.length >= max - 1 || null,
            onchange: x => { tick(opts.npcs, n.id, x.target.checked); opts.stake = 0; render(); } }), ` ${n.name} (${SKILLS()[n.skill] || 'Regular'}${Number(n.max_cp) > 0 ? `, up to ${gpText(n.max_cp)}` : ', for fun'})${n.hidden ? ' (hidden)' : ''}`))) : null,
        !chosen.length ? el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Strangers at the table'), el('select', { class: 'select', onchange: x => { opts.strangers = Number(x.target.value); } },
          ...[1, 2, 3].map(k => el('option', { value: String(k), selected: k === opts.strangers }, String(k))))) : null,
        !chosen.length ? el('p', { class: 'bs-fine' }, 'Strangers play a fair, ordinary game, for nothing but the fun of it.') : null,
        top > 0 ? el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Stake in gp, from each player (0 for fun)'), el('input', { type: 'number', class: 'input num', min: '0', max: String(top / GP), value: String(opts.stake),
          onchange: x => { opts.stake = Math.max(0, Math.min(top / GP, Number(x.target.value) || 0)); render(); } })) : null,
        top > 0 ? el('p', { class: 'bs-fine' }, `Win and you take the stake from each house player; lose and you pay it. The most they’ll all play for is ${gpText(top)}.`) : chosen.length ? el('p', { class: 'bs-fine' }, 'They play just for fun.') : null,
        el('button', { class: 'btn primary', disabled: busy, onclick: () => {
          const seats = [{ id: ch.id, name: ch.name }].concat(chosen.length ? chosen.map(n => ({ id: n.id, name: n.name, npc: true, skill: n.skill }))
            : Array.from({ length: opts.strangers }, (x, i) => ({ id: 's' + i, name: `Stranger ${i + 1}`, npc: true, skill: 1 })));
          G = Object.assign(newTable(seats), { camp: id, mode: 'house', stake: chosen.length ? Math.round(opts.stake * GP) : 0, npcs: chosen.map(n => n.id) });
          say(''); after();
        } }, 'Deal me in')));
    if (!dm) return el('div', { class: 'em-play' }, house);
    // the DM's table: several characters on one screen
    opts.dmChars = opts.dmChars.filter(x => c.all.some(m => m.id === x));
    const seated = opts.dmChars.length + opts.dmNpcs.length;
    const dmBox = el('section', { class: 'em-box' }, el('h2', { class: 'section-head' }, 'Run a table'),
      el('p', { class: 'bs-fine' }, 'Seat several characters (and house players) and pass the screen round. Stakes go from each loser to the winner; if a house player wins, every character pays.'),
      c.all.length ? el('fieldset', { class: 'em-abil' }, el('legend', {}, 'Characters'),
        ...c.all.map(x => el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: opts.dmChars.includes(x.id), disabled: !opts.dmChars.includes(x.id) && seated >= max || null, onchange: e => { tick(opts.dmChars, x.id, e.target.checked); render(); } }), ' ' + x.name))) : null,
      npcs.length ? el('fieldset', { class: 'em-abil' }, el('legend', {}, 'House players'),
        ...npcs.map(n => el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: opts.dmNpcs.includes(n.id), disabled: !opts.dmNpcs.includes(n.id) && seated >= max || null, onchange: e => { tick(opts.dmNpcs, n.id, e.target.checked); render(); } }), ' ' + n.name))) : null,
      el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Stake in gp, from each character (0 for fun)'), el('input', { type: 'number', class: 'input num', min: '0', value: String(opts.dmStake), onchange: x => { opts.dmStake = Math.max(0, Number(x.target.value) || 0); } })),
      el('button', { class: 'btn', disabled: busy || !opts.dmChars.length || seated < 2 || null, onclick: () => {
        const seats = opts.dmChars.map(k => ({ id: k, name: (c.all.find(x => x.id === k) || {}).name || 'Someone' }))
          .concat(opts.dmNpcs.map(k => npcs.find(n => n.id === k)).filter(Boolean).map(n => ({ id: n.id, name: n.name, npc: true, skill: n.skill })));
        G = Object.assign(newTable(shuffle(seats)), { camp: id, mode: 'dm', stake: Math.round(opts.dmStake * GP), npcs: [] });
        say(''); after();
      } }, seated < 2 ? 'Seat at least two' : `Start the table (${seated})`));
    return el('div', { class: 'em-play' }, house, dmBox);
  }

  /* ----- the table ----- */
  function board(id) {
    const T = G, R = RULES(), s = T.seats[T.turn], mine = !s.npc && !T.done;
    const sum = potSum(T.pot, T.fortune);
    const canCheat = T.mode === 'house' && mine && !T.cheatUsed;
    const leave = () => { if (timer) { clearTimeout(timer); timer = null; } G = null; say(''); render(); };
    return el('div', { class: 'em-table fa-table' },
      el('ol', { class: 'fa-seats', 'aria-label': 'Scores' }, ...T.seats.map((x, i) => el('li', { class: 'fa-seat' + (i === T.turn && !T.done ? ' now' : '') + (T.done && T.done.winners.includes(x) ? ' won' : '') },
        el('span', { class: 'fa-nm' }, x.name), el('span', { class: 'fa-sc' }, `${x.score} / ${R.target}`)))),
      el('p', { class: 'em-score' }, T.done ? T.done.folded ? 'You folded.' : (T.done.draw ? `A draw on ${T.done.hi}.` : `${T.done.winners[0].name} wins with ${T.done.hi}.`)
        : `Round ${T.round}${T.final ? ' (the last round)' : ''}. ${mine ? (T.mode === 'dm' ? `${s.name}’s turn.` : 'Your turn.') : `${s.name} is drawing…`} Deck: ${T.deck.length} cards.`),
      !T.done ? el('div', { class: 'fa-pot', 'aria-live': 'polite' },
        el('h3', { class: 'em-lh' }, `${mine && T.mode === 'house' ? 'Your' : s.name + '’s'} pot: ${sum}${T.fortune ? ' (doubled)' : ''}`),
        el('div', { class: 'fa-row' }, ...(T.pot.length ? T.pot.map(c => cardEl(c)) : [el('p', { class: 'bs-fine' }, 'Empty.')])),
        mine && T.peek ? el('div', { class: 'fa-peek' }, el('p', {}, 'The next card is:'), cardEl(T.peek, { small: true })) : null,
        mine ? el('div', { class: 'hd-row' },
          el('button', { class: 'btn primary', onclick: () => { const r = drawOne(T); T.drew = true; if (r !== 'ok') endTurn(T, false); after(); } }, 'Draw'),
          el('button', { class: 'btn', disabled: !T.drew || !T.pot.length || null, onclick: () => { endTurn(T, true); after(); } }, `Bank ${sum}`)) : null,
        canCheat && !T.cheat ? el('div', { class: 'hd-row' },
          el('button', { class: 'mini', onclick: () => { T.cheat = 'peek'; render(); } }, 'Cheat: peek at the top card'),
          el('button', { class: 'mini', onclick: () => { T.cheat = 'shift'; render(); } }, 'Cheat: slip the top card to the bottom')) : null,
        canCheat && T.cheat ? el('div', { class: 'em-cheat' },
          el('p', {}, `Roll Sleight of Hand at the table${T.cheat === 'peek' ? ' to peek at the top card' : ' to slip the top card to the bottom'}. Your DM says whether it worked.`),
          el('div', { class: 'hd-row' },
            el('button', { class: 'btn', onclick: () => {
              T.cheatUsed = true;
              if (T.cheat === 'peek') { T.peek = top(T); T.log.unshift('You sneak a look at the top card.'); }
              else { refill(T); const c = T.deck.pop(); if (c) T.deck.unshift(c); T.peek = null; T.log.unshift('You slip the top card to the bottom of the deck.'); }
              T.cheat = null; render();
            } }, 'It worked'),
            el('button', { class: 'btn', onclick: () => {
              T.cheatUsed = true; T.caught = true; T.cheat = null;
              const me = T.seats[T.turn];
              me.score = Math.max(0, me.score - R.caughtPenalty);
              T.disc.push(...T.pot); T.pot = [];
              T.log.unshift(`Caught cheating: the pot is lost and ${R.caughtPenalty} comes off the score.`);
              endTurn(T, false); after();
            } }, 'I was caught'),
            el('button', { class: 'mini', onclick: () => { T.cheat = null; render(); } }, 'Don’t'))) : null) : null,
      el('div', { class: 'fa-log' }, el('h3', { class: 'em-lh' }, 'What happened'), el('ol', { class: 'em-log', reversed: true }, ...T.log.slice(0, 14).map(t => el('li', {}, t)))),
      T.done ? el('div', { class: 'hd-row' }, el('button', { class: 'btn primary', disabled: busy || null, onclick: leave }, 'Leave the table'))
        : el('button', { class: 'mini', onclick: () => {
            if (T.mode === 'house' && T.stake && !T.done) {
              if (timer) { clearTimeout(timer); timer = null; }
              const hi = Math.max(...T.seats.map(x => x.score));
              T.done = { hi, winners: T.seats.filter(x => x.npc), draw: false, folded: true };
              T.summary = 'Folded'; T.log.unshift('You fold.'); after(); return;
            }
            leave();
          } },
          T.mode === 'house' && T.stake ? 'Fold (you lose the stake)' : 'Leave the table'));
  }

  /* ----- How to play ----- */
  function rulesView() {
    const R = RULES();
    return el('div', { class: 'em-rules' },
      el('h2', { class: 'section-head' }, 'How to play'),
      el('ol', {},
        el('li', {}, 'Everyone draws from one shared fate deck. Each card has an omen and a number from 1 to 6, or is one of the special cards below.'),
        el('li', {}, 'On your turn, draw a card into your pot. Then bank (add the pot to your score) or draw again.'),
        el('li', {}, 'If you draw a card whose omen is already in your pot, the omens clash and your whole pot is lost. Your score is safe.'),
        el('li', {}, `When someone reaches ${R.target}, the round is finished so everyone has had the same number of turns. The highest score wins; a tie is a draw.`),
        el('li', {}, `Against house players you may cheat once a game: peek at the top card, or slip it to the bottom. Roll Sleight of Hand at the table. Caught, you lose your pot and ${R.caughtPenalty} from your score.`)),
      el('h3', {}, 'The omens'),
      el('div', { class: 'fa-row' }, ...CAT.omens.map(o => cardEl({ o: o.key, v: CAT.values[CAT.values.length - 1] }, { small: true }))),
      el('p', {}, `Each omen has one card of each number (${CAT.values.join(', ')}).`),
      el('h3', {}, 'Special cards'),
      el('ul', {}, ...CAT.specials.map(s => el('li', {}, el('strong', {}, `${s.name}${s.count > 1 ? ` (×${s.count})` : ''}: `), s.text))),
      el('p', { class: 'bs-fine' }, 'House players are set up by the DM on the Embers page. A novice banks on a whim; a card shark counts every card.'));
  }

  /* ----- the DM's log ----- */
  function logView(id) {
    const c = C[id];
    return el('section', { class: 'em-box' }, el('h2', { class: 'section-head' }, 'Games played'),
      c.log.length ? el('ol', { class: 'em-log' }, ...c.log.map(r => el('li', {}, `${new Date(r.created_at).toLocaleDateString('en-GB')}: ${r.text}`))) : el('p', { class: 'bs-fine' }, 'No games of Fates yet.'),
      el('p', { class: 'bs-fine' }, 'House players are set up on the Embers page (House players and cards).'));
  }

  return { page, load, _engine: { makeDeck, drawOne, endTurn, newTable, aiDraws, potSum, breaks, setCat: j => { CAT = j; } } };
};
