/* Character history and undo (the character's ⋯ menu → History and undo, and the Undo line on the Play sheet).
   The database keeps every change to a saved sheet and to its live sheet at the table as it was before the change,
   with who made it and when (supabase/setup.sql: character_history and its triggers). A level reached is kept for
   good; otherwise the latest 150 of each kind. history_restore puts a character back as it was before any change, and
   is itself kept, so a restore can be undone too. Only the character's player and the DM can read or restore it. */
window.HandbookHistory = function (H) {
  'use strict';
  const { el, Notes } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const render = () => H.render && H.render();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missing = e => /character_history|history_restore|does not exist|schema cache/i.test(String((e && e.message) || e || ''));

  /* ---------- who: display names ---------- */
  const NAMES = new Map();
  let namesAsked = false;
  function loadNames() {
    if (namesAsked || !sb()) return;
    namesAsked = true;
    sb().from('profiles').select('id, display_name').then(r => { for (const p of (r && r.data) || []) NAMES.set(p.id, p.display_name); render(); }, () => {});
  }
  const whoName = id => { if (!id) return 'someone'; if (user() && id === user().id) return 'you'; loadNames(); return NAMES.get(id) || 'someone'; };

  /* ---------- when ---------- */
  function when(t) {
    const d = new Date(t); if (isNaN(d)) return '';
    const today = new Date(); const same = d.toDateString() === today.toDateString();
    const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    if (same) return 'Today ' + time;
    const y = new Date(today); y.setDate(y.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return 'Yesterday ' + time;
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ' + time;
  }

  /* ---------- what changed, in words ---------- */
  const STL = () => ((H.statuses && H.statuses()) || { statuses: [] }).statuses || [];
  const stName = id => { const s = STL().find(x => x.id === id); return s ? s.name : id; };
  const same = (a, b) => JSON.stringify(a == null ? null : a) === JSON.stringify(b == null ? null : b);
  const n0 = v => (v == null || v === '' ? null : Number(v));
  const arrow = (a, b) => `${a == null || a === '' ? '–' : a} → ${b == null || b === '' ? '–' : b}`;
  const listOf = a => (a.length < 3 ? a.join(' and ') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);

  function playLines(a, b) {
    a = a || {}; b = b || {};
    const out = [];
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => !same(a[k], b[k]));
    for (const k of keys) {
      if (k === 'concCheck' || k === 'max') continue;
      if (k === 'hp') {
        const x = n0(a.hp), y = n0(b.hp);
        if (x != null && y != null) out.push(y < x ? `${x - y} damage (HP ${arrow(x, y)})` : `Healed ${y - x} (HP ${arrow(x, y)})`);
        else out.push(`HP ${arrow(x, y)}`);
      } else if (k === 'temp') out.push(`Temp HP ${arrow(a.temp | 0, b.temp | 0)}`);
      else if (k === 'statuses') {
        const A = a.statuses || {}, B = b.statuses || {};
        for (const id of new Set([...Object.keys(A), ...Object.keys(B)])) {
          const x = A[id] | 0, y = B[id] | 0; if (x === y) continue;
          out.push(!x ? `${stName(id)} added${y > 1 ? ' ×' + y : ''}` : !y ? `${stName(id)} taken off` : `${stName(id)} ${arrow('×' + x, '×' + y)}`);
        }
      } else if (k === 'trackers') {
        const A = Array.isArray(a.trackers) ? a.trackers : [], B = Array.isArray(b.trackers) ? b.trackers : [];
        const byId = new Map(A.map(t => [t.id || t.name, t]));
        const moved = [];
        for (const t of B) {
          const o = byId.get(t.id || t.name);
          if (!o) { out.push(`New use to track: ${t.name}`); continue; }
          byId.delete(t.id || t.name);
          if ((o.used | 0) !== (t.used | 0)) moved.push(`${t.name} ${(t.used | 0) > (o.used | 0) ? 'used' : 'back'} (${Math.max(0, (t.max | 0) - (t.used | 0))} of ${t.max | 0} left)`);
          else if (!same(o, t)) moved.push(`${t.name} changed`);
        }
        for (const o of byId.values()) out.push(`Stopped tracking ${o.name}`);
        if (moved.length > 3) out.push(`Uses: ${moved.length} changed (a rest, or a new day)`); else out.push(...moved);
      } else if (k === 'conc') {
        const x = a.conc && a.conc.name, y = b.conc && b.conc.name;
        out.push(y ? (x ? `Concentration: ${x} → ${y}` : `Started concentrating on ${y}`) : `Stopped concentrating${x ? ' on ' + x : ''}`);
      } else if (k === 'saves') { const s = b.saves || {}; out.push(`Death saves: ${s.pass | 0} passed, ${s.fail | 0} failed`); }
      else if (k === 'notes') out.push('Table notes changed');
      else if (k === 'spellUsed') out.push('Spell uses changed');
      else if (k === 'legend') out.push('Legendary item uses changed');
      else if (k === 'levelTo') out.push(`Level up given (to ${b.levelTo})`);
      else out.push('Other details changed');
    }
    return [...new Set(out)];
  }

  const itemName = x => (x && (x.name || '').trim()) || 'an item';
  function sheetLines(a, b) {
    a = a || {}; b = b || {};
    const out = [];
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => !same(a[k], b[k]) && !['card', 'pin', 'guide', 'v'].includes(k));
    for (const k of keys) {
      if (k === 'name') out.push(`Name ${arrow(a.name, b.name)}`);
      else if (k === 'level') out.push(`Level ${arrow(a.level | 0, b.level | 0)}`);
      else if (k === 'stats' || k === 'adjust') {
        const A = a[k] || {}, B = b[k] || {};
        const ch = Object.keys({ ...A, ...B }).filter(s => !same(A[s], B[s])).map(s => `${s.toUpperCase()} ${arrow(A[s], B[s])}`);
        if (ch.length) out.push((k === 'adjust' ? 'Stat adjustments: ' : '') + ch.join(', '));
      } else if (k === 'items') {
        const A = Array.isArray(a.items) ? a.items : [], B = Array.isArray(b.items) ? b.items : [];
        const bi = new Map(B.map(x => [x.id, x])), ai = new Map(A.map(x => [x.id, x]));
        const added = B.filter(x => !ai.has(x.id)).map(itemName), gone = A.filter(x => !bi.has(x.id)).map(itemName);
        const on = [], off = [], qty = [], other = [];
        for (const x of B) {
          const o = ai.get(x.id); if (!o || same(o, x)) continue;
          if (!!o.on !== !!x.on) (x.on ? on : off).push(itemName(x));
          else if ((o.qty | 0) !== (x.qty | 0)) qty.push(`${itemName(x)} ${arrow(o.qty | 0, x.qty | 0)}`);
          else other.push(itemName(x));
        }
        if (added.length) out.push('Added ' + listOf(added.slice(0, 6)) + (added.length > 6 ? ` and ${added.length - 6} more` : ''));
        if (gone.length) out.push('Removed ' + listOf(gone.slice(0, 6)) + (gone.length > 6 ? ` and ${gone.length - 6} more` : ''));
        if (on.length) out.push('Put on ' + listOf(on));
        if (off.length) out.push('Took off ' + listOf(off));
        if (qty.length) out.push(qty.join(', '));
        if (other.length) out.push('Changed ' + listOf(other.slice(0, 4)));
      } else if (k === 'attacks') out.push('Attacks changed');
      else if (k === 'buys') out.push('SP spent changed');
      else if (k === 'lv') out.push('Level-up choices changed');
      else if (k === 'raceId' || k === 'race2Id' || k === 'half' || k === 'raceFrom' || k === 'formerRaceId' || k === 'formerTrait') out.push('Race changed');
      else if (k === 'classes') out.push('Classes changed');
      else if (k === 'hpRolls' || k === 'hpAdjust') out.push('HP rolls changed');
      else if (k === 'spAdjust') out.push(`SP adjustment ${arrow(a.spAdjust | 0, b.spAdjust | 0)}`);
      else if (k === 'schoolPicks') out.push('Spells picked changed');
      else if (k === 'drawbacks' || k === 'quirks') out.push(k === 'drawbacks' ? 'Drawbacks changed' : 'Quirks changed');
      else if (k === 'notes') out.push('Notes changed');
      else if (k === 'background' || k === 'age') out.push(k === 'age' ? 'Age changed' : 'Background changed');
      else if (k === 'rolls') out.push('Stat rolls changed');
      else if (k === 'unlocked') out.push('Unlocks changed');
      else out.push('Other details changed');
    }
    return [...new Set(out)];
  }
  const linesOf = (kind, before, after) => (kind === 'play' ? playLines(before, after) : sheetLines(before, after));

  /* ---------- the history of one character ---------- */
  const HIST = new Map();   // `${id}|${kind}` → { rows, busy, err, at }
  const LIMIT = 60;
  async function load(id, kind, force) {
    const key = id + '|' + kind;
    const S = HIST.get(key) || { rows: null, busy: false, err: '', at: 0 };
    HIST.set(key, S);
    if (S.busy || (S.rows && !force)) return;
    S.busy = true;
    const r = await sb().from('character_history').select('id, kind, level, keep, note, by_user, at, data').eq('character_id', id).eq('kind', kind).order('id', { ascending: false }).limit(LIMIT);
    S.busy = false; S.at = Date.now();
    if (r.error) { S.err = missing(r.error) ? 'missing' : friendly(r.error); S.rows = []; }
    else { S.err = ''; S.rows = r.data || []; }
    render();
  }
  // levels kept for good (the sheet as it was at the end of each level)
  const KEPT = new Map();
  async function loadKept(id, force) {
    if (KEPT.has(id) && !force) return;
    KEPT.set(id, null);
    const r = await sb().from('character_history').select('id, level, at, by_user, data').eq('character_id', id).eq('kind', 'sheet').eq('keep', true).order('id', { ascending: false }).limit(60);
    KEPT.set(id, r.error ? [] : r.data || []);
    render();
  }

  let ask = null, busy = false, msg = '', msgOk = false;
  async function restore(row, after) {
    if (busy) return;
    busy = true; msg = ''; render();
    const r = await sb().rpc('history_restore', { hid: row.id });
    busy = false; ask = null;
    if (r.error) { msg = missing(r.error) ? 'Run the latest supabase/setup.sql first: it adds the character history.' : friendly(r.error); msgOk = false; render(); return; }
    msg = `Put back as it was at ${when(row.at)}. That is in the history too, so it can be undone.`; msgOk = true;
    const id = r.data && r.data.character_id;
    for (const k of [...HIST.keys()]) if (k.startsWith(id + '|')) HIST.delete(k);
    KEPT.delete(id); LAST.delete(id);
    if (row.kind === 'play') { if (H.Play && H.Play.load) H.Play.load([id]); }
    if (after) await after(row);
    render();
  }

  // { id, current: { play, sheet }, canEdit, back, onRestored }
  let tab = 'play';
  function view(o) {
    const id = o.id;
    if (!id) return el('p', { class: 'd-note' }, 'Save the character first: its history starts with its first save.');
    const kind = tab === 'levels' ? 'sheet' : tab;
    const S = HIST.get(id + '|' + kind);
    if (tab !== 'levels' && (!S || (!S.rows && !S.busy))) load(id, kind);
    if (tab === 'levels' && !KEPT.has(id)) loadKept(id);
    const tabBtn = (k, t) => el('button', { type: 'button', class: 'cc-seg-b', role: 'tab', 'aria-selected': String(tab === k), onclick: () => { tab = k; ask = null; msg = ''; render(); } }, t);
    let body;
    if (tab === 'levels') {
      const K = KEPT.get(id);
      body = K == null ? el('p', { class: 'bs-fine' }, 'Opening…') : !K.length ? el('p', { class: 'd-note' }, 'Each time the character goes up a level, the sheet as it was is kept here for good. Nothing yet.')
        : el('ol', { class: 'hx-list' }, ...K.map(row => entry(row, [`The sheet at level ${row.level == null ? '?' : row.level}, just before it went up`], o)));
    } else if (!S || !S.rows) body = el('p', { class: 'bs-fine' }, 'Opening the history…');
    else if (S.err === 'missing') body = el('p', { class: 'notice' }, 'Run the latest supabase/setup.sql in Supabase first: it adds the character history.');
    else if (S.err) body = el('p', { class: 'notice' }, S.err);
    else if (!S.rows.length) body = el('p', { class: 'd-note' }, kind === 'play' ? 'Nothing changed at the table yet. Damage, healing, conditions, uses and the rest show here as they happen.' : 'No changes to the sheet since this history began. Each save shows here.');
    else {
      const cur = kind === 'play' ? o.current.play : o.current.sheet;
      body = el('ol', { class: 'hx-list' }, ...S.rows.map((row, i) => {
        const after = i === 0 ? cur : S.rows[i - 1].data;
        const L = linesOf(kind, row.data, after);
        return entry(row, L.length ? L : ['No visible change'], o, i);
      }));
    }
    return el('section', { class: 'hx', 'aria-label': 'History and undo' },
      el('div', { class: 'hx-head' },
        o.back ? el('button', { type: 'button', class: 'mini', onclick: o.back }, '← Back') : null,
        el('h2', { class: 'cc-h2' }, 'History and undo')),
      el('p', { class: 'd-note' }, 'Every change, newest first, with who made it. ', o.canEdit ? 'Undo puts the character back as it was before a change (and before every change after it). An undo is kept here too, so it can be undone.' : 'Only the character’s player and the DM can undo.'),
      el('div', { class: 'cc-seg hx-tabs', role: 'tablist', 'aria-label': 'Which history' }, tabBtn('play', 'At the table'), tabBtn('sheet', 'The sheet'), tabBtn('levels', 'Levels kept')),
      msg ? el('p', { class: 'notes-msg' + (msgOk ? ' ok' : ''), role: 'status' }, msg) : null,
      body,
      S && S.rows && S.rows.length >= LIMIT && tab !== 'levels' ? el('p', { class: 'bs-fine' }, `The latest ${LIMIT} are shown. Older ones are kept up to 150, and every level for good.`) : null);
  }
  function entry(row, lines, o, i) {
    const isAsk = ask === row.id;
    return el('li', { class: 'hx-row' + (row.note ? ' undo' : '') + (row.keep ? ' kept' : '') },
      el('div', { class: 'hx-when' }, el('span', { class: 'k' }, when(row.at)), el('span', { class: 'who' }, 'by ' + whoName(row.by_user))),
      el('div', { class: 'hx-what' },
        row.note ? el('span', { class: 'hx-tag' }, 'Undo') : null,
        el('ul', {}, ...lines.slice(0, 8).map(t => el('li', {}, t)))),
      o.canEdit ? el('div', { class: 'hx-act' },
        isAsk ? [el('span', { class: 'bs-fine' }, i ? `Undo this and the ${i} change${i === 1 ? '' : 's'} after it?` : 'Undo this?'),
          el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => restore(row, o.onRestored) }, busy ? 'Undoing…' : 'Yes, undo'),
          el('button', { type: 'button', class: 'mini', onclick: () => { ask = null; render(); } }, 'Keep')]
          : el('button', { type: 'button', class: 'btn small', 'aria-label': 'Undo back to before this change, ' + when(row.at), onclick: () => { ask = row.id; msg = ''; render(); } }, row.keep && tab === 'levels' ? 'Go back to this' : 'Undo to here')) : null);
  }

  /* ---------- the Play sheet's Undo line: the latest change at the table ---------- */
  const LAST = new Map();   // id → { row, sig, busy, at }
  function undoLine(id, canEdit) {
    if (!id || !canEdit || !sb() || !user()) return null;
    const live = H.Play && H.Play.get ? H.Play.get(id) : null;
    const sig = JSON.stringify(live || null);
    const S = LAST.get(id) || { row: undefined, sig: '', busy: false };
    LAST.set(id, S);
    if (S.sig !== sig && !S.busy) {
      S.sig = sig; S.busy = true;
      setTimeout(() => sb().from('character_history').select('id, kind, note, by_user, at, data').eq('character_id', id).eq('kind', 'play').order('id', { ascending: false }).limit(1)
        .then(r => { S.busy = false; const row = r.error ? null : (r.data || [])[0] || null; const was = S.row; S.row = row; if (!was || !row || was.id !== row.id) render(); }, () => { S.busy = false; }), 500);
    }
    const row = S.row;
    if (!row || Date.now() - Date.parse(row.at) > 6 * 3600000) return null;   // only tonight's slips
    const L = playLines(row.data, live || {});
    if (!L.length) return null;
    const mine = user() && row.by_user === user().id;
    const admin = H.isAdmin ? H.isAdmin() : false;
    return el('div', { class: 'hx-undo', role: 'status' },
      el('span', { class: 'k' }, 'Last change'),
      el('span', { class: 'v' }, L.slice(0, 2).join('; '), el('span', { class: 'bs-fine' }, ` · ${when(row.at)}, by ${whoName(row.by_user)}`)),
      mine || admin ? el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: () => restore(row) }, busy ? 'Undoing…' : 'Undo') : null);
  }

  return { view, undoLine, playLines, sheetLines };
};
