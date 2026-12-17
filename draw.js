/* Draw a card (Party → Card games → Draw a card): the Trickster's deck. Each character has their own 52-card deck,
   kept and shuffled by the database (trick_draw, trick_shuffle in supabase/setup.sql), so a draw can't be picked, and
   every draw lands in the table's dice log like a roll. Cards drawn stay out until the deck is shuffled back
   (Deck Mastery: after a short rest). Shows each card's damage (its number; picture cards 15, aces 20) and its suit's
   effect, in or out of combat, read from the Trickster's Luck of the Draw in content/classes.md, and works out
   Three Card Pull. Practice draws (no character) are made in this browser and not logged. */
window.HandbookDraw = function (H) {
  'use strict';
  const { el, Notes, Classic, Dice } = H;
  const render = () => H.render && H.render();
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e || 'Something went wrong'));
  const missing = e => /does not exist|schema cache|could not find the function/i.test(String((e && e.message) || e));
  const SETUP = 'Run the latest supabase/setup.sql to draw from a logged deck. Practice draws still work.';
  const SUIT = ['♥', '♦', '♣', '♠'], SUIT_NAME = ['Hearts', 'Diamonds', 'Clubs', 'Spades'];
  const RANK = r => (r <= 10 ? String(r) : ['J', 'Q', 'K', 'A'][r - 11]);
  const RANK_NAME = r => (r <= 10 ? String(r) : ['Jack', 'Queen', 'King', 'Ace'][r - 11]);
  // the deck's cards are 0…51: suit = code / 13 (hearts, diamonds, clubs, spades), rank = code % 13 + 2 (2…14, 14 the ace)
  const fromCode = k => ({ s: Math.floor(k / 13), r: (k % 13) + 2, k });
  const value = c => (c.r === 14 ? 20 : c.r >= 11 ? 15 : c.r);
  const tier = c => (c.r === 11 ? 'minor' : c.r === 12 || c.r === 14 ? 'base' : c.r === 13 ? 'greater' : '');

  /* ---------- the suits' effects, from the Trickster's class text ---------- */
  const FALLBACK = {
    combat: [
      { name: 'Bleed', minor: '1 stack', base: '5 stacks', greater: '10 stacks' },
      { name: 'Temp HP', minor: '5', base: '10', greater: '12 + 1d20' },
      { name: 'Stun', minor: '1 turn', base: '1d3 turns', greater: '1d4 + 2 turns' },
      { name: 'Bonus damage', minor: '+5', base: '+6 + 1d6', greater: '+8 + 1d10' },
    ],
    out: ['10 minute charm', '1 favourable deal', '10 minute berserk', 'forget what just happened'],
  };
  let FX = null, fxLoading = false;
  function parseFx(md) {
    const at = md.search(/^## Trickster\s*$/m);
    if (at < 0) return null;
    const rest = md.slice(at + 3); const end = rest.search(/^## /m);
    const sec = end < 0 ? rest : rest.slice(0, end);
    const fx = { combat: FALLBACK.combat.map(x => Object.assign({}, x)), out: FALLBACK.out.slice() };
    SUIT_NAME.forEach((sn, i) => {
      const m = sec.match(new RegExp(`\\*\\*${sn}\\s*[–-]\\s*([^:*]+):\\*\\*\\s*minor ([^,\\n]+), base ([^,\\n]+), greater ([^\\n]+)`, 'i'));
      if (m) fx.combat[i] = { name: m[1].trim(), minor: m[2].trim(), base: m[3].trim(), greater: m[4].trim() };
      const o = sec.match(new RegExp(`\\*\\*${sn}\\*\\*\\s*[–-]\\s*([^\\n]+)`, 'i'));
      if (o) fx.out[i] = o[1].trim();
    });
    return fx;
  }
  function loadFx() {
    if (FX || fxLoading) return;
    fxLoading = true;
    fetch('content/classes.md').then(r => (r.ok ? r.text() : '')).then(t => { FX = parseFx(t) || FALLBACK; render(); }).catch(() => { FX = FALLBACK; render(); });
  }
  const fx = () => FX || FALLBACK;
  function effectOf(c, combat, extra) {
    if (!combat) return `${SUIT_NAME[c.s]}: ${fx().out[c.s]}`;
    const t = tier(c);
    if (!t) return 'No effect (a number card)';
    const e = fx().combat[c.s];
    let line = `${e.name}, ${t === 'base' ? 'the effect' : t === 'minor' ? 'minor effect' : 'greater effect'}: ${e[t]}`;
    if (c.r === 14 && extra != null) { const x = fx().combat[extra]; line += `; and a random effect: ${x.name}, ${x.base}`; }
    return line;
  }

  // Three Card Pull: same colour doubles the damage; same suit doubles the effect's duration; same suit in a run triples
  // the effect and multiplies the values (2, 3, 4 = 24).
  function threeCard(cards) {
    if (cards.length !== 3) return null;
    const red = c => c.s < 2;
    const colour = cards.every(c => red(c) === red(cards[0]));
    const suit = cards.every(c => c.s === cards[0].s);
    const rs = cards.map(c => c.r).sort((a, b) => a - b);
    const run = (rs[1] === rs[0] + 1 && rs[2] === rs[1] + 1) || (rs[0] === 2 && rs[1] === 3 && rs[2] === 14);
    const sum = cards.reduce((a, c) => a + value(c), 0);
    if (suit && run) return { damage: cards.reduce((a, c) => a * value(c), 1), lines: ['Same suit and in a run: the values multiply and the effect is tripled.'] };
    const lines = [];
    if (colour) lines.push('All one colour: double damage.');
    if (suit) lines.push('All one suit: the effect lasts twice as long.');
    if (!lines.length) lines.push('No match: add them up as usual.');
    return { damage: colour ? sum * 2 : sum, lines };
  }

  /* ---------- the deck: the database's, or a practice deck in this browser ---------- */
  const S = { ch: 'practice', combat: true, n: 5, busy: false, msg: '', last: null, left: {}, missing: false };
  try { Object.assign(S, JSON.parse(localStorage.getItem('hb-draw') || '{}'), { busy: false, msg: '', last: null, left: {} }); } catch (e) { /* defaults */ }
  const keep = () => { try { localStorage.setItem('hb-draw', JSON.stringify({ ch: S.ch, combat: S.combat, n: S.n })); } catch (e) { /* this visit only */ } };
  const fresh = () => { const a = Array.from({ length: 52 }, (x, i) => i); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  let practice = null;
  try { practice = JSON.parse(localStorage.getItem('hb-draw-deck') || 'null'); } catch (e) { practice = null; }
  if (!Array.isArray(practice)) practice = fresh();
  const keepPractice = () => { try { localStorage.setItem('hb-draw-deck', JSON.stringify(practice)); } catch (e) { /* this visit only */ } };

  const chars = {};   // campaign → { list, at }
  async function loadChars(camp) {
    const c = chars[camp] || (chars[camp] = { list: [], at: 0, busy: false });
    if (c.busy || (c.at && Date.now() - c.at < 30000)) return;
    c.busy = true;
    const r = await sb().rpc('campaign_characters', { c: camp });
    c.list = r.error ? [] : (r.data || []).filter(x => admin() || x.owner_id === user().id).map(x => ({ id: x.id, name: x.name || 'Unnamed' }));
    c.busy = false; c.at = Date.now();
    render();
  }
  async function loadLeft(ch) {
    if (!ch || ch === 'practice' || S.left[ch] === 'busy') return;
    S.left[ch] = 'busy';
    const r = await sb().from('trick_decks').select('cards').eq('character_id', ch).maybeSingle();
    if (r.error) { S.left[ch] = null; if (missing(r.error)) S.missing = true; }
    else S.left[ch] = r.data && Array.isArray(r.data.cards) ? r.data.cards.length : 52;
    render();
  }

  async function draw(n, label) {
    if (S.busy) return;
    S.msg = '';
    if (S.ch === 'practice') {
      if (practice.length < n) { S.msg = `Only ${practice.length} card${practice.length === 1 ? '' : 's'} left. Shuffle the deck back first.`; render(); return; }
      const got = practice.splice(practice.length - n, n).reverse();
      keepPractice();
      S.last = { label, cards: got.map(fromCode), extra: got.map(k => (fromCode(k).r === 14 ? Math.floor(Math.random() * 4) : null)), practice: true };
      render(); return;
    }
    S.busy = true; render();
    const r = await sb().rpc('trick_draw', { ch: S.ch, n, what: label });
    S.busy = false;
    if (r.error) { S.msg = missing(r.error) ? SETUP : friendly(r.error); if (missing(r.error)) S.missing = true; render(); return; }
    const d = (r.data && r.data.detail) || {};
    S.last = { label, cards: (d.codes || []).map(fromCode), extra: d.extra || [] };
    S.left[S.ch] = d.left;
    render();
  }
  async function reshuffle() {
    if (S.ch === 'practice') { practice = fresh(); keepPractice(); S.last = null; S.msg = 'The deck is shuffled back together: 52 cards.'; render(); return; }
    S.busy = true; render();
    const r = await sb().rpc('trick_shuffle', { ch: S.ch });
    S.busy = false;
    if (r.error) { S.msg = missing(r.error) ? SETUP : friendly(r.error); render(); return; }
    S.left[S.ch] = 52; S.last = null; S.msg = 'The deck is shuffled back together: 52 cards.';
    render();
  }

  function cardEl(c) {
    return Classic ? Classic.cardEl(c) : el('span', { class: 'pc' }, `${RANK(c.r)}${SUIT[c.s]}`);
  }

  function page(box, meta, ctx) {
    meta.textContent = '';
    loadFx();
    const camp = ctx.campId();
    if (user() && sb() && camp) loadChars(camp);
    const list = (chars[camp] && chars[camp].list) || [];
    if (S.ch !== 'practice' && chars[camp] && chars[camp].at && !list.some(x => x.id === S.ch)) S.ch = list[0] ? list[0].id : 'practice';
    if (S.ch !== 'practice' && S.left[S.ch] === undefined) loadLeft(S.ch);
    const left = S.ch === 'practice' ? practice.length : S.left[S.ch];
    const leftN = typeof left === 'number' ? left : null;
    const L = S.last;
    const pull = L && L.cards.length === 3 ? threeCard(L.cards) : null;
    const total = L ? L.cards.reduce((a, c) => a + value(c), 0) : 0;
    box.replaceChildren(el('div', { class: 'em dr' },
      el('p', { class: 'd-note' }, 'The Trickster’s deck. Each card deals its number in damage (picture cards 15, aces 20); jacks, queens and kings set off their suit’s minor effect, effect and greater effect, and an ace the effect plus a random one. Cards drawn stay out until you shuffle the deck back after a short rest.'),
      el('section', { class: 'em-box' },
        el('div', { class: 'dr-top' },
          el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Whose deck'),
            el('select', { class: 'select', onchange: x => { S.ch = x.target.value; S.last = null; S.msg = ''; keep(); render(); } },
              ...list.map(x => el('option', { value: x.id, selected: x.id === S.ch }, x.name)),
              el('option', { value: 'practice', selected: S.ch === 'practice' }, 'Practice (not logged)'))),
          el('div', { class: 'dr-mode', role: 'group', 'aria-label': 'When' },
            el('button', { type: 'button', class: 'chip' + (S.combat ? ' on' : ''), 'aria-pressed': String(S.combat), onclick: () => { S.combat = true; keep(); render(); } }, 'In combat'),
            el('button', { type: 'button', class: 'chip' + (!S.combat ? ' on' : ''), 'aria-pressed': String(!S.combat), onclick: () => { S.combat = false; keep(); render(); } }, 'Out of combat')),
          el('span', { class: 'dr-left' }, leftN == null ? '' : `${leftN} card${leftN === 1 ? '' : 's'} left`)),
        el('div', { class: 'hd-row' },
          el('button', { class: 'btn primary', disabled: S.busy || leftN === 0 || null, onclick: () => draw(1, 'Drew a card') }, 'Draw a card'),
          el('button', { class: 'btn', disabled: S.busy || (leftN != null && leftN < 3) || null, onclick: () => draw(3, 'Three Card Pull') }, 'Three Card Pull'),
          el('span', { class: 'dr-n' },
            el('input', { type: 'number', class: 'input num', min: '2', max: '52', value: String(S.n), 'aria-label': 'How many cards', onchange: x => { S.n = Math.max(2, Math.min(52, Number(x.target.value) || 2)); keep(); render(); } }),
            el('button', { class: 'btn', disabled: S.busy || (leftN != null && leftN < S.n) || null, onclick: () => draw(S.n, `Drew ${S.n} cards`) }, `Draw ${S.n}`)),
          el('button', { class: 'mini', disabled: S.busy || null, onclick: reshuffle }, 'Shuffle the deck back (short rest)')),
        S.ch === 'practice' ? el('p', { class: 'bs-fine' }, 'Practice draws stay on this device. Choose your character to draw from your own deck, logged for the table like a roll.') : el('p', { class: 'bs-fine' }, 'Every draw goes into the table’s dice log, so everyone sees it, as with a roll.'),
        S.missing && S.ch !== 'practice' ? el('p', { class: 'notice' }, SETUP) : null,
        S.msg ? el('p', { class: 'en-msg ' + (/shuffled/.test(S.msg) ? 'ok' : 'bad'), role: 'status' }, S.msg) : null),
      L ? el('section', { class: 'em-box dr-out', 'aria-live': 'polite' },
        el('h2', { class: 'section-head' }, `${L.label}${L.practice ? ' (practice)' : ''}`),
        el('ul', { class: 'dr-cards' }, ...L.cards.map((c, i) => el('li', { class: 'dr-card' }, cardEl(c),
          el('div', { class: 'dr-txt' },
            el('strong', {}, `${RANK_NAME(c.r)} of ${SUIT_NAME[c.s]}`),
            S.combat ? el('span', {}, `${value(c)} damage`) : null,
            el('span', { class: 'dr-fx' }, effectOf(c, S.combat, L.extra[i])))))),
        S.combat && L.cards.length > 1 ? el('p', { class: 'dr-total' }, pull ? `Three Card Pull: ${pull.damage} damage. ${pull.lines.join(' ')}` : `Total: ${total} damage.`) : null)
        : null,
      Dice && camp && S.ch !== 'practice' ? el('section', { class: 'em-box' }, Dice.log(camp, { limit: 8 })) : null));
  }

  return { page, _engine: { parseFx, threeCard, value, tier, effectOf, fromCode } };
};
