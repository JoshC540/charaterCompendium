/* The DM screen (DM → Run → DM screen): the rules you reach for mid-session on one page. How rolls work and how hard
   to make them, the odds, money and a coin converter, the quick rules (initiative, cover, light, travel, resting,
   Renown) and the status effects from the handbook's own text, your pinned roll tables and a note. It's kept in
   dm_store (key "dmscreen"), which only the DM can read.
   Also here: rolling a table from anywhere. Alt+T (or the Roll a table button, or the search box in the new layout)
   opens a small roller over any page with your roll tables, pinned ones first. */
window.HandbookDMScreen = function (H) {
  'use strict';
  const { el, Notes } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const render = () => H.render && H.render();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const RT = () => H.tables && H.tables();
  const KEY = 'dmscreen';

  /* ---------- what's kept: pinned tables and a note ---------- */
  let store = null, busy = false, msg = '', saveT = 0;
  async function load() {
    if (busy || !sb() || !admin()) return;
    busy = true;
    const r = await sb().from('dm_store').select('data').eq('key', KEY).maybeSingle();
    busy = false;
    const d = (!r.error && r.data && r.data.data) || {};
    store = { pins: Array.isArray(d.pins) ? d.pins.filter(x => typeof x === 'string').slice(0, 24) : [], notes: typeof d.notes === 'string' ? d.notes : '' };
    if (r.error) msg = /dm_store|does not exist|schema cache/i.test(String(r.error.message || r.error)) ? 'Run the latest supabase/setup.sql in Supabase first.' : friendly(r.error);
    render();
  }
  function save(now) {
    clearTimeout(saveT);
    saveT = setTimeout(async () => {
      const r = await sb().from('dm_store').upsert({ key: KEY, data: store });
      if (r.error) { msg = friendly(r.error); render(); }
    }, now ? 0 : 600);
  }

  /* ---------- rolls ---------- */
  // how hard a roll is: a bonus or penalty on the d20 (the core rules' +X and −X), never a new number to beat
  const HOW_HARD = [['Very easy', 6], ['Easy', 4], ['Fairly easy', 2], ['Normal', 0], ['Hard', -2], ['Very hard', -4], ['Nearly impossible', -6]];
  const chance = n => Math.max(1, Math.min(19, 21 - n)) / 20;
  const pct = p => `${Math.round(p * 100)}%`;
  let need = 10, mod = 0;
  function rollsPanel() {
    return panel('Rolls', 'dms-rolls',
      el('p', {}, 'Roll a d20 and get your number or more: a stat for checks and saves, Melee, Ranged or Casting plus the target’s Defence for attacks, Dodge or Disengage for those. A natural 20 always passes and a natural 1 always fails. Lower stats are better.'),
      el('h3', { class: 'pl-h' }, 'How hard (a suggestion)'),
      el('p', { class: 'bs-fine' }, 'There are no set difficulties: a hard job gives the roll a penalty, an easy one a bonus, and the roll is still against their own stat.'),
      el('table', { class: 'dms-tbl' }, el('tbody', {}, ...HOW_HARD.map(([t, v]) => el('tr', { class: v === (mod | 0) ? 'on' : '' },
        el('th', { scope: 'row' }, t), el('td', {}, v > 0 ? `+${v} to the roll` : v < 0 ? `−${-v} to the roll` : 'no change'),
        el('td', {}, el('button', { type: 'button', class: 'mini', 'aria-pressed': String(v === (mod | 0)), onclick: () => { mod = v; render(); } }, 'Use')))))),
      el('h3', { class: 'pl-h' }, 'The odds'),
      el('div', { class: 'dms-odds' },
        el('label', {}, el('span', { class: 'k' }, 'Their number'), el('input', { type: 'number', min: '1', max: '30', value: String(need), oninput: e => { need = parseInt(e.target.value, 10) || 10; const o = document.querySelector('.dms-oddsout'); if (o) o.replaceWith(oddsOut()); } })),
        el('span', { class: 'bs-fine' }, mod ? ` with ${mod > 0 ? '+' : '−'}${Math.abs(mod)}` : ''),
        oddsOut()),
      el('details', {}, el('summary', {}, 'The whole table'),
        el('table', { class: 'dms-tbl' }, el('thead', {}, el('tr', {}, el('th', {}, 'Need'), el('th', {}, 'Normal'), el('th', {}, 'Advantage'), el('th', {}, 'Disadvantage'))),
          el('tbody', {}, ...Array.from({ length: 19 }, (_, i) => i + 2).map(k => { const q = chance(k); return el('tr', {}, el('th', { scope: 'row' }, `${k}+`), el('td', {}, pct(q)), el('td', {}, pct(1 - (1 - q) * (1 - q))), el('td', {}, pct(q * q))); })))));
    function oddsOut() {
      const k = Math.max(1, Math.min(30, (need | 0) - (mod | 0))), q = chance(k);
      return el('p', { class: 'dms-oddsout', role: 'status' }, `Needs ${k} or more on the die: ${pct(q)}, ${pct(1 - (1 - q) * (1 - q))} with advantage, ${pct(q * q)} with disadvantage.`);
    }
  }

  /* ---------- money ---------- */
  let denoms = null, coinIn = '', split = '';
  function loadDenoms() {
    if (denoms) return;
    denoms = [];
    Promise.resolve(window.hbItems ? window.hbItems() : fetch('content/items.json').then(r => r.json())).then(j => { denoms = (j && j.denoms) || []; render(); }).catch(() => { denoms = []; });
  }
  const DEF_DEN = [{ k: 'pp', v: 1000000 }, { k: 'gp', v: 10000 }, { k: 'sp', v: 100 }, { k: 'cp', v: 1 }];
  const dens = () => (denoms && denoms.length ? denoms : DEF_DEN).slice().sort((a, b) => b.v - a.v);
  function parseCoin(t) {
    const s = String(t || '').toLowerCase().trim();
    if (!s) return null;
    let cp = 0, any = false;
    const re = /(\d+(?:[.,]\d+)?)\s*([a-z]{2})?/g; let m;
    while ((m = re.exec(s))) { const d = dens().find(x => x.k === (m[2] || 'gp')); if (!d) continue; cp += Math.round(parseFloat(m[1].replace(',', '.')) * d.v); any = true; }
    return any ? cp : null;
  }
  const coinText = cp => { cp = Math.round(cp); const out = []; for (const d of dens()) { const n = Math.floor(cp / d.v); if (n) { out.push(`${n.toLocaleString('en-GB')} ${d.k}`); cp -= n * d.v; } } return out.join(' ') || '0 cp'; };
  function moneyPanel() {
    loadDenoms();
    const D = dens();
    const steps = D.slice(0, -1).map((d, i) => `${(d.v / D[i + 1].v).toLocaleString('en-GB')} ${D[i + 1].k} = 1 ${d.k}`).reverse();
    const cp = parseCoin(coinIn), n = Math.max(0, parseInt(split, 10) || 0);
    return panel('Money', 'dms-money',
      el('p', { class: 'dms-big' }, steps.join(' · ')),
      el('div', { class: 'dms-conv' },
        el('label', {}, el('span', { class: 'k' }, 'An amount'), el('input', { type: 'text', value: coinIn, placeholder: '12 gp 5 sp', oninput: e => { coinIn = e.target.value; paintConv(); } })),
        el('label', {}, el('span', { class: 'k' }, 'Split between'), el('input', { type: 'number', min: '0', max: '20', value: split, placeholder: 'heroes', oninput: e => { split = e.target.value; paintConv(); } })),
        convOut(cp, n)));
    function paintConv() { const o = document.querySelector('.dms-convout'); if (o) o.replaceWith(convOut(parseCoin(coinIn), Math.max(0, parseInt(split, 10) || 0))); }
    function convOut(v, k) {
      if (v == null) return el('p', { class: 'dms-convout bs-fine' }, 'Type coin like 12 gp 5 sp, or a plain number for gold.');
      return el('div', { class: 'dms-convout', role: 'status' },
        el('p', {}, `${coinText(v)} = ${v.toLocaleString('en-GB')} cp`),
        el('p', { class: 'bs-fine' }, dens().filter(d => d.v > 1).map(d => `${(v / d.v).toLocaleString('en-GB', { maximumFractionDigits: 2 })} ${d.k}`).join(' · ')),
        k > 1 ? el('p', {}, `Each of ${k}: ${coinText(Math.floor(v / k))}${v % k ? ` (${coinText(v % k)} left over)` : ''}`) : null);
    }
  }

  /* ---------- pinned tables ---------- */
  let pinPick = '', last = {};
  function tablesPanel() {
    const R = RT(); const list = R ? R.list() : null;
    if (!R) return null;
    if (list === null) return panel('Quick tables', 'dms-tables', el('p', { class: 'bs-fine' }, 'Opening your roll tables…'));
    const pinned = store.pins.map(id => list.find(t => t.id === id)).filter(Boolean);
    const rest = list.filter(t => !store.pins.includes(t.id));
    const doRoll = t => { const h = R.roll(t); last[t.id] = h; render(); };
    return panel('Quick tables', 'dms-tables',
      !list.length ? el('p', { class: 'bs-fine' }, 'No roll tables yet. ', el('a', { href: '#tab=tables' }, 'Make some or add the d100 tables'), '.') : null,
      pinned.length ? el('ul', { class: 'dms-pins' }, ...pinned.map(t => el('li', {},
        el('div', { class: 'dms-pinrow' },
          el('button', { type: 'button', class: 'btn small primary', onclick: () => doRoll(t) }, 'Roll'),
          el('strong', {}, t.name),
          el('button', { type: 'button', class: 'mini', 'aria-label': `Unpin ${t.name}`, onclick: () => { store.pins = store.pins.filter(x => x !== t.id); save(true); render(); } }, 'Unpin')),
        last[t.id] ? el('p', { class: 'rt-res', role: 'status' }, R.resText(last[t.id])) : null)))
        : list.length ? el('p', { class: 'bs-fine' }, 'Pin the tables you roll most and they sit here.') : null,
      rest.length && store.pins.length < 24 ? el('div', { class: 'cc-row' },
        el('select', { class: 'select', 'aria-label': 'Table to pin', onchange: e => { pinPick = e.target.value; } },
          el('option', { value: '' }, 'Pin a table…'), ...rest.map(t => el('option', { value: t.id, selected: t.id === pinPick }, (t.folder ? t.folder + ': ' : '') + t.name))),
        el('button', { type: 'button', class: 'btn small', onclick: () => { if (!pinPick) return; store.pins.push(pinPick); pinPick = ''; save(true); render(); } }, 'Pin this table')) : null,
      el('p', { class: 'bs-fine' }, 'Alt+T rolls any table from any page.'));
  }

  const panel = (title, cls, ...kids) => el('section', { class: 'dms-panel framed ' + cls, 'aria-label': title }, el('h2', { class: 'section-head' }, title), ...kids);

  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'DM screen · Player’s Handbook';
    if (!ctx.gate(box, 'DM screen', 'The DM’s rules at a glance. Sign in first.')) return;
    if (!admin()) { box.replaceChildren(el('div', { class: 'empty' }, 'The DM screen is the DM’s.')); return; }
    if (!store) { load(); box.replaceChildren(el('div', { class: 'empty' }, 'Opening the DM screen…')); return; }
    const RC = H.refcard && H.refcard();
    const parts = RC && RC.dmParts ? RC.dmParts() : [];
    const sts = RC && RC.statusHtml ? RC.statusHtml() : '';
    box.replaceChildren(el('div', { class: 'tb-list dms' },
      el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'DM screen'),
        RC ? el('button', { type: 'button', class: 'btn small', onclick: () => { if (!RC.open('dm')) { msg = 'Your browser blocked the new tab. Allow pop-ups for this site.'; render(); } } }, 'Print it') : null),
      el('p', { class: 'd-note' }, 'The rules you reach for mid-session, from the handbook’s own text, with your money, odds and pinned tables. Only you see this page.'),
      msg ? el('p', { class: 'notes-msg', role: 'status' }, msg) : null,
      el('div', { class: 'dms-grid' },
        rollsPanel(), moneyPanel(), tablesPanel(),
        panel('Your notes', 'dms-notes', el('textarea', { rows: '8', maxlength: '20000', placeholder: 'House rulings, names you keep forgetting, what each faction wants…', 'aria-label': 'Your notes on the DM screen', oninput: e => { store.notes = e.target.value; save(); } }, store.notes))),
      parts.length ? el('section', { class: 'dms-rules' }, el('h2', { class: 'section-head' }, 'Quick rules'),
        el('div', { class: 'dms-rgrid' }, ...parts.map(p => el('details', { class: 'dms-rule framed' }, el('summary', {}, p.title), el('div', { class: 'dms-rbody prose', html: p.html }))))) : null,
      sts ? el('details', { class: 'dms-rule dms-sts framed' }, el('summary', {}, 'Status effects'), el('div', { class: 'dms-rbody prose', html: sts.replace(/<h2>[^<]*<\/h2>/, '') })) : null));
  }

  /* ---------- rolling a table from anywhere ---------- */
  let pop = null, popQ = '', popRes = null;
  function closePop() { if (pop) { pop.remove(); pop = null; } document.removeEventListener('keydown', popKeys, true); }
  function popKeys(e) { if (e.key === 'Escape') { e.preventDefault(); closePop(); } }
  function openRoller(rollId) {
    if (!admin()) return;
    const R = RT(); if (!R) return;
    if (!store) load();
    const list = R.list();
    if (!pop) {
      pop = el('div', { class: 'dms-pop', role: 'dialog', 'aria-modal': 'false', 'aria-label': 'Roll a table' });
      document.body.append(pop);
      document.addEventListener('keydown', popKeys, true);
    }
    if (rollId && list) { const t = list.find(x => x.id === rollId); if (t) popRes = { t: t.name, h: R.roll(t) }; }
    paintPop();
    const i = pop.querySelector('input'); if (i && !rollId) i.focus();
  }
  function paintPop() {
    if (!pop) return;
    const R = RT(); const list = R ? R.list() : null;
    const pins = store ? store.pins : [];
    const q = popQ.trim().toLowerCase();
    const shown = (list || []).filter(t => !q || (t.name + ' ' + (t.folder || '')).toLowerCase().includes(q))
      .sort((a, b) => (pins.includes(b.id) - pins.includes(a.id)) || a.name.localeCompare(b.name)).slice(0, 12);
    pop.replaceChildren(
      el('div', { class: 'dms-pophead' }, el('strong', {}, 'Roll a table'), el('button', { type: 'button', class: 'mini', 'aria-label': 'Close', onclick: closePop }, '×')),
      el('input', { type: 'search', class: 'dms-popq', placeholder: 'Find a table', value: popQ, 'aria-label': 'Find a table', oninput: e => { popQ = e.target.value; paintPop(); const i = pop.querySelector('input'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } },
        onkeydown: e => { if (e.key === 'Enter' && shown[0]) { popRes = { t: shown[0].name, h: R.roll(shown[0]) }; paintPop(); } } }),
      popRes ? el('p', { class: 'rt-res', role: 'status' }, el('span', { class: 'bs-fine' }, popRes.t + ': '), R.resText(popRes.h)) : null,
      list === null ? el('p', { class: 'bs-fine' }, 'Opening your tables…') : !list.length ? el('p', { class: 'bs-fine' }, 'No roll tables yet. ', el('a', { href: '#tab=tables', onclick: closePop }, 'Make some'), '.') : null,
      shown.length ? el('ul', { class: 'dms-poplist' }, ...shown.map(t => el('li', {}, el('button', { type: 'button', class: 'linkbtn', onclick: () => { popRes = { t: t.name, h: R.roll(t) }; paintPop(); } },
        pins.includes(t.id) ? el('span', { class: 'dms-pin', 'aria-label': 'Pinned' }, '•') : null, t.name), t.folder ? el('span', { class: 'bs-fine' }, ' ' + t.folder) : null))) : null,
      el('p', { class: 'bs-fine' }, 'Alt+T opens this anywhere. Enter rolls the first table.'));
  }
  // the tables load in the background: redraw the roller once they arrive
  const redrawPop = () => { if (pop) paintPop(); };
  document.addEventListener('keydown', e => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 't' || e.key === 'T' || e.code === 'KeyT') && admin()) { e.preventDefault(); if (pop) closePop(); else openRoller(); }
  });
  // a small button in the corner on wide screens, for the DM; the roller redraws when the tables arrive
  let fab = null;
  function afterRender() {
    const want = admin() && !!RT();
    if (want && !fab) { fab = el('button', { type: 'button', class: 'dms-fab', title: 'Roll one of your tables (Alt+T)', onclick: () => { if (pop) closePop(); else openRoller(); } }, 'Roll a table'); document.body.append(fab); }
    if (!want && fab) { fab.remove(); fab = null; if (pop) closePop(); }
    redrawPop();
  }
  // the new layout's search box: "roll weather" (or a table's name) rolls it
  function uxActions(q) {
    if (!admin() || !RT()) return [];
    const list = RT().list() || [];
    const t = String(q || '').trim().toLowerCase().replace(/^roll\s+(on\s+)?/, '');
    if (!t) return [];
    return list.filter(x => x.name.toLowerCase().includes(t)).slice(0, 5).map(x => ({ k: 'action', key: 'rt:' + x.id, label: `Roll on ${x.name}`, sub: 'Your roll table', words: `roll table random ${x.name} ${x.folder || ''}`, run: () => openRoller(x.id) }));
  }

  return { page, openRoller, afterRender, uxActions, parseCoin, coinText };
};
