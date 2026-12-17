/* Your own roll tables (DM only): rumours, weather, encounters by region, tavern events, anything. A table is a list
   of lines, one per row; "3x " in front of a line makes it three times as likely. A line can roll on another table
   with [[Table name]] and roll dice with {2d6} or {1d4+1}. Roll from the Roll tables page (DM → Roll tables) or the
   Session screen's card; the last rolls are kept for this visit. Table roll_tables in supabase/setup.sql. */
window.HandbookRollTables = function (H) {
  'use strict';
  const { el, Notes } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const render = () => H.render && H.render();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missingErr = e => /roll_tables|does not exist|schema cache/i.test(String((e && e.message) || e || ''));
  const SETUP = 'Run the latest supabase/setup.sql in Supabase first: it adds roll tables.';

  let rows = null, busy = false, err = '', msg = '', edit = null, pick = '', hist = [], quick = '';
  async function load(force) {
    if (!sb() || !admin() || (busy && !force)) return;
    busy = true;
    const r = await sb().from('roll_tables').select('*').order('folder', { ascending: true }).order('name', { ascending: true });
    busy = false;
    if (r.error) { err = missingErr(r.error) ? SETUP : friendly(r.error); rows = []; render(); return; }
    err = ''; rows = r.data || []; render();
  }

  /* ---------- rolling ---------- */
  const die = n => 1 + Math.floor(Math.random() * n);
  function dice(expr) {
    const m = String(expr).replace(/\s/g, '').match(/^(\d{0,2})d(\d{1,3})([+-]\d{1,3})?$/i);
    if (!m) return null;
    const n = Math.min(40, Math.max(1, parseInt(m[1] || '1', 10))), s = Math.max(1, parseInt(m[2], 10));
    let t = 0; for (let i = 0; i < n; i++) t += die(s);
    return t + (m[3] ? parseInt(m[3], 10) : 0);
  }
  // a stored row: { w, t }, or for a dice table { w, t, lo, hi } (a line like "01–05 a dead rat": rolls 1 to 5 on a d100)
  const RANGE = /^(\d{1,3})\s*[-–—]\s*(\d{1,3})[.:)]?\s+(.+)$/, ONE = /^(\d{1,3})[.:)]?\s+(.+)$/;
  const num = (v, top) => { const n = parseInt(v, 10); return n === 0 && top ? 100 : n; };
  function parseLines(text) {
    const ls = String(text || '').split('\n').map(l => l.trim()).filter(Boolean).slice(0, 500);
    // a dice table: every line starts with a number or a range like 01–05, and at least one is a range
    const dice = ls.length > 1 && ls.some(l => RANGE.test(l)) && ls.every(l => RANGE.test(l) || ONE.test(l));
    if (dice) {
      let prevHi = 0;
      return ls.map(l => {
        const m = l.match(RANGE), o = m ? null : l.match(ONE);
        let lo = num(m ? m[1] : o[1], false), hi = m ? num(m[2], true) : lo;
        if (lo === 0) lo = prevHi + 1;
        if (hi < lo) hi = lo;
        prevHi = hi;
        return { w: Math.max(1, hi - lo + 1), t: (m ? m[3] : o[2]).slice(0, 600), lo, hi };
      });
    }
    return ls.map(l => {
      const m = l.match(/^(\d{1,3})\s*x\s+(.*)$/i);
      return m ? { w: Math.max(1, Math.min(999, parseInt(m[1], 10))), t: m[2].slice(0, 600) } : { w: 1, t: l.slice(0, 600) };
    });
  }
  // the die a dice table rolls (d100 for 01–00), or 0 for a plain one
  const dieOf = tbl => { const rs = (tbl.rows || []).filter(r => r && r.t); return rs.length && rs.every(r => r.lo > 0 && r.hi >= r.lo) ? Math.max(...rs.map(r => r.hi)) : 0; };
  const pad = (n, top) => top >= 100 ? (n === 100 ? '00' : String(n).padStart(2, '0')) : String(n);
  const linesText = rs => { const top = Math.max(0, ...(rs || []).map(r => r.hi || 0)); return (rs || []).map(r => r.lo > 0 ? `${pad(r.lo, top)}${r.hi > r.lo ? '–' + pad(r.hi, top) : ''} ${r.t}` : (r.w > 1 ? `${r.w}x ` : '') + r.t).join('\n'); };
  const byName = n => (rows || []).find(x => x.name.trim().toLowerCase() === String(n).trim().toLowerCase());
  function rollOn(tbl, depth, path) {
    const rs = (tbl.rows || []).filter(r => r && r.t);
    if (!rs.length) return { text: '(an empty table)', path };
    const N = dieOf(tbl);
    let row = rs[0], face = null;
    if (N) { face = die(N); row = rs.find(r => face >= r.lo && face <= r.hi) || null; if (!row) return { text: `${face}: nothing on that number`, path, face, die: N }; }
    else {
      const total = rs.reduce((a, r) => a + (r.w || 1), 0);
      let k = Math.random() * total;
      for (const r of rs) { k -= r.w || 1; if (k < 0) { row = r; break; } }
    }
    let text = String(row.t);
    text = text.replace(/\{([^}]{1,20})\}/g, (m, e) => { const v = dice(e); return v == null ? m : String(v); });
    text = text.replace(/\[\[([^\]]{1,80})\]\]/g, (m, n) => {
      const t2 = byName(n);
      if (!t2 || depth >= 5 || path.includes(t2.id)) return n;
      return rollOn(t2, depth + 1, [...path, t2.id]).text;
    });
    return { text, path, face, die: N };
  }
  function roll(tbl) {
    const r = rollOn(tbl, 0, [tbl.id]);
    hist = [{ table: tbl.name, text: r.text, face: r.face, die: r.die, at: Date.now() }, ...hist].slice(0, 12);
    render();
    return hist[0];
  }

  /* ---------- starter tables (generic, nothing from the campaign) ---------- */
  const STARTERS = [
    { name: 'Weather', folder: 'Travel', rows: '4x Clear and mild\n3x Overcast, a cold wind\n2x Light rain all day\nHeavy rain: travel takes half as long again\nFog until midday\nA storm rolls in by evening\nHot and still: rest more often\n[[Weather]], then it turns at dusk' },
    { name: 'Tavern event', folder: 'Towns', rows: '2x A bard asks for requests and is terrible at all of them\nTwo regulars start an arm-wrestling contest; {1d6} silver changes hands\nA stranger pays for the party\'s drinks and won\'t say why\nThe cook storms out; the food gets worse\nA card game at the back needs one more player\nSomeone is sure they\'ve seen one of you before\nA fight breaks out over a spilled drink\nThe innkeeper hears [[Rumour]]' },
    { name: 'Rumour', folder: 'Towns', rows: 'the old mill has lights in it at night\na caravan is {1d4} days late\nthe magistrate is selling pardons\nwolves have been seen inside the walls\na noble is quietly hiring guards\nsomeone found a strange coin in a fish\nthe temple bells rang on their own last week\nthe ferryman won\'t cross after dark any more' },
    { name: 'Road encounter', folder: 'Travel', rows: '3x Nothing but the road\n2x Merchants heading the other way, happy to trade\nA broken-down cart and a worried family\nPilgrims who ask the party to walk with them\nTracks across the road: something big, recent\nA toll gate that wasn\'t here last month\nBandits, {1d4+2} of them, who would rather talk than fight\nA lost child from a farm {1d3} miles back' },
  ];
  async function addStarters() {
    busy = true; render();
    const have = new Set((rows || []).map(x => x.name.toLowerCase()));
    const add = STARTERS.filter(s => !have.has(s.name.toLowerCase())).map(s => ({ name: s.name, folder: s.folder, rows: parseLines(s.rows), note: '' }));
    const r = add.length ? await sb().from('roll_tables').insert(add) : { error: null };
    busy = false; msg = r.error ? (missingErr(r.error) ? SETUP : friendly(r.error)) : add.length ? `Added ${add.length} starter table${add.length === 1 ? '' : 's'}. Change them as you like.` : 'You have them already.';
    await load(true);
  }
  // a dozen d100 tables from content/d100.json (generic, nothing from the campaign); the ones you have by name are skipped
  async function addD100() {
    busy = true; render();
    let J = null;
    try { J = await fetch('content/d100.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null); } catch (e) { J = null; }
    if (!J || !Array.isArray(J.tables)) { busy = false; msg = 'Couldn’t open content/d100.json.'; render(); return; }
    const have = new Set((rows || []).map(x => x.name.toLowerCase()));
    const add = J.tables.filter(s => s && s.name && !have.has(s.name.toLowerCase())).map(s => ({ name: s.name.slice(0, 80), folder: (s.folder || '').slice(0, 60), rows: parseLines(s.text), note: (s.note || '').slice(0, 1000) }));
    const r = add.length ? await sb().from('roll_tables').insert(add) : { error: null };
    busy = false; msg = r.error ? (missingErr(r.error) ? SETUP : friendly(r.error)) : add.length ? `Added ${add.length} d100 table${add.length === 1 ? '' : 's'}. Change them as you like.` : 'You have them already.';
    await load(true);
  }
  async function save() {
    const E = edit; if (!E) return;
    if (!E.name.trim()) { msg = 'Give the table a name.'; render(); return; }
    const row = { name: E.name.trim().slice(0, 80), folder: E.folder.trim().slice(0, 60), rows: parseLines(E.text), note: E.note.trim().slice(0, 1000) };
    busy = true; render();
    const r = E.id ? await sb().from('roll_tables').update(row).eq('id', E.id).select('id').single() : await sb().from('roll_tables').insert(row).select('id').single();
    busy = false;
    if (r.error) { msg = missingErr(r.error) ? SETUP : friendly(r.error); render(); return; }
    msg = 'Saved.'; pick = r.data.id; edit = null; await load(true);
  }
  async function del(t) {
    busy = true; render();
    const r = await sb().from('roll_tables').delete().eq('id', t.id);
    busy = false; msg = r.error ? friendly(r.error) : `Deleted ${t.name}.`; if (!r.error) { pick = ''; edit = null; }
    await load(true);
  }

  const resText = h => (h.die ? `d${h.die} → ${h.face}: ` : '') + h.text;
  const histView = () => hist.length ? el('ol', { class: 'rt-hist', 'aria-label': 'Rolled this visit' }, ...hist.map(h => el('li', {}, el('span', { class: 'bs-fine' }, h.table + ': '), resText(h)))) : null;

  /* ---------- the page ---------- */
  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Roll tables · Player’s Handbook';
    if (!admin()) { box.replaceChildren(el('div', { class: 'empty' }, 'Roll tables are the DM’s.')); return; }
    if (rows === null) { load(); box.replaceChildren(el('div', { class: 'empty' }, 'Opening your tables…')); return; }
    const folders = [...new Set(rows.map(x => x.folder || ''))];
    const E = edit;
    const editor = E ? el('section', { class: 'rt-edit framed', 'aria-label': E.id ? 'Change the table' : 'New table' },
      el('h2', { class: 'section-head' }, E.id ? `Change ${E.name || 'the table'}` : 'A new table'),
      el('div', { class: 'tb-form' },
        el('label', {}, el('span', { class: 'k' }, 'Name'), el('input', { type: 'text', maxlength: '80', value: E.name, placeholder: 'Rumours in Pheronhal', oninput: e => { E.name = e.target.value; } })),
        el('label', {}, el('span', { class: 'k' }, 'Folder (optional)'), el('input', { type: 'text', maxlength: '60', value: E.folder, placeholder: 'Towns', oninput: e => { E.folder = e.target.value; } })),
        el('label', { class: 'wide' }, el('span', { class: 'k' }, 'One row per line'), el('textarea', { rows: '10', class: 'rt-text', oninput: e => { E.text = e.target.value; } }, E.text)),
        el('p', { class: 'bs-fine wide' }, 'Put "3x " in front of a line to make it three times as likely. Or make a dice table: start every line with its numbers, like "01–05 A dead rat" up to "96–00", and it rolls a d100 (or whatever the highest number is). [[Another table]] rolls on that table; {2d6} rolls dice.'),
        el('label', { class: 'wide' }, el('span', { class: 'k' }, 'Note (optional)'), el('input', { type: 'text', maxlength: '1000', value: E.note, oninput: e => { E.note = e.target.value; } })),
        el('div', { class: 'tb-actions wide' },
          el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: save }, 'Save the table'),
          el('button', { type: 'button', class: 'btn small', onclick: () => { edit = null; render(); } }, 'Cancel'),
          E.id ? (E.ask ? el('span', { class: 'rt-del' }, 'Delete it for good? ', el('button', { type: 'button', class: 'mini danger', onclick: () => del(E) }, 'Yes, delete'), el('button', { type: 'button', class: 'mini', onclick: () => { E.ask = false; render(); } }, 'Keep it'))
            : el('button', { type: 'button', class: 'mini danger', onclick: () => { E.ask = true; render(); } }, 'Delete…')) : null))) : null;
    const tableCard = t => el('li', { class: 'rt-card' + (t.id === pick ? ' on' : '') },
      el('div', { class: 'rt-top' },
        el('strong', {}, t.name), el('span', { class: 'bs-fine' }, ` · ${dieOf(t) ? `d${dieOf(t)}, ` : ''}${(t.rows || []).length} row${(t.rows || []).length === 1 ? '' : 's'}`),
        el('span', { class: 'rt-btns' },
          el('button', { type: 'button', class: 'btn small primary', onclick: () => { pick = t.id; roll(t); } }, 'Roll'),
          el('button', { type: 'button', class: 'mini', onclick: () => { edit = { id: t.id, name: t.name, folder: t.folder || '', text: linesText(t.rows), note: t.note || '' }; render(); } }, 'Change'))),
      t.note ? el('p', { class: 'bs-fine' }, t.note) : null,
      hist.length && hist[0].table === t.name && t.id === pick ? el('p', { class: 'rt-res', role: 'status' }, resText(hist[0])) : null);
    box.replaceChildren(el('div', { class: 'tb-list rt' },
      el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'Roll tables'),
        el('button', { type: 'button', class: 'btn small primary', onclick: () => { edit = { id: null, name: '', folder: '', text: '', note: '' }; render(); } }, '+ New table')),
      el('p', { class: 'd-note' }, 'Your own tables for rumours, weather, encounters and anything else. Only you see them. Roll here, from the Session screen, from the DM screen (pin the ones you use most), or from anywhere with Alt+T.'),
      rows.length && !err ? el('div', { class: 'tb-actions' },
        el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: addD100 }, 'Add the d100 tables'),
        !STARTERS.every(x => byName(x.name)) ? el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: addStarters }, 'Add the starter tables') : null) : null,
      err ? el('p', { class: 'notice' }, err) : null,
      msg ? el('p', { class: 'notes-msg' + (/^(Saved|Added|Deleted)/.test(msg) ? ' ok' : ''), role: 'status' }, msg) : null,
      editor,
      !rows.length && !err ? el('div', { class: 'empty' }, el('strong', {}, 'No tables yet'), 'Make one, or start from four plain ones (weather, tavern events, rumours, the road) or a dozen d100 tables (trinkets, town happenings, dungeon dressing, quirks, omens and more) and change them.',
        el('div', { class: 'tb-actions' }, el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: addStarters }, 'Add the starter tables'),
          el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: addD100 }, 'Add the d100 tables'))) : null,
      ...folders.map(f => el('section', { class: 'rt-folder' }, el('h2', { class: 'section-head' }, f || 'Tables'),
        el('ul', { class: 'rt-list' }, ...rows.filter(x => (x.folder || '') === f).map(tableCard)))),
      hist.length ? el('section', {}, el('h2', { class: 'section-head' }, 'Rolled this visit'), histView()) : null));
  }

  /* ---------- the Session screen's card ---------- */
  function sessionBody() {
    if (!admin()) return null;
    if (rows === null) { load(); return el('p', { class: 'bs-fine' }, 'Opening your tables…'); }
    if (err) return el('p', { class: 'bs-fine' }, err);
    if (!rows.length) return el('p', { class: 'bs-fine' }, 'No roll tables yet. ', el('a', { href: '#tab=tables' }, 'Make some'), '.');
    const t = rows.find(x => x.id === quick) || rows[0];
    return el('div', { class: 'rt-quick' },
      el('div', { class: 'cc-row' },
        el('select', { class: 'select', 'aria-label': 'Table to roll on', onchange: e => { quick = e.target.value; render(); } }, ...rows.map(x => el('option', { value: x.id, selected: x.id === t.id }, (x.folder ? x.folder + ': ' : '') + x.name))),
        el('button', { type: 'button', class: 'btn small primary', onclick: () => roll(t) }, 'Roll')),
      hist.length ? el('p', { class: 'rt-res', role: 'status' }, el('span', { class: 'bs-fine' }, hist[0].table + ': '), resText(hist[0])) : null,
      hist.length > 1 ? el('details', {}, el('summary', {}, 'Earlier rolls'), histView()) : null,
      el('a', { class: 'mini', href: '#tab=tables' }, 'All your tables'));
  }
  // for the Atlas's travel: the DM's tables (null until loaded) and one roll on a table, not kept in the history
  const list = () => { if (rows === null && !busy) load(); return rows; };
  const rollText = tbl => rollOn(tbl, 0, [tbl.id]).text;
  return { page, sessionBody, load, list, byName, rollText, roll, resText, dieOf, _roll: rollOn, _parse: parseLines };
};
