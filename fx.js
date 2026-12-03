/* Site effects: small bits of theatre (dice that tumble, status seals, draining HP, candles for death saves, a
   level-up flourish, character seals, glowing Marks, illuminated drop caps, page turns, gods' heraldry, bestiary
   danger ribbons, gilded tier 6 spells, school marginalia, seasonal touches and a Candlelight theme). The DM switches each on or off for everyone under
   DM → Site → Effects; the choice lives in Supabase (site_settings, key 'fx') and is cached on each device.
   Every effect is a body class (fx-<name>) that the CSS hangs off, plus a little DOM work below for the ones that
   need to remember what was there before (a roll that just landed, an HP bar that just fell). Anyone who has asked
   their device or the Settings page to reduce motion gets the still versions. */
window.HandbookFX = function (H) {
  'use strict';
  const { el, Notes } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const admin = () => !!(H.isAdmin && H.isAdmin());

  const LIST = [
    ['dice', 'Dice that feel thrown', 'A roll tumbles through a few numbers before it lands. A natural 20 flashes gold with sparks; a natural 1 cracks red. New rolls in the table’s dice log light up too.'],
    ['seals', 'Status seals', 'Statuses in play mode and the combat tracker get a coloured wax seal.'],
    ['drain', 'HP that drains', 'When HP falls, the bar drops and leaves a red trail that catches up; healing glows. Temp HP sits on top in gold.'],
    ['candles', 'Death save candles', 'Three candles to light for passed saves and three to snuff for failed ones, instead of dots.'],
    ['levelup', 'Level-up moment', 'Finishing a level-up shows a gold flourish with the new level.'],
    ['charseal', 'Character seals', 'Each character’s seal takes the colour of their class’s school of magic, or of its kind (melee, ranged, other).'],
    ['marks', 'Marks that glow', 'Marks on a character sheet get a gilded border and a soft glow.'],
    ['caps', 'Illuminated drop caps', 'The first letter of every handbook page is an ornamented capital, tinted by section.'],
    ['turn', 'Page turn', 'A gentle page turn when an entry opens.'],
    ['heraldry', 'Gods’ heraldry', 'Gods with a full entry get a banner in their sacred colours with a charge for what they hold.'],
    ['ribbons', 'Bestiary danger ribbons', 'Monster cards get a ribbon coloured by kill rating: humble to terrifying.'],
    ['seasonal', 'Seasonal touches', 'Snow on the header from 1 December to 6 January; embers from 20 October to 2 November.'],
    ['gild', 'Gilded tier 6 spells', 'Tier 6 spells get a gold-leaf border and a corner flourish in their school’s colour, and an illuminated capital on their own page.'],
    ['margins', 'School marginalia', 'Spell, school and magic subclass pages get faint drawings down both edges in the school’s colour: rays for Light and Dark, vines for Natural, waves for Water and so on.'],
    ['candle', 'Candlelight theme', 'Lets players pick Candlelight in Settings: the dark theme with a warm glow that follows the pointer.'],
  ];
  const KEY = 'hb-fx';
  let cfg = {};
  try { cfg = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { cfg = {}; }
  const on = k => cfg[k] !== false;            // everything is on until the DM switches it off
  const reduced = () => document.documentElement.getAttribute('data-motion') === 'reduce' || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  function season(d) {
    const m = d.getMonth() + 1, day = d.getDate();
    if ((m === 12) || (m === 1 && day <= 6)) return 'winter';
    if ((m === 10 && day >= 20) || (m === 11 && day <= 2)) return 'embers';
    return '';
  }
  function apply() {
    const b = document.body; if (!b) return;
    for (const [k] of LIST) b.classList.toggle('fx-' + k, on(k));
    const s = on('seasonal') ? (cfg.seasonPreview || season(new Date())) : '';
    b.classList.toggle('fx-winter', s === 'winter');
    b.classList.toggle('fx-embers', s === 'embers');
    b.classList.toggle('fx-candlelit', on('candle') && document.documentElement.getAttribute('data-candle') === 'on');
  }

  /* ---------- load and save the DM's choice ---------- */
  let loadErr = '', saving = false, msg = '';
  async function load() {
    if (!sb()) return;
    try {
      const r = await sb().from('site_settings').select('value').eq('key', 'fx').maybeSingle();
      if (r.error) { loadErr = /does not exist|schema cache|relation/i.test(r.error.message || '') ? 'missing' : ''; return; }
      loadErr = '';
      cfg = (r.data && r.data.value && typeof r.data.value === 'object') ? r.data.value : {};
      try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* fine */ }
      apply(); H.render();
    } catch (e) { /* offline: the cached choice stands */ }
  }
  async function set(k, v) {
    cfg = { ...cfg, [k]: v }; apply();
    if (!admin() || !sb()) return;
    saving = true; H.render();
    const r = await sb().from('site_settings').upsert({ key: 'fx', value: cfg, updated_at: new Date().toISOString() });
    saving = false;
    msg = r.error ? (/does not exist|schema cache|relation/i.test(r.error.message || '') ? 'Run the latest supabase/setup.sql to save these for everyone. For now they only change this device.' : String(r.error.message || r.error)) : 'Saved for everyone. Players see it the next time they open the site.';
    if (!r.error) try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* fine */ }
    H.render();
  }

  /* ---------- the DM's page: DM → Site → Effects ---------- */
  function renderList(box, meta) {
    meta.textContent = '';
    if (!admin()) { box.replaceChildren(el('div', { class: 'empty' }, el('strong', {}, 'Effects'), 'Only the DM can change these.')); return; }
    const now = season(new Date());
    box.replaceChildren(el('div', { class: 'fx-page' },
      el('h1', { class: 'tb-title' }, 'Site effects'),
      el('p', { class: 'd-note' }, 'Switch each one on or off for everyone. Players who reduce motion on their device, or in Settings, always get the still versions.'),
      loadErr === 'missing' ? el('p', { class: 'notes-msg' }, 'Run the latest supabase/setup.sql to save these for everyone. Until then, changes here only affect this device.') : null,
      msg ? el('p', { class: 'notes-msg ok', role: 'status' }, msg) : null,
      el('div', { class: 'fx-list' }, ...LIST.map(([k, name, help]) => el('label', { class: 'fx-row' + (on(k) ? ' on' : '') },
        el('input', { type: 'checkbox', checked: on(k), disabled: saving, onchange: e => set(k, e.target.checked) }),
        el('span', { class: 'fx-txt' }, el('strong', {}, name), el('span', { class: 'bs-fine' }, help),
          k === 'seasonal' ? el('span', { class: 'bs-fine' }, now ? `Showing now: ${now === 'winter' ? 'snow' : 'embers'}.` : 'Nothing in season right now.') : null)))),
      el('div', { class: 'fx-try' },
        el('h2', { class: 'section-head' }, 'Try them'),
        el('div', { class: 'fx-trybtns' },
          el('button', { class: 'btn small', onclick: () => fakeRoll(20) }, 'A natural 20'),
          el('button', { class: 'btn small', onclick: () => fakeRoll(1) }, 'A natural 1'),
          el('button', { class: 'btn small', onclick: () => levelUp({ detail: { name: 'Your hero', level: 12 } }, true) }, 'A level-up'),
          el('button', { class: 'btn small', onclick: () => { cfg = { ...cfg, seasonPreview: cfg.seasonPreview === 'winter' ? 'embers' : cfg.seasonPreview === 'embers' ? '' : 'winter' }; apply(); H.render(); } },
            `Season preview: ${cfg.seasonPreview === 'winter' ? 'snow' : cfg.seasonPreview === 'embers' ? 'embers' : 'off'}`)),
        el('div', { class: 'fx-trystage' }, tryNode))));
  }

  /* ---------- dice that feel thrown ---------- */
  let tryNode = null;                 // the preview roll, kept across re-renders of the page
  const seenRolls = new Set(); const seededLists = new WeakSet();
  function tumble(box, nat) {
    const n = box.querySelector('.n'); if (!n) return;
    const final = n.textContent;
    box.classList.add('fx-rolling');
    if (reduced()) { land(); return; }
    const top = Math.max(6, Math.min(40, (parseInt(final, 10) || 20) + 6));
    let t = 0;
    const iv = setInterval(() => { n.textContent = String(1 + Math.floor(Math.random() * top)); if ((t += 55) >= 620) { clearInterval(iv); land(); } }, 55);
    function land() {
      n.textContent = final; box.classList.remove('fx-rolling'); box.classList.add('fx-landed');
      if (nat === '20') { box.classList.add('fx-nat20'); sparks(box); }
      if (nat === '1') box.classList.add('fx-nat1');
    }
  }
  function sparks(box) {
    if (reduced()) return;
    const host = el('span', { class: 'fx-sparks', 'aria-hidden': 'true' });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2, d = 34 + Math.random() * 26;
      host.append(el('i', { style: `--dx:${Math.round(Math.cos(a) * d)}px;--dy:${Math.round(Math.sin(a) * d)}px;--dl:${Math.round(Math.random() * 120)}ms` }));
    }
    box.append(host); setTimeout(() => host.remove(), 1200);
  }
  function fakeRoll(nat) {
    const stage = document.querySelector('.fx-trystage'); if (!stage) return;
    const box = el('div', { class: 'dc-last', 'data-nat': String(nat) }, el('span', { class: 'n' }, String(nat)),
      el('span', { class: 't' }, el('strong', {}, nat === 20 ? 'Melee check · Success' : 'Melee check · Fail'), el('span', { class: 'bs-fine' }, `d20: ${nat} · natural ${nat}`)));
    tryNode = box; stage.replaceChildren(box);
    if (on('dice')) tumble(box, String(nat));
  }

  /* ---------- HP that drains ---------- */
  const lastPct = new Map(), ghosts = new Map();   // a bar is often redrawn mid-drain, so the trail is remembered by key
  const GHOST_MS = 900;
  function ghostOn(bar, g) {
    const gone = performance.now() - g.t0;
    if (gone >= GHOST_MS) return;
    const ghost = el('span', { class: 'fx-ghost', style: `left:0;width:${g.from}%` });
    bar.append(ghost);
    const a = ghost.animate([{ width: g.from + '%' }, { width: g.from + '%', offset: 0.3 }, { width: g.to + '%' }], { duration: GHOST_MS, delay: -gone, easing: 'ease-in-out', fill: 'forwards' });
    a.onfinish = () => ghost.remove();
  }
  function drain(bar) {
    const key = bar.getAttribute('data-bar'), fill = bar.querySelector('.hp') || bar.querySelector('span');
    if (!fill) return;
    const pct = parseFloat(fill.style.width) || 0, prev = lastPct.get(key);
    lastPct.set(key, pct);
    if (reduced() || !on('drain')) return;
    if (prev == null || Math.abs(prev - pct) < 0.5) { const g = ghosts.get(key); if (g && Math.abs(g.to - pct) < 0.5) ghostOn(bar, g); return; }
    if (pct < prev) {
      const g = { from: prev, to: pct, t0: performance.now() };
      ghosts.set(key, g); ghostOn(bar, g);
      fill.animate([{ width: prev + '%' }, { width: pct + '%' }], { duration: 220, easing: 'ease-out' });
    } else {
      ghosts.delete(key);
      fill.animate([{ width: prev + '%', filter: 'brightness(1.6)' }, { width: pct + '%', filter: 'brightness(1)' }], { duration: 650, easing: 'ease-out' });
    }
  }

  /* ---------- status seals ---------- */
  const ST_COL = { burn: '#c0461e', freeze: '#3f86b8', bleed: '#8f1d1d', poisoned: '#4f7a22', toxic: '#6b8a1a', fear: '#5b3a7c', exhaustion: '#7a6a55', confusion: '#9a5ab0', blinded: '#4a4a52', staggered: '#9a6a1a', restrained: '#6b4a2e', prone: '#7a5a3a', knockback: '#3a6a8a', wither: '#5a4a3a', disease: '#6a7a2a', madness: '#a0306a', sleep: '#3a4f96', paralysis: '#2f6a66', corrode: '#8a6a22', charmed: '#b05a72', stunned: '#c9a24e' };
  function sealColour(id) { if (ST_COL[id]) return ST_COL[id]; let h = 0; for (const c of id) h = (h * 33 + c.charCodeAt(0)) >>> 0; return Object.values(ST_COL)[h % Object.keys(ST_COL).length]; }

  /* ---------- illuminated drop caps: the first real paragraph on a reading page ---------- */
  function caps(pane) {
    if (pane.dataset.fxCapFor === pane.innerHTML.length + '') return;
    pane.dataset.fxCapFor = pane.innerHTML.length + '';
    pane.querySelectorAll('.fx-cap').forEach(p => p.classList.remove('fx-cap'));
    const p = [...pane.querySelectorAll('.prose > p')].find(x => x.textContent.trim().length > 60 && /^[A-Za-z]/.test(x.textContent.trim()) && !x.closest('.notice, .shared, table') && x.querySelectorAll('strong').length < 3 && !(x.children.length === 1 && x.firstElementChild.tagName === 'EM' && x.textContent.trim() === x.firstElementChild.textContent.trim()));
    if (p) p.classList.add('fx-cap');
    const b = pane.querySelector('.d-kicker .badge');
    const t = b ? ['race', 'class', 'subclass', 'spell', 'adv', 'god', 'notes'].find(k => b.classList.contains(k)) : null;
    pane.style.setProperty('--cap', t ? `var(--${t === 'notes' ? 'accent' : t})` : 'var(--accent)');
  }

  /* ---------- the level-up moment ---------- */
  function levelUp(e, force) {
    if (!on('levelup') && !force) return;
    const d = (e && e.detail) || {};
    document.querySelectorAll('.fx-lvl').forEach(x => x.remove());
    const box = el('div', { class: 'fx-lvl' + (reduced() ? ' still' : ''), role: 'status', 'aria-live': 'polite', onclick: () => box.remove() },
      el('div', { class: 'fx-lvl-card' },
        el('span', { class: 'fx-lvl-orn', 'aria-hidden': 'true', html: '<svg viewBox="0 0 220 220"><circle cx="110" cy="110" r="96" pathLength="1"/><circle cx="110" cy="110" r="86" pathLength="1"/><path d="M110 6v22M110 192v22M6 110h22M192 110h22M37 37l15 15M168 168l15 15M183 37l-15 15M52 168l-15 15" pathLength="1"/></svg>' }),
        el('span', { class: 'fx-lvl-k' }, 'Level'),
        el('span', { class: 'fx-lvl-n' }, String(d.level || '')),
        el('span', { class: 'fx-lvl-who' }, d.name ? `${d.name} grows stronger` : 'Stronger')));
    document.body.append(box);
    setTimeout(() => box.classList.add('out'), 2600); setTimeout(() => box.remove(), 3200);
  }

  /* ---------- the candle's glow follows the pointer ---------- */
  let raf = 0, px = 50, py = 30;
  function onPointer(e) {
    if (!document.body.classList.contains('fx-candlelit')) return;
    px = e.clientX / innerWidth * 100; py = e.clientY / innerHeight * 100;
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; document.body.style.setProperty('--cx', px.toFixed(1) + '%'); document.body.style.setProperty('--cy', py.toFixed(1) + '%'); });
  }

  /* ---------- watching the page: new rolls, new bars, new reading pages ---------- */
  let pending = false;
  function scan() {
    pending = false;
    apply();
    if (on('dice')) {
      document.querySelectorAll('.dc-last[data-roll]').forEach(box => {
        const id = box.getAttribute('data-roll');
        if (seenRolls.has('L' + id)) { if (!box.classList.contains('fx-landed')) { box.classList.add('fx-landed'); const n = box.getAttribute('data-nat'); if (n === '20') box.classList.add('fx-nat20'); if (n === '1') box.classList.add('fx-nat1'); } return; }
        seenRolls.add('L' + id); tumble(box, box.getAttribute('data-nat'));
      });
      document.querySelectorAll('.dc-list').forEach(list => {
        const rows = [...list.querySelectorAll('.dc-row[data-roll]')];
        if (!seededLists.has(list) && !rows.some(r => seenRolls.has('R' + r.getAttribute('data-roll')))) { rows.forEach(r => seenRolls.add('R' + r.getAttribute('data-roll'))); seededLists.add(list); return; }
        seededLists.add(list);
        rows.forEach(r => { const id = 'R' + r.getAttribute('data-roll'); if (seenRolls.has(id)) return; seenRolls.add(id); r.classList.add('fx-new'); const n = r.getAttribute('data-nat'); if (n === '20') r.classList.add('fx-nat20'); if (n === '1') r.classList.add('fx-nat1'); });
      });
    }
    if (on('dice')) {
      // the table screen's dice: rolls already there when the screen opens stay still; each new one tumbles in
      document.querySelectorAll('.ts-rl').forEach(list => {
        const rows = [...list.querySelectorAll(':scope > li[data-roll]')];
        if (!seededLists.has(list) && !rows.some(r => seenRolls.has('T' + r.getAttribute('data-roll')))) { rows.forEach(r => seenRolls.add('T' + r.getAttribute('data-roll'))); seededLists.add(list); return; }
        seededLists.add(list);
        rows.forEach(r => { const id = 'T' + r.getAttribute('data-roll'); if (seenRolls.has(id)) return; seenRolls.add(id); r.classList.add('fx-new'); tumble(r, r.getAttribute('data-nat')); });
      });
    }
    document.querySelectorAll('[data-bar]').forEach(bar => { if (bar.dataset.fxSeen) return; bar.dataset.fxSeen = '1'; drain(bar); });
    document.querySelectorAll('[data-st]').forEach(x => { if (!x.style.getPropertyValue('--st')) x.style.setProperty('--st', sealColour(x.getAttribute('data-st'))); });
    const pane = document.getElementById('detail');
    if (pane && on('caps')) caps(pane);
  }
  function init() {
    apply();
    const mo = new MutationObserver(() => { if (!pending) { pending = true; requestAnimationFrame(scan); } });
    mo.observe(document.body, { childList: true, subtree: true });
    new MutationObserver(apply).observe(document.documentElement, { attributes: true, attributeFilter: ['data-candle', 'data-motion'] });
    window.addEventListener('hb-levelup', levelUp);
    window.addEventListener('pointermove', onPointer, { passive: true });
    load();
    scan();
  }
  return { init, renderList, on };
};
