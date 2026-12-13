/* Enchanting table (under Crafting): the runes game from the Arcane Workshop.
   Choose the item and the enchantment, pay a reagent of its tier, and the table draws runes (12 + 6 a tier; you choose
   how many are vowels). Write the enchantment using only those runes: the runes you use against the tier's mark
   (8 + 4 a tier) is the chance it binds, at most 95%. The Enchanting rank adds perks (redraws, a blank rune, picks;
   enchant_tweak). Seal it, then spin the Wheel of Fate once. A binding waits for the DM's approval on the item; a fading spends
   the reagent. The server draws the runes and spins the Wheel (enchant_draw, enchant_seal in setup.sql).
   Without a character in a campaign it's practice: nothing is paid or saved.
   Built so more minigames can sit beside it: each game is an entry in GAMES with its own steps. */
window.HandbookEnchant = function (H) {
  'use strict';
  const { el } = H;
  const Notes = H.Notes;
  const render = () => H.render && H.render();
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e || 'Something went wrong'));
  const coins = cp => (H.coins ? H.coins(cp) : `${cp} cp`);
  const TAU = Math.PI * 2;
  const reduce = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };

  /* ---------- the numbers ---------- */
  const REAG_CP = [15000, 45000, 150000, 600000, 3000000, 15000000];
  const REAG_NAME = ['Basic', 'Refined', 'Potent', 'Superior', 'Mythic', 'Heroic'];
  const TIER_NAME = ['minor', 'lesser', 'moderate', 'greater', 'major', 'heroic'];
  const KINDS = [['perm', 'Permanent (always on)'], ['recharge', 'Uses that recharge'], ['charges', 'Charges, no recharge'], ['single', 'Single use']];
  const KIND_LABEL = Object.fromEntries(KINDS);
  const runesFor = t => 12 + 6 * t;   // runes drawn
  const markFor = t => 8 + 4 * t;     // runes to use for the best chance
  const MAXP = 0.95;                  // fate always has a say
  const BLANK = '?';                  // Master's blank rune: any letter
  const RANK_NAME = ['', 'Trained', 'Expert', 'Master', 'Grandmaster', 'Legendary'];
  const VOWELS = new Set(['A', 'E', 'I', 'O', 'U']);
  const VOWEL_WEIGHTS = { A: 15, E: 21, I: 13, O: 13, U: 5 };
  const CONS_WEIGHTS = { B: 2, C: 3, D: 6, F: 2, G: 3, H: 2, J: 1, K: 1, L: 5, M: 4, N: 8, P: 4, Q: 1, R: 9, S: 9, T: 9, V: 1, W: 1, X: 1, Y: 1, Z: 1 };
  const STATUS = { drawn: 'Runes on the table', pending: 'Bound: waiting for your DM', approved: 'On the item', declined: 'Turned down by your DM (reagent back)',
    failed: 'Faded (reagent spent)', removed: 'Taken off the item', cancelled: 'Withdrawn (reagent back)' };

  /* ---------- state ---------- */
  let chars = null, loading = false, loadErr = '', mine = [], dmWait = [], dmNames = {}, busy = false, msg = '', msgKind = '';
  const sel = { ch: '', item: '', name: '', effect: '', tier: 1, kind: 'perm', vowels: 6, pack: false };
  try { Object.assign(sel, JSON.parse(localStorage.getItem('hb-enchant') || '{}')); } catch (e) { /* defaults */ }
  const keep = () => { try { localStorage.setItem('hb-enchant', JSON.stringify(sel)); } catch (e) { /* this visit only */ } };
  // the round on the table: { id (null in practice), letters: [], text, sealed: {count, pct} | null, result: {...} | null }
  let round = null, rot = 0, spinning = false;
  const byChar = {};   // character id → its enchantments, for the sheet

  if (Notes && Notes.onAuth) Notes.onAuth(() => { chars = null; mine = []; dmWait = []; round = null; for (const k in byChar) delete byChar[k]; });

  async function load() {
    if (loading || !sb() || !user()) return;
    loading = true; loadErr = '';
    try {
      const r = await sb().from('characters').select('id, name, campaign_id, owner_id, data').eq('owner_id', user().id).order('name', { ascending: true });
      if (r.error) throw r.error;
      chars = (r.data || []).filter(c => c.campaign_id);
      if (!chars.some(c => c.id === sel.ch)) sel.ch = chars[0] ? chars[0].id : '';
      await loadMine();
    } catch (e) { loadErr = friendly(e); chars = chars || []; }
    loading = false;
    render();
  }
  async function loadMine() {
    const ids = (chars || []).map(c => c.id);
    if (ids.length) {
      const r = await sb().from('item_enchants').select('*').in('character_id', ids).order('created_at', { ascending: false });
      if (r.error) throw r.error;
      mine = r.data || [];
      ids.forEach(id => { byChar[id] = mine.filter(e => e.character_id === id); });
    } else mine = [];
    const open = mine.find(e => e.status === 'drawn' && e.character_id === sel.ch);
    if (open && (!round || round.id !== open.id)) round = { id: open.id, letters: open.letters.split(''), text: '', sealed: null, result: null, ench: open, mark: markFor(open.tier), perks: open.perks || {} };
    if (admin()) {
      const w = await sb().from('item_enchants').select('*').eq('status', 'pending').order('created_at', { ascending: true });
      if (w.error) throw w.error;
      dmWait = w.data || [];
      const need = [...new Set(dmWait.map(e => e.character_id))].filter(id => !dmNames[id]);
      if (need.length) {
        const n = await sb().from('characters').select('id, name').in('id', need);
        (n.data || []).forEach(c => { dmNames[c.id] = c.name; });
      }
    }
  }
  const refresh = async () => { try { await loadMine(); } catch (e) { msg = friendly(e); msgKind = 'bad'; } render(); };
  const say = (t, k) => { msg = t; msgKind = k || ''; };

  /* ---------- the runes ---------- */
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const deck = w => shuffle(Object.entries(w).flatMap(([l, n]) => Array(n).fill(l)));
  function drawFrom(w, n) { let d = deck(w); const out = []; for (let i = 0; i < n; i++) { if (!d.length) d = deck(w); out.push(d.pop()); } return out; }
  // mark: the runes to use for the best chance (defaults to the whole pool, for old callers)
  function analyse(text, pool, mark) {
    const letters = String(text || '').toUpperCase().replace(/[^A-Z]/g, '');
    const avail = {}; pool.forEach(l => { avail[l] = (avail[l] || 0) + 1; });
    const need = {}; for (const l of letters) need[l] = (need[l] || 0) + 1;
    let over = {}; for (const l in need) if (need[l] > (avail[l] || 0)) over[l] = need[l] - (avail[l] || 0);
    let blanks = avail[BLANK] || 0;
    const short = Object.values(over).reduce((a, x) => a + x, 0);
    if (short && short <= blanks) { blanks = short; over = {}; } else blanks = 0;   // the blank runes stand in
    const left = { ...need, [BLANK]: blanks }, used = new Set();
    pool.forEach((l, i) => { if (left[l] > 0) { used.add(i); left[l]--; } });
    const m = mark || pool.length;
    return { count: letters.length, over, used, pct: m ? Math.min(MAXP, letters.length / m) : 0 };
  }
  /* the inscription check: words not in the word list (content/words.txt, about 54,000 common English words), loaded
     only when an inscription is shown. Made-up words are allowed; they're only pointed out, so the DM can judge. */
  let WORDS = null, wordsP = null;
  function loadWords() {
    if (!wordsP) wordsP = fetch('content/words.txt').then(r => (r.ok ? r.text() : '')).catch(() => '')
      .then(t => { WORDS = new Set(['a', 'i', 'o', ...t.split(/\r?\n/).filter(Boolean)]); render(); });
    return wordsP;
  }
  const known = w => WORDS.has(w) || [['s', ''], ['es', ''], ['ed', ''], ['ed', 'e'], ['ing', ''], ['ing', 'e'], ['ly', ''], ['er', ''], ['est', ''], ["'s", '']]
    .some(([end, add]) => w.length > end.length + 2 && w.endsWith(end) && WORDS.has(w.slice(0, -end.length) + add));
  // the words of an inscription not in the list (null while the list loads)
  function oddWords(text) {
    if (!WORDS) { loadWords(); return null; }
    if (!WORDS.size) return [];   // the list didn't load: say nothing
    return [...new Set((String(text || '').toLowerCase().match(/[a-z]+/g) || []).filter(w => !known(w)))];
  }
  // the inscription with any made-up words marked
  function inscribed(text) {
    const odd = new Set(oddWords(text) || []);
    const parts = String(text || '').split(/([A-Za-z]+)/).map(x => (x && odd.has(x.toLowerCase()) ? el('mark', { class: 'en-odd', title: 'Not in the word list' }, x) : x));
    return el('span', { class: 'en-ins' }, '“', ...parts, '”');
  }
  const overText = o => Object.keys(o).sort().map(l => `${l} ×${o[l]}`).join(', ');

  /* ---------- the Wheel of Fate (drawn on a canvas that's kept across redraws, so a spin isn't cut short) ---------- */
  const canvas = document.createElement('canvas');
  canvas.className = 'en-wheel';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'The Wheel of Fate');
  const RUNES = [[[.5, 0, .5, 1], [.5, 0, .15, .35], [.5, 0, .85, .35]], [[.5, 0, .5, 1], [.5, .45, .15, .05], [.5, .45, .85, .05]], [[.15, 0, .85, 1], [.85, 0, .15, 1]],
    [[.3, 0, .3, 1], [.3, .25, .8, 0], [.3, .5, .8, .25]], [[.75, 0, .25, .5], [.25, .5, .75, 1]], [[.5, 0, .85, .35], [.85, .35, .2, 1], [.5, 0, .15, .35], [.15, .35, .8, 1]],
    [[.1, 0, .1, 1], [.9, 0, .9, 1], [.1, 0, .9, 1], [.9, 0, .1, 1]], [[.7, 0, .3, .45], [.3, .45, .7, .55], [.7, .55, .3, 1]], [[.3, 0, .3, 1], [.3, 0, .75, .25], [.75, .25, .3, .5], [.3, .5, .75, 1]], [[.5, 0, .5, 1]]];
  const wheelPct = () => (round && round.sealed ? round.sealed.pct : round ? round.live || 0 : 0);
  function sizeCanvas() {
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(r.width * dpr);
    if (canvas.width !== w) { canvas.width = w; canvas.height = w; }
    drawWheel();
  }
  try { new ResizeObserver(sizeCanvas).observe(canvas); } catch (e) { /* old browsers: drawn on each redraw */ }
  function drawWheel() {
    const ctx = canvas.getContext && canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    if (!ctx || !w) return;
    const s = w / 360, R = Math.min(w, h) / 2 - 6 * s, Rin = R * 0.84, p = wheelPct();
    const font = (getComputedStyle(document.documentElement).getPropertyValue('--head') || '').trim() || 'Georgia, serif';
    ctx.clearRect(0, 0, w, h);
    ctx.save(); ctx.translate(w / 2, h / 2); ctx.rotate(rot);
    const seg = (a0, a1, inner, outer) => {
      const g = ctx.createRadialGradient(0, 0, Rin * 0.15, 0, 0, Rin); g.addColorStop(0, inner); g.addColorStop(1, outer);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, Rin, a0, a1); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
    };
    if (p <= 0) seg(0, TAU, '#2a2140', '#15101f');
    else { seg(0, p * TAU, '#0f3d2c', '#3fbf8a'); if (p < 1) seg(p * TAU, TAU, '#3a0c0c', '#b3362f'); }
    ctx.strokeStyle = 'rgba(255,228,160,.28)'; ctx.lineWidth = 1.4 * s;
    const hr = Rin * 0.78; ctx.beginPath();
    for (let i = 0; i <= 7; i++) { const a = (i * 3 / 7) * TAU - Math.PI / 2; const x = Math.cos(a) * hr, y = Math.sin(a) * hr; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.stroke();
    [0.78, 0.4].forEach(f => { ctx.beginPath(); ctx.arc(0, 0, Rin * f, 0, TAU); ctx.stroke(); });
    if (p > 0 && p < 1) {
      ctx.strokeStyle = 'rgba(243,210,122,.85)'; ctx.lineWidth = 2.5 * s; ctx.shadowColor = 'rgba(243,210,122,.9)'; ctx.shadowBlur = 8 * s;
      [0, p * TAU].forEach(a => { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * Rin, Math.sin(a) * Rin); ctx.stroke(); });
      ctx.shadowBlur = 0;
    }
    const label = (a0, a1, text) => {
      if (a1 - a0 < 0.55) return;
      ctx.save(); ctx.rotate((a0 + a1) / 2); ctx.fillStyle = '#fbeecb'; ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 6 * s;
      ctx.font = `700 ${Math.round(16 * s)}px ${font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, Rin * 0.6, 0); ctx.restore();
    };
    if (p > 0) { label(0, p * TAU, 'BINDS'); label(p * TAU, TAU, 'FADES'); }
    ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.arc(0, 0, Rin, 0, TAU, true); ctx.fillStyle = '#1a1226'; ctx.fill();
    const rh = (R - Rin) * 0.56, rw = rh * 0.62;
    ctx.strokeStyle = '#f3d27a'; ctx.lineWidth = 1.6 * s; ctx.lineCap = 'round'; ctx.shadowColor = 'rgba(243,190,90,.9)'; ctx.shadowBlur = 5 * s;
    for (let i = 0; i < 24; i++) {
      ctx.save(); ctx.rotate((i / 24) * TAU + TAU / 48); ctx.translate((R + Rin) / 2, 0); ctx.rotate(Math.PI / 2); ctx.beginPath();
      RUNES[i % RUNES.length].forEach(([x1, y1, x2, y2]) => { ctx.moveTo((x1 - .5) * rw, (y1 - .5) * rh); ctx.lineTo((x2 - .5) * rw, (y2 - .5) * rh); });
      ctx.stroke(); ctx.restore();
    }
    ctx.shadowBlur = 0; ctx.restore();
    ctx.save(); ctx.translate(w / 2, h / 2);
    ctx.strokeStyle = '#d8aa4a'; ctx.lineWidth = 3.5 * s; ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke();
    ctx.lineWidth = 2 * s; ctx.beginPath(); ctx.arc(0, 0, Rin, 0, TAU); ctx.stroke();
    const gr = 46 * s, g = ctx.createRadialGradient(-gr * .3, -gr * .35, gr * .1, 0, 0, gr);
    g.addColorStop(0, '#6d5aa8'); g.addColorStop(.6, '#2c1f4d'); g.addColorStop(1, '#140e24');
    ctx.fillStyle = g; ctx.shadowColor = 'rgba(143,224,255,.55)'; ctx.shadowBlur = 16 * s; ctx.beginPath(); ctx.arc(0, 0, gr, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0; ctx.strokeStyle = '#d8aa4a'; ctx.lineWidth = 3 * s; ctx.stroke();
    ctx.fillStyle = '#f3d27a'; ctx.shadowColor = 'rgba(243,190,90,.9)'; ctx.shadowBlur = 10 * s;
    ctx.font = `700 ${Math.round(24 * s)}px ${font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(Math.round(p * 100) + '%', 0, 2 * s);
    ctx.restore();
  }
  // turn the Wheel so the pointer (at the top) lands at `at` (0..1 of the way round)
  function spinTo(at, done) {
    const landAt = at * TAU, target = -Math.PI / 2 - landAt, start = rot;
    const end = target + TAU * Math.ceil((start + TAU * 6 - target) / TAU);
    const dur = reduce() ? 600 : 5000, t0 = performance.now();
    spinning = true;
    const frame = now => {
      const t = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - t, 4);
      rot = start + (end - start) * e; drawWheel();
      if (t < 1) requestAnimationFrame(frame); else { rot = ((rot % TAU) + TAU) % TAU; spinning = false; done(); }
    };
    requestAnimationFrame(frame);
  }

  /* ---------- actions ---------- */
  const curChar = () => (chars || []).find(c => c.id === sel.ch) || null;
  const itemsOf = c => (c && c.data && Array.isArray(c.data.items) ? c.data.items.filter(it => it && it.id && String(it.name || '').trim()) : []);
  const practice = () => !curChar();

  async function cast() {
    msg = '';
    const t = Math.max(1, Math.min(6, +sel.tier || 1)), n = runesFor(t), v = Math.max(0, Math.min(n, +sel.vowels || 0));
    if (practice()) {
      round = { id: null, letters: shuffle([...drawFrom(VOWEL_WEIGHTS, v), ...drawFrom(CONS_WEIGHTS, n - v)]), text: '', sealed: null, result: null, live: 0, mark: markFor(t), perks: {} };
      rot = 0; render(); return;
    }
    const c = curChar(), it = itemsOf(c).find(x => x.id === sel.item);
    if (!it) { say('Choose the item to enchant.', 'bad'); render(); return; }
    if (!String(sel.name || '').trim()) { say('Name the enchantment.', 'bad'); render(); return; }
    busy = true; render();
    try {
      const r = await sb().rpc('enchant_draw', { ch: c.id, item: it.id, item_label: it.name, ench: { name: sel.name.trim(), effect: sel.effect.trim(), kind: sel.kind }, tier_n: t, vowels: v, pack: !!sel.pack });
      if (r.error) throw r.error;
      const d = r.data || {};
      round = { id: d.id, letters: String(d.letters || '').split(''), text: '', sealed: null, result: null, live: 0, mark: markFor(t), perks: d.perks || {} };
      rot = 0;
      say(d.cost ? `Paid ${coins(d.cost)} for the reagent. The runes are cast.` : 'The runes are cast. Your DM will check the reagent in your pack.', 'good');
      await loadMine();
    } catch (e) { say(friendly(e), 'bad'); }
    busy = false; render();
  }
  function seal(text) {
    if (!round || round.result) return;
    const a = analyse(text, round.letters, round.mark);
    round.text = text;
    if (!a.count) { say('The page is blank. Write your enchantment first.', 'bad'); render(); return; }
    if (Object.keys(a.over).length) { say(`You call on runes you don’t hold: ${overText(a.over)}.`, 'bad'); render(); return; }
    round.sealed = { text: text.trim(), count: a.count, pct: a.pct };
    const odd = round.id ? oddWords(text) : null;
    say(`The inscription holds. ${a.count} runes bound against a mark of ${round.mark}: a ${Math.round(a.pct * 100)}% chance it takes.` +
      (odd && odd.length ? ` Not in the word list, so your DM will see them marked: ${odd.join(', ')}.` : ''), 'good');
    render();
  }
  async function invoke() {
    if (!round || !round.sealed || round.result || spinning || busy) return;
    let res;
    if (round.id) {
      busy = true;
      try {
        const r = await sb().rpc('enchant_seal', { eid: round.id, txt: round.sealed.text });
        if (r.error) throw r.error;
        res = { win: r.data.status === 'pending', roll: +r.data.roll, pct: +r.data.chance };
        round.sealed.pct = res.pct;
      } catch (e) { busy = false; say(friendly(e), 'bad'); render(); return; }
      busy = false;
    } else { const roll = Math.random(); res = { win: roll < round.sealed.pct, roll, pct: round.sealed.pct }; }
    round.spin = true; msg = ''; render();
    // land on the roll, kept a hair inside its segment so the pointer is clearly in it
    const p = res.pct, eps = 0.004, at = res.win ? Math.min(Math.max(res.roll, eps), p - eps) : Math.min(Math.max(res.roll, p + eps), 1 - eps);
    spinTo(p >= 1 ? 0.5 : p <= 0 ? 0.5 : at, () => { round.result = res; round.spin = false; if (round.id) refresh(); else render(); });
  }
  // the Enchanting rank's perks: redraw the chosen rune, or pick what it becomes
  async function tweak(letter) {
    const r = round;
    if (!r || !r.id || r.pick == null || r.sealed || r.result || busy) return;
    busy = true; render();
    try {
      const x = await sb().rpc('enchant_tweak', { eid: r.id, pos: r.pick + 1, letter: letter || null });
      if (x.error) throw x.error;
      const d = x.data || {};
      r.letters = String(d.letters || '').split(''); r.perks = d.perks || {};
      say(letter ? `The ${d.was} rune becomes ${d.now}.` : `The ${d.was} rune is redrawn: ${d.now}.`, 'good');
      r.pick = null;
    } catch (e) { say(friendly(e), 'bad'); }
    busy = false; render();
  }
  async function walkAway() {
    if (!round) return;
    if (round.id && !round.result) {
      if (!confirm('Walk away from these runes? The reagent is spent.')) return;
      try { const r = await sb().rpc('enchant_withdraw', { eid: round.id }); if (r.error) throw r.error; } catch (e) { say(friendly(e), 'bad'); render(); return; }
    }
    round = null; rot = 0; msg = '';
    await refresh();
  }
  async function act(fn, done) {
    busy = true; render();
    try { const r = await fn(); if (r && r.error) throw r.error; if (done) done(); } catch (e) { say(friendly(e), 'bad'); }
    busy = false; await refresh();
  }

  /* ---------- the page ---------- */
  const fld = (label, ...kids) => el('label', { class: 'en-f' }, el('span', { class: 'cf-lbl' }, label), ...kids);
  const step = (n, title) => el('h3', { class: 'en-step' }, el('span', { class: 'en-seal', 'aria-hidden': 'true' }, n), title);

  function choose() {
    const c = curChar(), items = itemsOf(c), t = Math.max(1, Math.min(6, +sel.tier || 1)), n = runesFor(t);
    if (sel.vowels > n) sel.vowels = n;
    const set = patch => { Object.assign(sel, patch); keep(); render(); };
    return el('section', { class: 'en-card' },
      step('I', 'Choose the enchantment'),
      chars && chars.length ? fld('Character', el('select', { class: 'select', onchange: e => { round = null; set({ ch: e.target.value, item: '' }); refresh(); } },
        ...chars.map(x => el('option', { value: x.id, selected: x.id === sel.ch }, x.name)))) : null,
      c ? fld('Item', el('select', { class: 'select', onchange: e => set({ item: e.target.value }) },
        el('option', { value: '', selected: !items.some(x => x.id === sel.item) }, items.length ? 'Choose an item…' : 'Nothing in the pack yet'),
        ...items.map(x => el('option', { value: x.id, selected: x.id === sel.item }, x.name)))) : null,
      c ? fld('Enchantment', el('input', { type: 'text', class: 'input', maxlength: '80', value: sel.name, placeholder: 'e.g. Keen Edge', oninput: e => { sel.name = e.target.value; keep(); } })) : null,
      c ? fld('What it does', el('textarea', { class: 'input', maxlength: '600', rows: '2', placeholder: 'In your own words, for your DM', oninput: e => { sel.effect = e.target.value; keep(); } }, sel.effect)) : null,
      el('div', { class: 'en-row' },
        fld('Tier', el('select', { class: 'select', onchange: e => set({ tier: +e.target.value }) },
          ...[1, 2, 3, 4, 5, 6].map(i => el('option', { value: String(i), selected: i === t }, `Tier ${i} · ${TIER_NAME[i - 1]}`)))),
        c ? fld('How it works', el('select', { class: 'select', onchange: e => set({ kind: e.target.value }) },
          ...KINDS.map(([k, l]) => el('option', { value: k, selected: k === sel.kind }, l)))) : null),
      el('div', { class: 'en-row' },
        fld('Vowel runes', el('input', { type: 'number', class: 'input num', min: '0', max: String(n), value: String(sel.vowels), onchange: e => set({ vowels: Math.max(0, Math.min(n, parseInt(e.target.value, 10) || 0)) }) })),
        el('p', { class: 'en-hint' }, `The table draws ${n} runes at tier ${t}: ${sel.vowels} vowels and ${n - sel.vowels} consonants. Use ${markFor(t)} of them for the best chance (${Math.round(MAXP * 100)}%).`)),
      c ? el('p', { class: 'en-hint' }, `Reagent: ${REAG_NAME[t - 1]} enchanting reagent, ${coins(REAG_CP[t - 1])}, paid from ${c.name}’s purse when the runes are cast.`) : null,
      c ? el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: !!sel.pack, onchange: e => set({ pack: e.target.checked }) }), ' The reagent is already in my pack (your DM checks it)') : null,
      el('div', { class: 'en-row' },
        el('button', { class: 'btn primary', disabled: busy || !!(round && !round.result), onclick: cast }, c ? (sel.pack ? 'Cast the runes' : 'Pay the reagent and cast the runes') : 'Cast the runes (practice)')),
      practice() ? el('p', { class: 'en-hint' }, user() ? 'Put a character in a campaign to enchant their items. Until then this is practice: nothing is paid or saved.'
        : 'Practice: nothing is paid or saved. Sign in, with a character in a campaign, to enchant their items.') : null);
  }

  // steps II and III together, so typing updates the Wheel without redrawing the page (and losing the cursor)
  function table() {
    const r = round, locked = !!(r.spin || r.result);
    if (r.id) loadWords();
    const pk = r.perks || {}, canTweak = !!(r.id && !locked && !r.sealed && ((+pk.redraws || 0) > 0 || (+pk.picks || 0) > 0));
    if (!canTweak) r.pick = null;
    const tileOf = (l, i) => {
      const cls = 'en-tile' + (VOWELS.has(l) ? ' v' : '') + (l === BLANK ? ' blank' : '') + (r.pick === i ? ' picked' : '');
      const label = l === BLANK ? 'Blank rune, any letter' : l;
      return canTweak && l !== BLANK
        ? el('button', { type: 'button', class: cls, role: 'listitem', 'aria-pressed': String(r.pick === i), 'aria-label': `Rune ${l}`, onclick: () => { r.pick = r.pick === i ? null : i; render(); } }, l)
        : el('span', { class: cls, role: 'listitem', 'aria-label': label, title: l === BLANK ? 'Blank rune: stands for any letter' : null }, l === BLANK ? '✶' : l);
    };
    const tiles = el('div', { class: 'en-tiles', role: 'list', 'aria-label': 'Your runes' }, ...r.letters.map(tileOf));
    const pickSel = el('select', { class: 'select', 'aria-label': 'Letter to pick' }, ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(x => el('option', { value: x }, x)));
    const perkBar = pk.rank ? el('div', { class: 'en-perks' },
      el('p', { class: 'en-hint' }, `Enchanting rank: ${RANK_NAME[pk.rank] || pk.rank}. ` + [
        +pk.redraws ? `${pk.redraws} redraw${+pk.redraws === 1 ? '' : 's'} left` : '',
        +pk.picks ? `${pk.picks} pick${+pk.picks === 1 ? '' : 's'} left` : '',
        r.letters.includes(BLANK) ? 'a blank rune that stands for any letter' : ''].filter(Boolean).join(', ') +
        (canTweak ? (r.pick == null ? '. Tap a rune to change it.' : '.') : '.')),
      canTweak && r.pick != null ? el('div', { class: 'en-row' },
        +pk.redraws ? el('button', { class: 'btn small', disabled: busy, onclick: () => tweak(null) }, `Redraw the ${r.letters[r.pick]} rune`) : null,
        +pk.picks ? pickSel : null,
        +pk.picks ? el('button', { class: 'btn small', disabled: busy, onclick: () => tweak(pickSel.value) }, 'Make it this letter') : null,
        el('button', { class: 'btn small ghost', onclick: () => { r.pick = null; render(); } }, 'Cancel')) : null) : null;
    const status = el('span', { class: 'en-status' }), pctEl = el('span', { class: 'en-pct' }), fill = el('span', {});
    const chance = el('p', { class: 'en-chance' });
    const wrap = el('div', { class: 'en-wheelwrap' + (r.spin ? ' spinning' : '') }, el('span', { class: 'en-pointer', 'aria-hidden': 'true' }), canvas);
    const go = el('button', { class: 'btn primary', onclick: invoke }, r.spin ? 'The Wheel turns…' : 'Invoke fate');
    const sealBtn = el('button', { class: 'btn primary', disabled: locked || busy, onclick: () => seal(ta.value) }, 'Seal the inscription');
    const sync = () => {
      wrap.classList.toggle('idle', !r.sealed && !r.result);
      chance.textContent = r.sealed ? `Chance to bind: ${Math.round(r.sealed.pct * 100)}%` : 'Seal an inscription to wake the Wheel.';
      go.disabled = !r.sealed || !!r.result || !!r.spin || busy;
    };
    const update = text => {
      const a = analyse(text, r.letters, r.mark);
      [...tiles.children].forEach((t, i) => t.classList.toggle('used', a.used.has(i)));
      const over = Object.keys(a.over).length, ok = a.count > 0 && !over;
      status.textContent = !a.count ? 'Each rune you write is used up from your hoard.' : over ? `Your hoard lacks: ${overText(a.over)}` : `Binding ${a.count} runes, against a mark of ${r.mark}`;
      status.classList.toggle('over', !!over);
      pctEl.textContent = ok ? `${Math.round(a.pct * 100)}%` : '';
      fill.style.width = `${(ok ? a.pct : 0) * 100}%`;
      r.live = ok ? a.pct : 0;
      if (r.sealed && r.sealed.text !== text.trim() && !locked) { r.sealed = null; msg = ''; }
      sync(); drawWheel();
    };
    const ta = el('textarea', { class: 'en-text', rows: '3', maxlength: '300', spellcheck: 'false', readonly: locked, 'aria-label': 'Your enchantment', placeholder: 'Write your enchantment…',
      oninput: e => { r.text = e.target.value; update(e.target.value); } }, r.text);
    setTimeout(() => { update(ta.value); sizeCanvas(); }, 0);
    const v = r.letters.filter(l => VOWELS.has(l)).length;
    const out = r.result ? el('div', { class: 'en-result ' + (r.result.win ? 'win' : 'lose') },
      el('strong', {}, r.result.win ? 'The enchantment binds!' : 'The magic fades…'),
      el('p', {}, inscribed(r.sealed.text)),
      el('p', {}, r.result.win
        ? `Made from ${r.sealed.count} runes against a mark of ${r.mark}, at ${Math.round(r.result.pct * 100)}% odds.${r.id ? ' It’s on the item now, waiting for your DM to approve it.' : ''}`
        : `${r.sealed.count} runes against a mark of ${r.mark} weren’t enough to hold it this time.${r.id ? ' The reagent is spent.' : ''}`)) : null;
    return [
      el('section', { class: 'en-card' },
        step('II', 'Write the enchantment'),
        el('p', { class: 'en-hint' }, 'Every rune you write is drawn from your hoard. Words of your own making are welcome.'),
        el('p', { class: 'en-hint' }, `${r.letters.length} runes in your hoard: ${v} vowels, ${r.letters.length - v - (r.letters.includes(BLANK) ? 1 : 0)} consonants${r.letters.includes(BLANK) ? ' and a blank' : ''}. Use ${r.mark} for the best chance.`),
        tiles, perkBar, ta,
        el('div', { class: 'en-statusrow' }, status, pctEl),
        el('div', { class: 'en-meter' }, fill),
        el('div', { class: 'en-row end' },
          r.result ? null : el('button', { class: 'btn ghost', disabled: busy || !!r.spin, onclick: walkAway }, r.id ? 'Walk away (the reagent is spent)' : 'Start again'),
          sealBtn)),
      el('section', { class: 'en-card en-fate' },
        step('III', 'The Wheel of Fate'),
        el('p', { class: 'en-hint' }, `The runes you bound, against the mark of ${r.mark}, are the chance the enchantment takes hold (at most ${Math.round(MAXP * 100)}%). Fate grants one spin.`),
        wrap, chance,
        el('div', { 'aria-live': 'polite' }, out),
        r.result ? el('button', { class: 'btn', onclick: () => { round = null; rot = 0; msg = ''; render(); } }, 'Begin anew') : go)];
  }

  function listMine() {
    const c = curChar();
    if (!c) return null;
    const rows = mine.filter(e => e.character_id === c.id && e.status !== 'drawn');
    if (!rows.length) return null;
    return el('section', { class: 'en-card' },
      el('h3', { class: 'cf-h' }, `${c.name}’s enchantments`),
      el('ul', { class: 'en-list' }, ...rows.slice(0, 30).map(e => el('li', { class: 'en-li s-' + e.status },
        el('div', {}, el('strong', {}, e.name), ` on ${e.item_name} · tier ${e.tier} · ${KIND_LABEL[e.kind] || ''}`),
        el('div', { class: 'en-st' }, STATUS[e.status] || e.status, e.chance != null ? ` · ${Math.round(e.chance * 100)}% chance` : ''),
        e.dm_note ? el('div', { class: 'en-note' }, `Your DM: ${e.dm_note}`) : null,
        e.status === 'pending' ? el('button', { class: 'mini', disabled: busy, onclick: () => act(() => sb().rpc('enchant_withdraw', { eid: e.id })) }, e.reagent_cp ? 'Withdraw (reagent back)' : 'Withdraw') : null,
        e.status === 'approved' ? el('button', { class: 'mini', disabled: busy, onclick: () => { if (confirm(`Take ${e.name} off ${e.item_name}? Nothing comes back.`)) act(() => sb().rpc('enchant_withdraw', { eid: e.id })); } }, 'Take it off the item') : null))));
  }

  const dmForm = {};
  function listDM() {
    if (!admin() || !dmWait.length) return null;
    return el('section', { class: 'en-card en-dm' },
      el('h3', { class: 'cf-h' }, 'Enchantments waiting for you'),
      el('ul', { class: 'en-list' }, ...dmWait.map(e => {
        const f = dmForm[e.id] || (dmForm[e.id] = { tier: e.tier, note: '' });
        return el('li', { class: 'en-li' },
          el('div', {}, el('strong', {}, dmNames[e.character_id] || 'A character'), `: ${e.name} on ${e.item_name} · tier ${e.tier} · ${KIND_LABEL[e.kind] || ''}`),
          e.effect ? el('div', { class: 'en-note' }, e.effect) : null,
          el('div', { class: 'en-st' }, inscribed(e.inscription || ''), ` · ${e.used} runes of ${(e.letters || '').length} drawn (mark ${markFor(e.tier)}), ${Math.round((e.chance || 0) * 100)}% chance, it bound`),
          (() => { const odd = oddWords(e.inscription); return odd && odd.length ? el('div', { class: 'en-st en-oddnote' }, `Not in the word list: ${odd.join(', ')}. Made-up words are allowed; you judge whether they fit.`) : null; })(),
          el('div', { class: 'en-st' }, e.from_pack ? 'Reagent: from their pack (check they have it)' : `Reagent paid: ${coins(e.reagent_cp)}`),
          el('div', { class: 'en-row' },
            el('select', { class: 'select', 'aria-label': 'Tier to approve at', onchange: ev => { f.tier = +ev.target.value; } },
              ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => el('option', { value: String(i), selected: i === f.tier }, `Tier ${i}`))),
            el('input', { type: 'text', class: 'input', maxlength: '600', placeholder: 'Note for the player (optional)', 'aria-label': 'Note for the player', value: f.note, oninput: ev => { f.note = ev.target.value; } }),
            el('button', { class: 'btn small primary', disabled: busy, onclick: () => act(() => sb().rpc('enchant_answer', { eid: e.id, accept: true, new_tier: f.tier, note: f.note }), () => say(`Approved ${e.name}.`, 'good')) }, 'Approve'),
            el('button', { class: 'btn small ghost', disabled: busy, onclick: () => act(() => sb().rpc('enchant_answer', { eid: e.id, accept: false, new_tier: null, note: f.note }), () => say(`Turned down ${e.name}; the reagent went back.`, 'good')) }, 'Turn down')));
      })));
  }

  function box() {
    if (user() && sb() && chars === null && !loading) load();
    return el('section', { class: 'en', 'aria-labelledby': 'en-h' },
      el('h2', { class: 'en-h', id: 'en-h' }, 'Enchanting table'),
      el('p', { class: 'd-note' }, 'Write an enchantment from runes drawn at random. The more of your runes it uses, the better the chance it binds. A binding waits for your DM’s approval on the item; a fading spends the reagent.'),
      loadErr ? el('p', { class: 'en-msg bad' }, loadErr) : null,
      msg ? el('p', { class: 'en-msg ' + msgKind, role: 'status' }, msg) : null,
      listDM(),
      choose(),
      ...(round ? table() : []),
      listMine());
  }

  /* for the character sheet: its enchantments on an item (loaded once per character, then the page redraws) */
  const asked = {};
  function onItem(charId, it) {
    if (!charId || !it || !it.id) return [];
    if (!byChar[charId]) {
      if (!asked[charId] && sb() && user()) {
        asked[charId] = true;
        sb().from('item_enchants').select('*').eq('character_id', charId).then(r => {
          if (r && !r.error) { byChar[charId] = r.data || []; if ((r.data || []).some(e => e.status === 'approved' || e.status === 'pending')) render(); }
        });
      }
      return [];
    }
    return byChar[charId].filter(e => e.item_id === it.id && (e.status === 'approved' || e.status === 'pending'));
  }
  const words = es => es.map(e => `${e.name} (tier ${e.tier}${e.status === 'pending' ? ', waiting for your DM' : ''})`).join('; ');
  function textFor(charId, it) { const es = onItem(charId, it); return es.length ? `Enchanted: ${words(es)}` : ''; }
  function invBadge(charId, it) { const es = onItem(charId, it); return es.length ? el('span', { class: 'cc-gfx en-badge' }, `Enchanted: ${words(es)}`) : null; }

  return { box, invBadge, textFor, _test: { analyse, runesFor, markFor, drawFrom, oddWords } };
};
