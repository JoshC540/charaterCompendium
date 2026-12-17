/* The Atlas: places, factions, people, creatures, items and lore the party uncovers.
   The DM writes every entry and decides when each one is revealed. Players are only ever sent revealed entries
   (row-level security in supabase/setup.sql), and the DM's private notes sit in a separate table only the DM can read. */
window.HandbookAtlas = function (H) {
  'use strict';
  const { el, md, esc, norm, state, go, render, Notes } = H;

  const KINDS = [['place', 'Places', 'Place'], ['faction', 'Factions', 'Faction'], ['person', 'People', 'Person'], ['creature', 'Creatures', 'Creature'], ['item', 'Items', 'Item'], ['lore', 'Lore', 'Lore']];
  const KIND = Object.fromEntries(KINDS.map(([k, p, s]) => [k, { plural: p, one: s }]));

  let scales = new Map();   // map id → { a, b, miles, aspect }: two pins and the miles between them
  let rows = null, dm = new Map(), pins = [], loading = false, loadErr = '', loadedAt = 0;
  let placing = '', pinDraft = null, pinPick = '';   // the map the DM is placing pins on, and the spot just clicked
  let pinMove = '';   // while editing pins: the pin whose next spot is the next click on the picture
  const mapOnly = new Map(), mapNames = new Map();     // per map: the one kind of pin shown, and whether every name is shown
  let kind = '', find = '';
  let edit = null;          // the entry being written: { id|null, kind, name, region, image_url, summary, notes, revealed }
  let msg = '', busy = false, delAsk = false;

  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));

  function init() {
    if (Notes && Notes.onAuth) Notes.onAuth(() => { rows = null; dm = new Map(); edit = null; msg = ''; if (state.tab === 'atlas') render(); });
  }

  async function load(force) {
    if (loading || !sb() || !user()) return;
    if (rows && !force && Date.now() - loadedAt < 60000) return;
    loading = true; loadErr = '';
    try {
      const r = await sb().from('atlas').select('*').order('name', { ascending: true });
      if (r.error) throw r.error;
      rows = r.data || [];
      const pr = await sb().from('atlas_pins').select('*');
      pins = pr.error ? [] : pr.data || [];   // (an older setup.sql has no pins table: maps just show without them)
      const sc = await sb().from('atlas_scale').select('*');
      scales = new Map(((!sc.error && sc.data) || []).map(x => [x.map_id, x]));
      if (admin()) {
        const n = await sb().from('atlas_dm').select('*');
        dm = new Map(((n && n.data) || []).map(x => [x.id, x.notes || '']));
      }
      loadedAt = Date.now();
      signPictures();
    } catch (e) {
      loadErr = /does not exist|relation|schema cache/i.test(String(e && (e.message || e))) ? 'missing' : friendly(e);
      rows = null;
    }
    loading = false;
    if (state.tab === 'atlas' || (state.tab === 'all' && !state.q)) render();
  }

  /* ---------- pictures ----------
     Uploaded pictures live in the private "atlas" storage bucket; the page asks for short-lived links to the ones this
     person may see (the storage rules only hand them out for revealed entries, or to the DM). Older entries may still
     use a picture link (image_url) instead. */
  const signed = new Map();   // path → { url, until }
  async function signPictures() {
    const now = Date.now();
    const want = (rows || []).map(r => r.image_path).filter(p => p && !(signed.get(p) && signed.get(p).until > now + 60000));
    if (!want.length || !sb().storage) return;
    const r = await sb().storage.from('atlas').createSignedUrls(want, 3600);
    if (r.error || !r.data) return;
    for (const x of r.data) if (x && x.signedUrl && !x.error) signed.set(x.path, { url: x.signedUrl, until: now + 3600 * 1000 });
    if (state.tab === 'atlas' || state.tab === 'session' || state.tab === 'screen') render();
  }
  const pictureOf = r => r.image_path ? (signed.get(r.image_path) || {}).url || null : r.image_url || null;
  const hasPicture = r => !!(r.image_path || r.image_url);

  // big photos are shrunk in the browser before they're sent: at most 2400px on the long side, as WebP (JPEG if the browser can't)
  async function shrink(file) {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    cv.getContext('2d').drawImage(bmp, 0, 0, w, h);
    if (bmp.close) bmp.close();
    const blob = await new Promise(res => cv.toBlob(res, 'image/webp', 0.85));
    if (blob && blob.type === 'image/webp') return { blob, ext: 'webp', type: 'image/webp', w, h };
    const jpg = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.88));
    return { blob: jpg, ext: 'jpg', type: 'image/jpeg', w, h };
  }
  async function takeFile(file) {
    if (!edit || !file) return;
    if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type)) { msg = 'That isn’t a picture this can use. Try a PNG, JPEG, WebP or GIF.'; render(); return; }
    if (file.size > 40 * 1024 * 1024) { msg = 'That file is over 40 MB. Try a smaller copy.'; render(); return; }
    msg = 'Preparing the picture…'; render();
    try {
      const out = await shrink(file);
      if (out.blob.size > 8 * 1024 * 1024) { msg = 'Even shrunk, that picture is over 8 MB. Try a smaller one.'; render(); return; }
      if (edit.preview) URL.revokeObjectURL(edit.preview);
      edit.file = out; edit.preview = URL.createObjectURL(out.blob); edit.dropPic = false; edit.image_url = '';
      msg = `Ready: ${out.w} × ${out.h}, ${Math.max(1, Math.round(out.blob.size / 1024))} KB. It uploads when you save.`;
    } catch (e) { msg = 'Couldn’t read that picture.'; }
    render();
  }

  const byId = id => rows && rows.find(r => r.id === id);
  const regions = () => [...new Set((rows || []).map(r => (r.region || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const hay = r => norm(`${r.name} ${r.region || ''} ${r.summary || ''}`);

  // [[Name]] becomes a link when that entry is visible to whoever is reading; otherwise it stays plain text
  function linked(html) {
    const names = new Map((rows || []).map(r => [esc(r.name).toLowerCase(), r]));
    return html.replace(/\[\[([^\]]{1,120})\]\]/g, (m, t) => {
      const [target, shown] = t.split('|');
      const hit = names.get(target.trim().toLowerCase());
      const label = (shown || target).trim();
      return hit ? `<a class="at-link" href="#tab=atlas&amp;ent=${encodeURIComponent(hit.id)}">${label}</a>` : label;
    });
  }
  const mentions = r => (rows || []).filter(x => x.id !== r.id && new RegExp(`\\[\\[\\s*${r.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(\\|[^\\]]*)?\\]\\]`, 'i').test(x.summary || ''));

  /* ---------------- the web: who and what links to whom, drawn from the [[links]] ---------------- */
  let webAll = false, webLone = false;
  const layoutMemo = new Map();
  function webLayout(nodes, edges, W, Hh) {
    const key = nodes.map(n => n.id).join(',') + '|' + edges.map(e => e.a + '-' + e.b).join(',');
    if (layoutMemo.has(key)) return layoutMemo.get(key);
    // Fruchterman-Reingold, started from positions fixed by each entry's id so the picture is the same every time
    const hash = s0 => { let h = 2166136261; for (const ch of s0) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };
    const P = new Map(nodes.map(n => [n.id, { x: W * (0.15 + 0.7 * hash(n.id)), y: Hh * (0.15 + 0.7 * hash(n.id + '*')) }]));
    const k = Math.sqrt((W * Hh) / Math.max(1, nodes.length)) * 0.75;
    let t = W / 8;
    for (let it = 0; it < 260; it++) {
      const D = new Map(nodes.map(n => [n.id, { x: 0, y: 0 }]));
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
        const a = P.get(nodes[i].id), b = P.get(nodes[j].id);
        let dx = a.x - b.x, dy = a.y - b.y; const d = Math.max(1, Math.hypot(dx, dy)), f = (k * k) / d;
        dx /= d; dy /= d;
        const da = D.get(nodes[i].id), db = D.get(nodes[j].id);
        da.x += dx * f; da.y += dy * f; db.x -= dx * f; db.y -= dy * f;
      }
      for (const e of edges) {
        const a = P.get(e.a), b = P.get(e.b);
        let dx = a.x - b.x, dy = a.y - b.y; const d = Math.max(1, Math.hypot(dx, dy)), f = (d * d) / k;
        dx /= d; dy /= d;
        const da = D.get(e.a), db = D.get(e.b);
        da.x -= dx * f; da.y -= dy * f; db.x += dx * f; db.y += dy * f;
      }
      for (const n of nodes) {
        const p = P.get(n.id), d = D.get(n.id), m = Math.max(1, Math.hypot(d.x, d.y));
        p.x += (d.x / m) * Math.min(m, t); p.y += (d.y / m) * Math.min(m, t);
        // a gentle pull to the middle keeps loose groups on the page
        p.x += (W / 2 - p.x) * 0.01; p.y += (Hh / 2 - p.y) * 0.01;
        p.x = Math.max(80, Math.min(W - 80, p.x)); p.y = Math.max(28, Math.min(Hh - 34, p.y));
      }
      t *= 0.985;
    }
    layoutMemo.set(key, P);
    return P;
  }
  function webView(pane) {
    const showHidden = admin() && webAll;
    const live = rows.filter(r => r.revealed || showHidden);
    const names = new Map(live.map(r => [r.name.toLowerCase(), r]));
    const E = new Map();
    for (const r of live) for (const m of String(r.summary || '').matchAll(/\[\[([^\]|]{1,120})(\|[^\]]*)?\]\]/g)) {
      const t = names.get(m[1].trim().toLowerCase());
      if (t && t.id !== r.id) { const [a, b] = [r.id, t.id].sort(); E.set(a + '|' + b, { a, b }); }
    }
    const edges = [...E.values()];
    const deg = new Map(); for (const e of edges) { deg.set(e.a, (deg.get(e.a) || 0) + 1); deg.set(e.b, (deg.get(e.b) || 0) + 1); }
    const nodes = live.filter(r => webLone || deg.get(r.id));
    const W = 720, Hh = Math.max(460, Math.min(1200, 100 + nodes.length * 24));
    const P = webLayout(nodes, edges.filter(e => nodes.some(n => n.id === e.a) && nodes.some(n => n.id === e.b)), W, Hh);
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${Hh}`); svg.setAttribute('class', 'at-web'); svg.setAttribute('role', 'group'); svg.setAttribute('aria-label', 'How the atlas entries link to each other');
    const mk = (tag, attrs, parent) => { const x = document.createElementNS(NS, tag); for (const [k2, v] of Object.entries(attrs)) x.setAttribute(k2, v); (parent || svg).appendChild(x); return x; };
    const gl = mk('g', { class: 'at-web-lines' });
    for (const e of edges) { const a = P.get(e.a), b = P.get(e.b); if (a && b) mk('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, 'data-a': e.a, 'data-b': e.b }, gl); }
    for (const n of nodes) {
      const p = P.get(n.id), r = 7 + Math.min(9, (deg.get(n.id) || 0) * 1.5);
      const a = mk('a', { href: `#tab=atlas&ent=${encodeURIComponent(n.id)}`, class: `at-wn k-${n.kind}${n.revealed ? '' : ' hid'}`, 'aria-label': `${n.name} (${(KIND[n.kind] || {}).one || n.kind}, ${deg.get(n.id) || 0} link${deg.get(n.id) === 1 ? '' : 's'})` });
      a.addEventListener('mouseenter', () => svg.classList.add('focus') || svg.querySelectorAll(`line[data-a="${n.id}"], line[data-b="${n.id}"]`).forEach(l => l.classList.add('on')));
      a.addEventListener('mouseleave', () => { svg.classList.remove('focus'); svg.querySelectorAll('line.on').forEach(l => l.classList.remove('on')); });
      a.addEventListener('focus', () => a.dispatchEvent(new Event('mouseenter'))); a.addEventListener('blur', () => a.dispatchEvent(new Event('mouseleave')));
      mk('circle', { cx: p.x, cy: p.y, r }, a);
      const tx = mk('text', { x: p.x, y: p.y + r + 13, 'text-anchor': 'middle' }, a); tx.textContent = n.name.length > 26 ? n.name.slice(0, 25) + '…' : n.name;
    }
    const kinds = KINDS.filter(([k2]) => nodes.some(n => n.kind === k2));
    const lone = live.filter(r => !deg.get(r.id)).length;
    pane.replaceChildren(
      el('button', { class: 'back', onclick: () => go({ ent: '' }, true) }, '← The Atlas'),
      el('h1', { class: 'd-title' }, 'The web'),
      el('p', { class: 'd-note' }, `Each line is a [[link]] in an entry. ${admin() ? (webAll ? 'Hidden entries are shown faded.' : 'Only what the party knows is shown.') : 'Only what your party has uncovered is shown.'} Pick a name to open it.`),
      el('div', { class: 'at-webtools' },
        admin() ? el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: webAll, onchange: e => { webAll = e.target.checked; render(); } }), ' Show hidden entries') : null,
        lone ? el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: webLone, onchange: e => { webLone = e.target.checked; render(); } }), ` Show the ${lone} with no links`) : null),
      el('div', { class: 'at-webkey' }, ...kinds.map(([k2, , one]) => el('span', { class: `at-wk k-${k2}` }, el('i', { 'aria-hidden': 'true' }), one))),
      nodes.length ? el('div', { class: 'at-webbox' }, svg) : el('div', { class: 'empty' }, el('strong', {}, 'No links yet'), admin() ? 'Write [[Another entry]] in an entry to link them.' : 'As entries link to each other, the web fills in.'));
    document.title = 'The web · Atlas';
  }

  /* ---------------- list ---------------- */

  function renderList(box, meta) {
    meta.textContent = '';
    if (!user()) {
      box.replaceChildren(el('div', { class: 'notes-gate' },
        el('h1', {}, 'The Atlas'),
        el('p', {}, 'Places, factions, people, creatures, items and lore your party has uncovered. Sign in to read it.'),
        el('button', { class: 'btn primary', onclick: () => Notes.openSignIn() }, 'Sign in')));
      return;
    }
    if (!rows) {
      if (!loading && !loadErr) load();
      box.replaceChildren(loadErr
        ? el('div', { class: 'empty' }, el('strong', {}, loadErr === 'missing' ? 'The atlas isn’t set up yet' : 'Couldn’t open the atlas'),
          loadErr === 'missing' ? (admin() ? 'Run the latest supabase/setup.sql in the Supabase SQL editor, then reload.' : 'The DM hasn’t switched it on yet.') : loadErr,
          el('div', {}, el('button', { class: 'mini', onclick: () => { loadErr = ''; load(true); render(); } }, 'Try again')))
        : el('div', { class: 'empty' }, 'Opening the atlas…'));
      return;
    }
    load();   // refresh in the background when it's been a while
    const q = norm(find.trim());
    const shown = rows.filter(r => (!kind || r.kind === kind) && (!q || hay(r).includes(q)));
    const count = k => rows.filter(r => r.kind === k).length;
    const chips = el('div', { class: 'at-kinds', role: 'group', 'aria-label': 'What to show' },
      el('button', { type: 'button', class: 'at-kind' + (!kind ? ' on' : ''), 'aria-pressed': String(!kind), onclick: () => { kind = ''; render(); } }, 'Everything', el('span', { class: 'n' }, String(rows.length))),
      ...KINDS.filter(([k]) => count(k)).map(([k, p]) => el('button', { type: 'button', class: 'at-kind' + (kind === k ? ' on' : ''), 'aria-pressed': String(kind === k), onclick: () => { kind = kind === k ? '' : k; render(); } }, p, el('span', { class: 'n' }, String(count(k))))));
    const search = el('input', { type: 'search', class: 'at-find', placeholder: 'Find in the atlas…', value: find, 'aria-label': 'Find in the atlas',
      oninput: e => { find = e.target.value; clearTimeout(search._t); search._t = setTimeout(() => { render(); const f = document.querySelector('.at-find'); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); } }, 120); } });
    // grouped by kind, then by region
    const groups = KINDS.filter(([k]) => !kind || kind === k).map(([k, p]) => {
      const inK = shown.filter(r => r.kind === k);
      if (!inK.length) return null;
      const byReg = new Map();
      for (const r of inK) { const g = (r.region || '').trim(); if (!byReg.has(g)) byReg.set(g, []); byReg.get(g).push(r); }
      const regs = [...byReg.keys()].sort((a, b) => (!a) - (!b) || a.localeCompare(b));
      return el('section', { class: 'at-group' },
        el('h2', { class: 'section-head' }, p),
        ...regs.map(g => el('div', { class: 'at-reg' },
          g && (regs.length > 1 || g) ? el('div', { class: 'at-regk' }, g) : null,
          ...byReg.get(g).map(r => el('button', { type: 'button', class: 'at-row' + (state.ent === r.id ? ' on' : '') + (r.revealed ? '' : ' hidden'), 'aria-current': state.ent === r.id ? 'true' : null, onclick: () => { edit = null; delAsk = false; msg = ''; go({ ent: r.id }, true); } },
            el('span', { class: 'nm' }, r.name),
            r.revealed ? null : el('span', { class: 'at-hid' }, 'Hidden'),
            r.summary ? el('span', { class: 'at-sn' }, snippet(r.summary)) : null)))));
    }).filter(Boolean);
    const empty = !rows.length
      ? el('div', { class: 'empty' }, el('strong', {}, admin() ? 'Nothing in the atlas yet' : 'Nothing uncovered yet'),
        admin() ? 'Add places, factions, people, creatures, items and lore. Each one stays hidden until you reveal it.' : 'As your party learns about the world, the DM adds it here.')
      : !shown.length ? el('div', { class: 'empty' }, el('strong', {}, 'Nothing matches'), 'Try another word, or show everything.') : null;
    const hidden = admin() ? rows.filter(r => !r.revealed).length : 0;
    box.replaceChildren(el('div', { class: 'at' },
      el('div', { class: 'at-top' },
        el('h1', { class: 'at-title' }, 'The Atlas'),
        rows.length > 1 ? el('button', { class: 'btn small', onclick: () => go({ ent: 'web' }, true) }, 'See the web') : null,
        admin() ? el('button', { class: 'btn small primary', onclick: () => startEdit(null) }, '+ New entry') : null),
      el('p', { class: 'd-note' }, admin()
        ? `Everything here is hidden from players until you reveal it.${hidden ? ` ${hidden} of ${rows.length} ${rows.length === 1 ? 'entry is' : 'entries are'} hidden now.` : rows.length ? ' Everything is revealed.' : ''}`
        : 'Places, factions, people, creatures, items and lore your party has uncovered.'),
      rows.length ? el('div', { class: 'at-tools' }, search, chips) : null,
      empty, ...groups));
    document.title = 'Atlas · Player’s Handbook';
  }
  function snippet(s) {
    const t = String(s).replace(/\[\[([^\]|]+)(\|([^\]]+))?\]\]/g, (m, a, b, c) => c || a).replace(/[*#`|>_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    return t.length > 110 ? t.slice(0, 108).replace(/\s+\S*$/, '') + '…' : t;
  }

  /* ---------------- detail ---------------- */

  const draftOf = r => r ? { id: r.id, kind: r.kind, name: r.name, region: r.region || '', image_url: r.image_url || '', image_path: r.image_path || null, summary: r.summary || '', notes: dm.get(r.id) || '', revealed: !!r.revealed, file: null, preview: null, dropPic: false }
    : { id: null, kind: kind || 'place', name: '', region: '', image_url: '', image_path: null, summary: '', notes: '', revealed: false, file: null, preview: null, dropPic: false };
  function startEdit(r) {
    edit = draftOf(r);
    msg = ''; delAsk = false;
    go({ ent: r ? r.id : 'new' }, true);
  }

  async function saveEdit() {
    const e = edit;
    e.name = e.name.trim(); e.region = e.region.trim(); e.image_url = e.image_url.trim();
    if (!e.name) { msg = 'Give it a name.'; render(); return; }
    if (e.image_url && !/^https:\/\//i.test(e.image_url)) { msg = 'The picture needs a link starting https://'; render(); return; }
    busy = true; msg = ''; render();
    const row = { kind: e.kind, name: e.name, region: e.region || null, image_url: e.image_url || null, summary: e.summary, revealed: e.revealed };
    try {
      let id = e.id;
      if (id) { const r = await sb().from('atlas').update(row).eq('id', id); if (r.error) throw r.error; }
      else { const r = await sb().from('atlas').insert(row).select().single(); if (r.error) throw r.error; id = r.data.id; }
      const had = dm.has(id);
      if (e.notes.trim() || had) { const r = await sb().from('atlas_dm').upsert({ id, notes: e.notes }); if (r.error) throw r.error; }
      // the picture: upload a new one, or take the old one away (a pasted link replaces an upload too)
      const old = e.image_path;
      if (e.file) {
        const path = `${id}/${Date.now().toString(36)}.${e.file.ext}`;
        const up = await sb().storage.from('atlas').upload(path, e.file.blob, { contentType: e.file.type, upsert: false });
        if (up.error) throw new Error(/bucket|not found/i.test(String(up.error.message)) ? 'Run the latest supabase/setup.sql to switch on picture uploads.' : up.error.message);
        const r = await sb().from('atlas').update({ image_path: path, image_url: null }).eq('id', id); if (r.error) throw r.error;
        if (old && old !== path) await sb().storage.from('atlas').remove([old]);
      } else if (old && (e.dropPic || e.image_url)) {
        const r = await sb().from('atlas').update({ image_path: null }).eq('id', id); if (r.error) throw r.error;
        await sb().storage.from('atlas').remove([old]);
      }
      if (e.preview) URL.revokeObjectURL(e.preview);
      busy = false; edit = null;
      await load(true);
      msg = 'Saved.';
      go({ ent: id }, true);
    } catch (err) { busy = false; msg = friendly(err); render(); }
  }

  async function setRevealed(r, on) {
    busy = true; render();
    const res = await sb().from('atlas').update({ revealed: on }).eq('id', r.id);
    busy = false;
    if (res.error) { msg = friendly(res.error); render(); return; }
    msg = on ? 'Revealed. Players can read it now.' : 'Hidden from players again.';
    await load(true);
  }
  async function remove(r) {
    busy = true; render();
    const res = await sb().from('atlas').delete().eq('id', r.id);
    busy = false; delAsk = false;
    if (res.error) { msg = friendly(res.error); render(); return; }
    if (r.image_path) await sb().storage.from('atlas').remove([r.image_path]);
    msg = ''; await load(true); go({ ent: '' }, true);
  }

  function editor(pane) {
    const e = edit;
    const field = (label, kid, hint) => el('label', { class: 'at-f' }, el('span', { class: 'k' }, label), kid, hint ? el('span', { class: 'bs-fine' }, hint) : null);
    const set = k => ev => { e[k] = ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value; };
    const regList = el('datalist', { id: 'at-regions' }, ...regions().map(g => el('option', { value: g })));
    pane.replaceChildren(
      el('button', { class: 'back', onclick: () => { edit = null; go({ ent: e.id || '' }, true); } }, e.id ? '← Back to the entry' : '← The Atlas'),
      el('div', { class: 'd-kicker' }, el('span', { class: 'badge notes' }, e.id ? 'Editing' : 'New entry')),
      el('h1', { class: 'd-title' }, e.id ? e.name || 'Untitled' : 'A new atlas entry'),
      el('form', { class: 'at-form', onsubmit: ev => { ev.preventDefault(); saveEdit(); } },
        el('div', { class: 'at-row2' },
          field('Kind', el('select', { class: 'select', onchange: set('kind') }, ...KINDS.map(([k, , one]) => el('option', { value: k, selected: e.kind === k }, one)))),
          field('Name', el('input', { type: 'text', value: e.name, maxlength: 120, required: true, oninput: set('name') }))),
        field('Region', el('input', { type: 'text', value: e.region, maxlength: 80, list: 'at-regions', placeholder: 'Optional: where it belongs', oninput: set('region') }), 'Entries are grouped by region. Pick an existing one or type a new one.'),
        regList,
        pictureField(e),
        field('What the players learn', el('textarea', { rows: 10, maxlength: 20000, oninput: set('summary') }, e.summary), 'Write [[Another entry]] to link to it; the link only works for players once that entry is revealed too. **Bold**, *italics*, lists and ### headings work.'),
        el('div', { class: 'at-dmbox' },
          field('Your notes (only you see these)', el('textarea', { rows: 6, maxlength: 20000, oninput: set('notes') }, e.notes), 'Secrets, plans, what they haven’t found out yet. These are never sent to players.')),
        el('label', { class: 'toggle at-rev' }, el('input', { type: 'checkbox', checked: e.revealed, onchange: set('revealed') }), 'Revealed to players'),
        msg ? el('p', { class: 'notes-msg', role: 'status' }, msg) : null,
        el('div', { class: 'at-btns' },
          el('button', { type: 'submit', class: 'btn primary', disabled: busy }, busy ? 'Saving…' : e.id ? 'Save' : 'Add it'),
          el('button', { type: 'button', class: 'btn', onclick: () => { edit = null; msg = ''; go({ ent: e.id || '' }, true); } }, 'Cancel'))));
    document.title = `${e.id ? 'Editing' : 'New entry'} · Atlas`;
  }

  function pictureField(e) {
    const showing = e.preview || (!e.dropPic && (e.image_path ? (signed.get(e.image_path) || {}).url : null));
    const input = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', class: 'at-file', 'aria-label': 'Choose a picture', onchange: ev => takeFile(ev.target.files && ev.target.files[0]) });
    const drop = el('div', { class: 'at-drop', tabindex: '0', role: 'button', 'aria-label': 'Upload a picture: choose a file or drop one here',
      onclick: () => input.click(), onkeydown: ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); input.click(); } },
      ondragover: ev => { ev.preventDefault(); ev.currentTarget.classList.add('over'); }, ondragleave: ev => ev.currentTarget.classList.remove('over'),
      ondrop: ev => { ev.preventDefault(); ev.currentTarget.classList.remove('over'); takeFile(ev.dataTransfer.files && ev.dataTransfer.files[0]); } },
      showing ? el('img', { src: showing, alt: 'The picture for this entry' }) : null,
      el('span', { class: 'at-drop-t' }, showing ? 'Choose another picture, or drop one here' : 'Upload a picture or map: choose a file, or drop one here'));
    return el('div', { class: 'at-f' }, el('span', { class: 'k' }, 'Picture'), drop, input,
      el('div', { class: 'at-picrow' },
        (e.preview || (e.image_path && !e.dropPic)) ? el('button', { type: 'button', class: 'mini', onclick: () => { if (e.preview) URL.revokeObjectURL(e.preview); e.file = null; e.preview = null; e.dropPic = true; render(); } }, 'Remove the picture') : null,
        el('details', { class: 'at-link-alt', open: !!e.image_url && !e.image_path || null }, el('summary', {}, 'Or use a link to a picture hosted elsewhere'),
          el('input', { type: 'url', value: e.image_url, maxlength: 500, placeholder: 'https://…', 'aria-label': 'Picture link', oninput: ev => { e.image_url = ev.target.value; } }))),
      el('span', { class: 'bs-fine' }, 'Pictures are stored privately: players can only load one once its entry is revealed. Big photos are shrunk before uploading.'));
  }

  function renderDetail(pane) {
    const id = state.ent;
    if (!user() || !rows || !id) { document.body.classList.remove('has-detail'); pane.replaceChildren(); return false; }
    document.body.classList.add('has-detail');
    pane.classList.remove('placeholder');
    if (id === 'web') { webView(pane); return true; }
    if (admin() && edit && ((id === 'new' && !edit.id) || edit.id === id)) { editor(pane); return true; }
    if (id === 'new') {
      if (!admin()) { pane.replaceChildren(); document.body.classList.remove('has-detail'); return false; }
      edit = draftOf(null); editor(pane); return true;
    }
    const r = byId(id);
    if (!r) {
      pane.replaceChildren(el('button', { class: 'back', onclick: () => go({ ent: '' }, true) }, '← The Atlas'),
        el('div', { class: 'empty' }, el('strong', {}, 'Not in the atlas'), 'This entry doesn’t exist, or it hasn’t been revealed yet.'));
      return true;
    }
    const k = KIND[r.kind] || KIND.lore;
    const back = mentions(r);
    const notes = admin() ? dm.get(r.id) || '' : '';
    const when = t => t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    pane.replaceChildren(...[
      el('button', { class: 'back', onclick: () => go({ ent: '' }, true) }, '← The Atlas'),
      el('div', { class: 'd-kicker' }, el('span', { class: 'badge at-badge ' + r.kind }, k.one), r.region ? el('span', {}, r.region) : null,
        admin() ? el('span', { class: 'at-state ' + (r.revealed ? 'on' : 'off') }, r.revealed ? `Revealed ${when(r.revealed_at)}` : 'Hidden from players') : null),
      el('h1', { class: 'd-title' }, r.name),
      hasPicture(r) ? mapFigure(r) : null,
      r.summary ? el('div', { class: 'prose at-prose', html: linked(md(r.summary)) }) : el('p', { class: 'd-note' }, admin() ? 'Nothing written yet.' : 'Nothing more is known yet.'),
      r.kind === 'faction' && H.standing && H.standing() && H.campaign && H.campaign() ? H.standing().atlasBlock(r, H.campaign().id) : null,
      onMaps(r),
      back.length ? el('section', { class: 'd-section' }, el('h2', {}, 'Mentioned in'),
        el('div', { class: 'at-back' }, ...back.map(x => el('a', { class: 'at-link', href: `#tab=atlas&ent=${encodeURIComponent(x.id)}` }, x.name)))) : null,
      admin() ? el('section', { class: 'd-section at-dm' }, el('h2', {}, 'Your notes'),
        notes ? el('div', { class: 'prose', html: linked(md(notes)) }) : el('p', { class: 'd-note' }, 'None. Players never see this section.')) : null,
      msg ? el('p', { class: 'notes-msg' + (/^(Saved|Revealed|Hidden)/.test(msg) ? ' ok' : ''), role: 'status' }, msg) : null,
      admin() ? el('div', { class: 'at-btns' },
        el('button', { class: 'btn small primary', disabled: busy, onclick: () => setRevealed(r, !r.revealed) }, r.revealed ? 'Hide it again' : 'Reveal to players'),
        el('button', { class: 'btn small', onclick: () => startEdit(r) }, 'Edit'),
        delAsk
          ? [el('span', { class: 'bs-fine' }, 'Delete it for good?'), el('button', { class: 'btn small danger', disabled: busy, onclick: () => remove(r) }, 'Delete'), el('button', { class: 'mini', onclick: () => { delAsk = false; render(); } }, 'Keep it')]
          : el('button', { class: 'mini', onclick: () => { delAsk = true; render(); } }, 'Delete')) : null,
      el('p', { class: 'bs-fine at-upd' }, `Last changed ${when(r.updated_at)}.`)].filter(Boolean));
    document.title = `${r.name} · Atlas`;
    return true;
  }

  /* ---------- maps: pins on an entry's picture ----------
     Pins are numbered and listed in a key under the map, so a busy map stays readable: one name shows at a time
     (pointing at a pin, or at its line in the key), unless "Show all names" is on. Enlarge opens the map full screen
     with zoom, where crowded pins spread apart. */
  const NAMES_AT = 8;   // with this many pins or fewer, every name shows by default
  function mapPins(r, revealedOnly) {
    const all = pins.filter(p => p.map_id === r.id && byId(p.entry_id) && (!revealedOnly || byId(p.entry_id).revealed)).map(p => ({ p, e: byId(p.entry_id) }));
    const order = Object.fromEntries(KINDS.map(([k], i) => [k, i]));
    all.sort((a, b) => (order[a.e.kind] ?? 9) - (order[b.e.kind] ?? 9) || a.e.name.localeCompare(b.e.name));
    all.forEach((x, i) => { x.n = i + 1; });
    const only = mapOnly.get(r.id) || '';
    return { all, shown: only ? all.filter(x => x.e.kind === only) : all, only };
  }
  const namesOn = (r, n) => mapNames.has(r.id) ? mapNames.get(r.id) : n <= NAMES_AT;

  function pinEl(x, onHover) {
    const { p, e, n } = x;
    return el('a', { class: 'at-pin' + (e.revealed ? '' : ' hid'), 'data-pin': p.id, href: `#tab=atlas&ent=${encodeURIComponent(e.id)}`,
      style: `left:${p.x}%;top:${p.y}%`, 'aria-label': `${n}: ${e.name}${e.revealed ? '' : ' (hidden)'}`,
      onmouseenter: onHover ? () => onHover(p.id, true) : null, onmouseleave: onHover ? () => onHover(p.id, false) : null,
      onfocus: onHover ? () => onHover(p.id, true) : null, onblur: onHover ? () => onHover(p.id, false) : null },
      el('span', { class: 'num', 'aria-hidden': 'true' }, String(n)), el('span', { class: 'lbl', 'aria-hidden': 'true' }, e.name));
  }
  // light up one pin (and its line in the key); the rest fade
  function lightUp(root, id, on) {
    if (!root) return;
    root.querySelectorAll('.hl').forEach(x => x.classList.remove('hl'));
    root.querySelectorAll('.at-mapbox').forEach(b => b.classList.toggle('focus', !!on));
    if (on) root.querySelectorAll(`[data-pin="${id}"]`).forEach(x => x.classList.add('hl'));
  }

  /* ---------- routes: measuring between pins, the map's scale, and travel (the calendar moves on) ----------
     Pins sit at percentages of the picture, so a distance is worked out in widths of the picture, with the height
     stretched by the picture's shape (aspect); the scale says how many miles one pair of pins is apart. */
  const routes = new Map();   // map id → { mode: 'measure' | 'scale', path: [pin ids], miles, days, camp }
  const CAL = () => H.Calendar || null;
  const pinOf = id => pins.find(p => p.id === id);
  // travel: miles a day for the suggested number of days (change the days to suit), and weather by season when the
  // DM has no Weather roll table; "3x " makes a line three times as likely, as in roll tables
  const PACES = { foot: ['On foot', 24], horse: ['Mounted', 36], cart: ['By cart or wagon', 18], boat: ['By boat', 48] };
  const WEATHER = [
    ['3x Clear and fresh', '3x Showers on and off', '2x Grey and drizzly all day', 'Warm sun, the roads drying out', 'Heavy rain, the rivers rising', 'Morning fog', 'Blustery wind'],
    ['4x Hot and clear', '2x Warm, with high cloud', 'A thunderstorm in the afternoon', 'Sweltering and still', 'Warm rain overnight', 'A dry wind full of dust'],
    ['3x Cool and bright', '3x Overcast and damp', '2x Steady rain', 'Gales', 'Thick fog all morning', 'The first frost at dawn'],
    ['3x Bitter cold under clear skies', '2x Grey and freezing', 'Snow showers', 'Heavy snow, slow going', 'Freezing fog', 'Sleet and wind', 'A thaw: mud everywhere']];
  function pickW(list) {
    const rs = list.map(l => { const m = l.match(/^(\d+)x (.*)$/); return m ? { w: +m[1], t: m[2] } : { w: 1, t: l }; });
    let k = Math.random() * rs.reduce((a, x) => a + x.w, 0);
    for (const x of rs) { k -= x.w; if (k < 0) return x.t; }
    return rs[0].t;
  }
  // the weather for the calendar log: same weather on days in a row is said once
  function weatherLine(days) {
    const runs = [];
    for (const x of days) { const l = runs[runs.length - 1]; if (l && l.t === x.weather) l.n++; else runs.push({ t: x.weather, n: 1 }); }
    const parts = runs.map(r => r.n > 1 ? `${r.t.replace(/\.$/, '')} (${r.n} days)` : r.t.replace(/\.$/, ''));
    let out = '';
    for (const p of parts) { const nx = out ? `${out}; ${p}` : p; if (nx.length > 240) return out + '; and so on'; out = nx; }
    return out;
  }
  function span(a, b, aspect) { const dx = a.x - b.x, dy = (a.y - b.y) * (aspect || 1); return Math.sqrt(dx * dx + dy * dy); }
  function milesPer(mapId) {
    const S = scales.get(mapId); if (!S) return null;
    const a = pinOf(S.a), b = pinOf(S.b); if (!a || !b) return null;
    const d = span(a, b, S.aspect); return d > 0 ? Number(S.miles) / d : null;
  }
  function routeMiles(mapId, path) {
    const per = milesPer(mapId); if (per == null) return null;
    const S = scales.get(mapId); let d = 0;
    for (let i = 1; i < path.length; i++) { const a = pinOf(path[i - 1]), b = pinOf(path[i]); if (a && b) d += span(a, b, S.aspect); }
    return d * per;
  }
  const milesText = m => m == null ? '' : m >= 100 ? `${Math.round(m)} miles` : `${Math.round(m * 10) / 10} miles`;
  function routeTools(r, figOf) {
    const R = routes.get(r.id);
    const names = R ? R.path.map(id => { const p = pinOf(id); const e = p && byId(p.entry_id); return e ? e.name : '?'; }) : [];
    const S = scales.get(r.id), sa = S && pinOf(S.a), sb2 = S && pinOf(S.b);
    const scaleLine = S && sa && sb2 ? `Scale: ${(byId(sa.entry_id) || {}).name || '?'} to ${(byId(sb2.entry_id) || {}).name || '?'} is ${milesText(Number(S.miles))}.` : 'No scale set yet.';
    const close = () => { routes.delete(r.id); render(); };
    if (!R) return el('div', { class: 'at-route' },
      el('button', { type: 'button', class: 'mini', onclick: () => { routes.set(r.id, { mode: 'measure', path: [], days: '', camp: '' }); render(); } }, 'Measure a route'),
      admin() ? el('button', { type: 'button', class: 'mini', onclick: () => { routes.set(r.id, { mode: 'scale', path: [], miles: S ? String(S.miles) : '' }); render(); } }, S ? 'Change the scale' : 'Set the scale') : null,
      el('span', { class: 'bs-fine' }, scaleLine));
    if (R.mode === 'scale') {
      const save = async () => {
        const miles = Number(R.miles);
        if (R.path.length !== 2 || !(miles > 0)) { msg = 'Pick two pins, then type the miles between them.'; render(); return; }
        const fig = figOf && figOf(), img = fig && fig.querySelector('img'), aspect = img && img.naturalWidth ? img.naturalHeight / img.naturalWidth : 1;
        busy = true; render();
        const res = await sb().from('atlas_scale').upsert({ map_id: r.id, a: R.path[0], b: R.path[1], miles, aspect, updated_at: new Date().toISOString() });
        busy = false;
        if (res.error) { msg = /atlas_scale|does not exist|schema cache/i.test(String(res.error.message)) ? 'Run the latest supabase/setup.sql to switch on map scales.' : friendly(res.error); render(); return; }
        scales.set(r.id, { map_id: r.id, a: R.path[0], b: R.path[1], miles, aspect });
        msg = 'Saved the scale.'; routes.delete(r.id); render();
      };
      return el('div', { class: 'at-route on' },
        el('p', { class: 'bs-fine' }, R.path.length < 2 ? `Click two pins you know the distance between${R.path.length ? ` (${names[0]}, then one more)` : ''}.` : `${names[0]} to ${names[1]}:`),
        R.path.length === 2 ? el('label', { class: 'at-miles' }, el('input', { type: 'number', min: '0', step: 'any', inputmode: 'decimal', value: R.miles, 'aria-label': 'Miles between them', oninput: e => { R.miles = e.target.value; } }), ' miles') : null,
        R.path.length === 2 ? el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: save }, 'Save the scale') : null,
        R.path.length ? el('button', { type: 'button', class: 'mini', onclick: () => { R.path = []; render(); } }, 'Start again') : null,
        el('button', { type: 'button', class: 'mini', onclick: close }, 'Cancel'));
    }
    const total = routeMiles(r.id, R.path);
    const camps = CAL() ? CAL().camps() : [];
    if (!R.camp && camps.length) R.camp = (camps.find(c => CAL().get(c.id)) || camps[0]).id;
    const pace = PACES[R.pace || 'foot'] || PACES.foot;
    const guess = total != null && total > 0 ? Math.max(1, Math.ceil(total / pace[1])) : null;
    const dayCount = () => { const d = parseInt(R.days, 10); return d >= 0 ? d : guess; };
    const travel = async () => {
      const days = dayCount();
      if (!(days >= 0)) { msg = 'Type how many days the journey takes.'; render(); return; }
      if (!R.camp || !CAL().get(R.camp)) { msg = 'Start that campaign’s calendar first (Party → Calendar).'; render(); return; }
      const last = pinOf(R.path[R.path.length - 1]), e = last && byId(last.entry_id);
      const road = R.road && R.road.camp === R.camp && R.road.days.length === days ? R.road : null;
      const wx = road ? weatherLine(road.days) : '';
      const text = `Travelled ${names.join(' → ')}${total != null ? ` (${milesText(total)})` : ''}, ${days} day${days === 1 ? '' : 's'}${wx ? `. Weather: ${wx}` : ''}`;
      busy = true; render();
      const ok = await CAL().advance(R.camp, days, text.slice(0, 400), e ? { map: r.id, entry: e.id, name: e.name } : undefined);
      busy = false;
      const met = road ? road.days.filter(x => x.enc) : [];
      if (ok && met.length) {
        // what happens on the road goes on the Session screen's prep list, for the DM only
        try { window.dispatchEvent(new CustomEvent('hb-prep', { detail: { campaign: R.camp, items: met.map(x => ({ kind: 'fight', text: `On the road to ${names[names.length - 1]}, day ${x.n}: ${x.enc}` })) } })); } catch (er) { /* older browsers */ }
      }
      msg = ok ? `${text.split('. Weather:')[0]}. The calendar has moved on.${met.length ? ` ${met.length === 1 ? 'One thing' : met.length + ' things'} on the road ${met.length === 1 ? 'is' : 'are'} on the prep list on the Session screen.` : ''}` : 'The calendar couldn’t be moved on.';
      if (ok) routes.delete(r.id);
      render();
    };
    // the road, day by day: weather from the DM's Weather table (or the season's), and encounters from a table
    const TB = H.tables && H.tables();
    const tbls = TB ? TB.list() || [] : [];
    if (R.enc === undefined && tbls.length) { const t = tbls.find(x => /road encounter/i.test(x.name)) || tbls.find(x => /encounter/i.test(x.name)); R.enc = t ? t.id : ''; }
    const rollRoad = () => {
      const days = dayCount();
      if (!(days >= 1)) { msg = 'Type how many days the journey takes first.'; render(); return; }
      if (!R.camp || !CAL().get(R.camp)) { msg = 'Start that campaign’s calendar first (Party → Calendar).'; render(); return; }
      const start = CAL().today(R.camp), wT = TB && TB.byName ? TB.byName('Weather') : null, eT = tbls.find(x => x.id === R.enc);
      const every = Number(R.chance) || 2;
      const out = [];
      for (let i = 1; i <= Math.min(days, 60); i++) {
        const P = CAL().parts(start + i);
        const weather = wT ? TB.rollText(wT) : pickW(WEATHER[P.s] || WEATHER[0]);
        let enc = '';
        if (eT && Math.random() < 1 / every) { enc = TB.rollText(eT); if (/^nothing\b/i.test(enc)) enc = ''; }
        out.push({ n: i, date: `${P.weekday} ${P.d} ${P.month}`, weather, enc });
      }
      R.road = { camp: R.camp, days: out, own: !!wT };
      render();
    };
    return el('div', { class: 'at-route on' },
      el('p', { class: 'bs-fine' }, R.path.length ? names.join(' → ') : 'Click the pins along the way, in order.'),
      R.path.length > 1 ? el('p', { class: 'at-total' }, total != null ? milesText(total) : 'Your DM hasn’t set this map’s scale yet, so there are no miles to show.') : null,
      el('div', { class: 'at-routebtns' },
        R.path.length ? el('button', { type: 'button', class: 'mini', onclick: () => { R.path.pop(); render(); } }, 'Undo the last pin') : null,
        R.path.length ? el('button', { type: 'button', class: 'mini', onclick: () => { R.path = []; render(); } }, 'Clear') : null,
        el('button', { type: 'button', class: 'mini', onclick: close }, 'Done')),
      admin() && CAL() && R.path.length > 1 ? el('div', { class: 'at-travel' },
        camps.length > 1 ? el('select', { class: 'select', 'aria-label': 'Campaign that travels', onchange: e => { R.camp = e.target.value; } }, ...camps.map(c => el('option', { value: c.id, selected: c.id === R.camp || null }, c.name))) : null,
        el('select', { class: 'select', 'aria-label': 'How they travel', onchange: e => { R.pace = e.target.value; R.road = null; render(); } },
          ...Object.entries(PACES).map(([k, p]) => el('option', { value: k, selected: (R.pace || 'foot') === k || null }, `${p[0]}, ${p[1]} miles a day`))),
        el('label', {}, el('input', { type: 'number', min: '0', inputmode: 'numeric', value: R.days, 'aria-label': 'Days the journey takes', placeholder: guess != null ? String(guess) : 'days', oninput: e => { R.days = e.target.value; R.road = null; const t = e.target.closest('.at-travel'); const b = t && t.querySelector('.trv-road'); if (b) b.remove(); } }), ' days'),
        el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: travel }, 'Travel'),
        el('span', { class: 'bs-fine' }, guess != null && R.days === '' ? `About ${guess} day${guess === 1 ? '' : 's'} at that pace. Travel moves the calendar on and marks where the party is.` : 'Moves the calendar on and marks where the party is.'),
        el('div', { class: 'trv-opts' },
          tbls.length ? el('select', { class: 'select', 'aria-label': 'Encounters on the road from', onchange: e => { R.enc = e.target.value; } },
            el('option', { value: '' }, 'No encounters'), ...tbls.map(t => el('option', { value: t.id, selected: R.enc === t.id || null }, `Encounters: ${t.name}`))) : null,
          tbls.length ? el('select', { class: 'select', 'aria-label': 'How often', onchange: e => { R.chance = e.target.value; } },
            ...[['1', 'every day'], ['2', '1 day in 2'], ['3', '1 day in 3'], ['6', '1 day in 6']].map(([v, t]) => el('option', { value: v, selected: String(R.chance || 2) === v || null }, t))) : null,
          el('button', { type: 'button', class: 'btn small', onclick: rollRoad }, R.road ? 'Roll the road again' : 'Roll the road'),
          tbls.length ? null : el('span', { class: 'bs-fine' }, 'Weather by season. Add roll tables (DM → Roll tables) to roll encounters too.')),
        R.road && R.road.camp === R.camp ? el('ol', { class: 'trv-road', 'aria-label': 'The road, day by day' }, ...R.road.days.map(x => el('li', {},
          el('span', { class: 'trv-day' }, `Day ${x.n}`, el('span', { class: 'bs-fine' }, ` · ${x.date}`)),
          el('span', { class: 'trv-wx' }, x.weather),
          x.enc ? el('span', { class: 'trv-enc' }, el('strong', {}, 'On the road: '), x.enc) : null))) : null,
        R.road && R.road.camp === R.camp ? el('p', { class: 'bs-fine' }, `The weather goes into the calendar's log for the party to read${R.road.own ? ' (from your Weather table)' : ''}; what happens on the road goes on your prep list on the Session screen, where only you see it.`) : null) : null);
  }
  // the route drawn over the map
  function routeLine(r) {
    const R = routes.get(r.id); if (!R || R.path.length < 1) return null;
    const pts = R.path.map(pinOf).filter(Boolean);
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'at-routeline'); svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
    const pl = document.createElementNS(NS, 'polyline');
    pl.setAttribute('points', pts.map(p => `${p.x},${p.y}`).join(' ')); pl.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.append(pl);
    return svg;
  }
  // where each campaign's party is (from the calendar), as a mark on that pin
  const heresOn = r => (CAL() ? CAL().heres() : []).filter(h => h.map === r.id);

  /* ---------- moving pins (DM, while editing a map's pins) ----------
     Drag a pin, or press Move in the list and click the new spot, or select a pin and nudge it with the arrow keys
     (Shift for bigger steps). The spot saves when you let go. Distances follow the pins: the scale's miles stay the
     same between its two places, so moving one of them changes how far everything else on the map is. */
  const isScalePin = (mapId, id) => { const S = scales.get(mapId); return !!S && (S.a === id || S.b === id); };
  const clampPct = v => Math.max(0, Math.min(100, Math.round(v * 10) / 10));
  async function movePin(r, id, x, y) {
    const p = pinOf(id); if (!p) return;
    const was = { x: p.x, y: p.y };
    p.x = clampPct(x); p.y = clampPct(y);
    if (p.x === was.x && p.y === was.y) { render(); return; }
    render();
    const res = await sb().from('atlas_pins').update({ x: p.x, y: p.y }).eq('id', id);
    if (res.error) { p.x = was.x; p.y = was.y; msg = friendly(res.error); render(); return; }
    msg = isScalePin(r.id, id) ? 'Moved. This pin sets the map’s scale, so distances on this map now follow its new spot.' : '';
    render();
  }
  function dragPins(r, box) {
    let drag = null, nudge = null;
    const at = ev => { const b = box.getBoundingClientRect(); return { x: (ev.clientX - b.left) / b.width * 100, y: (ev.clientY - b.top) / b.height * 100 }; };
    box.addEventListener('pointerdown', ev => {
      const a = ev.target.closest('.at-pin:not(.draft)'); if (!a || ev.button > 0) return;
      ev.preventDefault();
      drag = { a, id: a.dataset.pin, sx: ev.clientX, sy: ev.clientY, moved: false };
      a.setPointerCapture(ev.pointerId);
    });
    box.addEventListener('pointermove', ev => {
      if (!drag) return;
      if (!drag.moved && Math.hypot(ev.clientX - drag.sx, ev.clientY - drag.sy) < 4) return;
      drag.moved = true; drag.a.classList.add('dragging');
      const q = at(ev); drag.a.style.left = clampPct(q.x) + '%'; drag.a.style.top = clampPct(q.y) + '%';
    });
    const end = ev => {
      if (!drag) return;
      const d = drag; drag = null; d.a.classList.remove('dragging');
      if (!d.moved) { pinMove = ''; d.a.focus(); return; }
      const q = at(ev); movePin(r, d.id, q.x, q.y);
    };
    box.addEventListener('pointerup', end); box.addEventListener('pointercancel', ev => { if (drag) { drag = null; render(); } });
    box.addEventListener('keydown', ev => {
      const a = ev.target.closest && ev.target.closest('.at-pin'); if (!a) return;
      const step = ev.shiftKey ? 2 : 0.5, k = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[ev.key];
      if (!k) return;
      ev.preventDefault();
      const p = pinOf(a.dataset.pin); if (!p) return;
      const nx = clampPct(parseFloat(a.style.left) + k[0]), ny = clampPct(parseFloat(a.style.top) + k[1]);
      a.style.left = nx + '%'; a.style.top = ny + '%';
      clearTimeout(nudge); nudge = setTimeout(() => movePin(r, p.id, nx, ny).then(() => { const b = document.querySelector(`.at-mapbox.placing [data-pin="${p.id}"]`); if (b) b.focus(); }), 600);
    });
  }

  // bare: for the table screen (no tools, and only what players may see, even when the DM is signed in)
  function mapFigure(r, opts) {
    const bare = !!(opts && opts.bare);
    const isPlacing = !bare && admin() && placing === r.id;
    const { all, shown, only } = mapPins(r, bare);
    const names = namesOn(r, shown.length);
    const src = pictureOf(r);
    if (!src) { signPictures(); return el('figure', { class: 'at-img at-map' }, el('p', { class: 'd-note' }, 'Opening the picture…')); }
    const img = el('img', { src, alt: all.length ? `Map: ${r.name}` : r.name, loading: 'lazy', referrerpolicy: 'no-referrer', draggable: 'false',
      onerror: ev => { const f = ev.target.closest('figure'); if (f) f.replaceChildren(el('p', { class: 'd-note' }, 'The picture couldn’t be loaded.')); } });
    let fig = null;
    const hover = (id, on) => lightUp(fig, id, on);
    const RT = !bare && !isPlacing ? routes.get(r.id) : null;
    const box = el('div', { class: 'at-mapbox' + (isPlacing ? ' placing' : '') + (names ? ' names' : '') + (RT ? ' routing' : ''),
      onclick: RT ? ev => {
        const a = ev.target.closest('.at-pin'); if (!a) return;
        ev.preventDefault(); ev.stopPropagation();
        const id = a.dataset.pin;
        if (RT.mode === 'scale') { if (RT.path.length >= 2) RT.path = []; if (!RT.path.includes(id)) RT.path.push(id); }
        else if (RT.path[RT.path.length - 1] !== id) RT.path.push(id);
        render();
      } : isPlacing ? ev => {
        const onPin = ev.target.closest('.at-pin');
        if (onPin) { ev.preventDefault(); return; }   // while editing, a pin is moved, not opened
        const b = ev.currentTarget.getBoundingClientRect();
        const at = { x: Math.round((ev.clientX - b.left) / b.width * 1000) / 10, y: Math.round((ev.clientY - b.top) / b.height * 1000) / 10 };
        if (pinMove) { const id = pinMove; pinMove = ''; movePin(r, id, at.x, at.y); return; }
        pinDraft = at;
        render();
      } : null },
      img,
      ...(isPlacing ? all : shown).map(x => pinEl(x, hover)),
      isPlacing && pinDraft ? el('span', { class: 'at-pin draft', style: `left:${pinDraft.x}%;top:${pinDraft.y}%`, 'aria-hidden': 'true' }) : null,
      RT ? routeLine(r) : null,
      ...heresOn(r).map(h => { const p = pins.find(x => x.map_id === r.id && x.entry_id === h.entry); return p ? el('span', { class: 'at-here', style: `left:${p.x}%;top:${p.y}%`, title: `${h.name} is here` }, el('span', { class: 'lbl' }, `${h.name} is here`)) : null; }));
    if (RT) for (const a of box.querySelectorAll('.at-pin')) { const k = RT.path.indexOf(a.dataset.pin); if (k >= 0) a.classList.add('inroute'); }
    if (isPlacing) dragPins(r, box);
    const kids = [box];

    if (!isPlacing && !bare) {
      const kindsHere = KINDS.filter(([k]) => all.some(x => x.e.kind === k));
      const tools = el('div', { class: 'at-maptools' },
        el('button', { type: 'button', class: 'mini', onclick: ev => openZoom(r, ev.currentTarget) }, 'Enlarge'),
        all.length ? el('button', { type: 'button', class: 'mini', 'aria-pressed': String(names), onclick: () => { mapNames.set(r.id, !names); render(); } }, names ? 'Hide the names' : 'Show all names') : null,
        kindsHere.length > 1 ? el('div', { class: 'at-kinds at-mapkinds', role: 'group', 'aria-label': 'Pins to show' },
          el('button', { type: 'button', class: 'at-kind' + (!only ? ' on' : ''), 'aria-pressed': String(!only), onclick: () => { mapOnly.delete(r.id); render(); } }, 'All pins', el('span', { class: 'n' }, String(all.length))),
          ...kindsHere.map(([k, pl]) => { const c = all.filter(x => x.e.kind === k).length; return el('button', { type: 'button', class: 'at-kind' + (only === k ? ' on' : ''), 'aria-pressed': String(only === k), onclick: () => { if (only === k) mapOnly.delete(r.id); else mapOnly.set(r.id, k); render(); } }, pl, el('span', { class: 'n' }, String(c))); })) : null);
      kids.push(tools);
      if (all.length >= 2) kids.push(routeTools(r, () => fig));
      const keyLine = x => el('li', { 'data-pin': x.p.id },
          el('a', { href: `#tab=atlas&ent=${encodeURIComponent(x.e.id)}`, class: x.e.revealed ? null : 'hid',
            onmouseenter: () => hover(x.p.id, true), onmouseleave: () => hover(x.p.id, false), onfocus: () => hover(x.p.id, true), onblur: () => hover(x.p.id, false) },
            el('span', { class: 'num' }, String(x.n)), el('span', { class: 'nm' }, x.e.name), x.e.revealed ? null : el('span', { class: 'bs-fine' }, ' (hidden)')));
      const keyKinds = KINDS.filter(([k]) => shown.some(x => x.e.kind === k));
      if (shown.length) kids.push(el('div', { class: 'at-key', role: 'group', 'aria-label': 'On this map' },
        ...keyKinds.map(([k, pl]) => el('div', { class: 'at-keyg' },
          keyKinds.length > 1 ? el('h3', { class: 'at-keyh' }, pl) : null,
          el('ol', {}, ...shown.filter(x => x.e.kind === k).map(keyLine))))));
    }

    if (bare && shown.length) kids.push(el('ol', { class: 'at-key' }, ...shown.map(x => el('li', {}, el('span', { class: 'num' }, String(x.n)), el('span', { class: 'nm' }, x.e.name)))));
    if (admin() && !bare) {
      if (!isPlacing) kids.push(el('div', { class: 'at-mapbar' }, el('button', { type: 'button', class: 'mini', onclick: () => { placing = r.id; pinDraft = null; pinPick = ''; render(); } }, all.length ? `Edit the pins (${all.length})` : 'Use as a map: place pins')));
      else {
        const others = rows.filter(x => x.id !== r.id);
        const addPin = async () => {
          if (!pinDraft || !pinPick) return;
          busy = true; render();
          const res = await sb().from('atlas_pins').insert({ map_id: r.id, entry_id: pinPick, x: pinDraft.x, y: pinDraft.y });
          busy = false;
          if (res.error) { msg = /atlas_pins|does not exist|schema cache/i.test(String(res.error.message)) ? 'Run the latest supabase/setup.sql to switch on map pins.' : friendly(res.error); render(); return; }
          pinDraft = null; pinPick = ''; msg = ''; await load(true);
        };
        kids.push(el('div', { class: 'at-mapbar placing' },
          el('p', { class: 'bs-fine' }, pinMove ? `Click the picture where ${(all.find(x => x.p.id === pinMove) || { e: { name: 'the pin' } }).e.name} should go.`
            : pinDraft ? 'Which entry goes here?' : 'Click the picture where a new pin should go, or drag a pin to move it (arrow keys nudge a selected pin). Players see a pin once both this map and its entry are revealed.'),
          pinMove ? el('button', { type: 'button', class: 'mini', onclick: () => { pinMove = ''; render(); } }, 'Don’t move it') : null,
          pinDraft ? el('div', { class: 'at-pinadd' },
            el('select', { class: 'select', 'aria-label': 'Entry for this pin', onchange: e => { pinPick = e.target.value; } },
              el('option', { value: '' }, 'Pick an entry…'), ...others.map(x => el('option', { value: x.id, selected: pinPick === x.id }, `${x.name}${x.revealed ? '' : ' (hidden)'}`))),
            el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: addPin }, 'Pin it'),
            el('button', { type: 'button', class: 'mini', onclick: () => { pinDraft = null; render(); } }, 'Not there')) : null,
          all.length ? el('ul', { class: 'at-pinlist' }, ...all.map(x => el('li', { 'data-pin': x.p.id, onmouseenter: () => hover(x.p.id, true), onmouseleave: () => hover(x.p.id, false) },
            el('span', {}, `${x.n}. ${x.e.name}`, isScalePin(r.id, x.p.id) ? el('span', { class: 'bs-fine' }, ' · sets the scale') : null),
            el('span', { class: 'at-pinbtns' },
            el('button', { type: 'button', class: 'mini', 'aria-label': `Move the pin for ${x.e.name}`, 'aria-pressed': String(pinMove === x.p.id), disabled: busy, onclick: () => { pinMove = pinMove === x.p.id ? '' : x.p.id; pinDraft = null; render(); } }, pinMove === x.p.id ? 'Moving…' : 'Move'),
            el('button', { type: 'button', class: 'mini', 'aria-label': `Remove the pin for ${x.e.name}`, disabled: busy, onclick: async () => { busy = true; render(); const res = await sb().from('atlas_pins').delete().eq('id', x.p.id); busy = false; if (res.error) { msg = friendly(res.error); render(); return; } await load(true); } }, 'Remove'))))) : null,
          el('button', { type: 'button', class: 'btn small', onclick: () => { placing = ''; pinDraft = null; pinMove = ''; render(); } }, 'Done')));
      }
    }
    fig = el('figure', { class: 'at-img at-map' }, ...kids);
    return fig;
  }

  /* ---------- the map full screen, with zoom ----------
     Built straight into the page (not through render()), so zooming and panning keep their place.
     Drag or swipe to move around; pinch, Ctrl + scroll, or the + and − buttons to zoom. */
  let zoomClose = null;
  function openZoom(r, opener) {
    if (zoomClose) zoomClose();
    const { shown } = mapPins(r);
    let names = namesOn(r, shown.length), z = 1;
    const MIN = 1, MAX = 6;
    // 100% shows the whole map in the window
    const fitW = () => { const a = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1.5; return Math.max(1, Math.min(pane.clientWidth, pane.clientHeight * a)); };
    const img = el('img', { src: pictureOf(r), alt: `Map: ${r.name}`, draggable: 'false', referrerpolicy: 'no-referrer' });
    const box = el('div', { class: 'at-mapbox' + (names ? ' names' : '') }, img, ...shown.map(x => pinEl(x, null)));
    const pane = el('div', { class: 'at-zoompane', tabindex: '0', 'aria-label': 'The map: drag to move around' }, box);
    const pct = el('span', { class: 'at-zoompct', 'aria-live': 'polite' }, '100%');
    const nameBtn = el('button', { type: 'button', class: 'mini', 'aria-pressed': String(names) }, names ? 'Hide the names' : 'Show all names');
    const closeBtn = el('button', { type: 'button', class: 'btn small' }, 'Close');
    const outBtn = el('button', { type: 'button', class: 'btn small at-zb', 'aria-label': 'Zoom out' }, '−');
    const inBtn = el('button', { type: 'button', class: 'btn small at-zb', 'aria-label': 'Zoom in' }, '+');
    const wrap = el('div', { class: 'at-zoom', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Map: ${r.name}` },
      el('div', { class: 'at-zoombar' }, el('strong', { class: 'at-zoomt' }, r.name), outBtn, pct, inBtn, nameBtn, closeBtn), pane);

    // zoom about a point in the pane (default: its centre), keeping that point still
    function setZoom(nz, cx, cy) {
      nz = Math.max(MIN, Math.min(MAX, nz));
      const pr = pane.getBoundingClientRect();
      if (cx == null) { cx = pr.width / 2; cy = pr.height / 2; }
      const fx = (pane.scrollLeft + cx) / box.offsetWidth, fy = (pane.scrollTop + cy) / box.offsetHeight;
      z = nz; box.style.width = Math.round(fitW() * z) + 'px';
      pane.scrollLeft = fx * box.offsetWidth - cx; pane.scrollTop = fy * box.offsetHeight - cy;
      pct.textContent = Math.round(z * 100) + '%';
      outBtn.disabled = z <= MIN; inBtn.disabled = z >= MAX;
    }
    outBtn.onclick = () => setZoom(z / 1.5);
    inBtn.onclick = () => setZoom(z * 1.5);
    nameBtn.onclick = () => { names = !names; box.classList.toggle('names', names); nameBtn.setAttribute('aria-pressed', String(names)); nameBtn.textContent = names ? 'Hide the names' : 'Show all names'; };
    pane.addEventListener('wheel', ev => {
      if (!ev.ctrlKey && !ev.metaKey) return;   // plain scrolling moves around; Ctrl + scroll (or a trackpad pinch) zooms
      ev.preventDefault();
      const pr = pane.getBoundingClientRect();
      setZoom(z * Math.exp(-ev.deltaY * 0.0025), ev.clientX - pr.left, ev.clientY - pr.top);
    }, { passive: false });
    // drag to pan (mouse, pen or one finger); two fingers pinch to zoom
    const pts = new Map(); let moved = 0, pinch = null;
    pane.addEventListener('pointerdown', ev => { if (ev.button > 0) return; pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); moved = pts.size > 1 ? 99 : 0; pinch = null; });
    pane.addEventListener('pointermove', ev => {
      const was = pts.get(ev.pointerId); if (!was) return;
      if (pts.size === 1) {
        const dx = ev.clientX - was.x, dy = ev.clientY - was.y;
        moved += Math.abs(dx) + Math.abs(dy);
        if (moved > 4) { pane.scrollLeft -= dx; pane.scrollTop -= dy; if (!pane.hasPointerCapture(ev.pointerId)) pane.setPointerCapture(ev.pointerId); }
        pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      } else if (pts.size === 2) {
        pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), pr = pane.getBoundingClientRect();
        const mx = (a.x + b.x) / 2 - pr.left, my = (a.y + b.y) / 2 - pr.top;
        if (pinch) { setZoom(z * d / pinch.d, mx, my); pane.scrollLeft -= mx - pinch.mx; pane.scrollTop -= my - pinch.my; }
        pinch = { d, mx, my };
      }
    });
    const up = ev => { pts.delete(ev.pointerId); if (pts.size < 2) pinch = null; };
    pane.addEventListener('pointerup', up); pane.addEventListener('pointercancel', up);
    pane.addEventListener('click', ev => { if (moved > 4) { ev.preventDefault(); ev.stopPropagation(); } }, true);   // a drag isn't a click on a pin
    pane.addEventListener('keydown', ev => {
      const step = 60;
      if (ev.key === '+' || ev.key === '=') { setZoom(z * 1.5); ev.preventDefault(); }
      else if (ev.key === '-' || ev.key === '_') { setZoom(z / 1.5); ev.preventDefault(); }
      else if (ev.key === 'ArrowLeft') { pane.scrollLeft -= step; ev.preventDefault(); }
      else if (ev.key === 'ArrowRight') { pane.scrollLeft += step; ev.preventDefault(); }
      else if (ev.key === 'ArrowUp') { pane.scrollTop -= step; ev.preventDefault(); }
      else if (ev.key === 'ArrowDown') { pane.scrollTop += step; ev.preventDefault(); }
    });

    const onKey = ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); return; }
      if (ev.key === 'Tab') {   // keep Tab inside the dialog
        const f = [...wrap.querySelectorAll('button:not([disabled]), a[href], [tabindex="0"]')];
        if (!f.length) return;
        const i = f.indexOf(document.activeElement);
        if (ev.shiftKey && i <= 0) { f[f.length - 1].focus(); ev.preventDefault(); }
        else if (!ev.shiftKey && i === f.length - 1) { f[0].focus(); ev.preventDefault(); }
      }
    };
    const onHash = () => close(true);
    function close(navigating) {
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('resize', onResize);
      document.documentElement.classList.remove('at-zooming');
      wrap.remove(); zoomClose = null;
      if (!navigating && opener && opener.isConnected) opener.focus();
    }
    closeBtn.onclick = () => close();
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('hashchange', onHash);
    document.documentElement.classList.add('at-zooming');
    document.body.append(wrap);
    zoomClose = close;
    const start = () => setZoom(1);
    const onResize = () => setZoom(z);
    window.addEventListener('resize', onResize);
    if (img.complete) start(); else img.addEventListener('load', start, { once: true });
    closeBtn.focus();
  }

  // the maps this entry is pinned on
  function onMaps(r) {
    const maps = [...new Set(pins.filter(p => p.entry_id === r.id).map(p => p.map_id))].map(byId).filter(Boolean);
    return maps.length ? el('section', { class: 'd-section' }, el('h2', {}, 'On the map'),
      el('div', { class: 'at-back' }, ...maps.map(m => el('a', { class: 'at-link', href: `#tab=atlas&ent=${encodeURIComponent(m.id)}` }, m.name)))) : null;
  }

  function onEscape() {
    if (pinMove) { pinMove = ''; render(); return true; }
    if (placing) { placing = ''; pinDraft = null; render(); return true; }
    if (edit) { edit = null; msg = ''; go({ ent: state.ent === 'new' ? '' : state.ent }, true); return true; }
    if (state.ent) { go({ ent: '' }, true); return true; }
    return false;
  }

  // site search: revealed entries for players, everything for the DM (whatever the database sent)
  function siteHits(q) {
    if (!rows) { if (user() && !loading && !loadErr) load(); return []; }
    const n = norm(q.trim());
    if (!n) return [];
    return rows.filter(r => hay(r).includes(n)).slice(0, 12);
  }

  // for the session screen
  const api = {
    rows: () => rows,
    // a map's picture, for the battle map (null until the list and its private link are ready)
    picture: id => { if (rows === null && !loading) load(); const r = byId(id); if (!r || !hasPicture(r)) return null; const u = pictureOf(r); if (!u) signPictures(); return u; },
    load: force => load(force),
    reveal: async (id, on) => {
      const res = await sb().from('atlas').update({ revealed: on }).eq('id', id);
      if (res.error) return friendly(res.error);
      await load(true);
      const r = byId(id);
      return on ? `Revealed ${r ? r.name : 'it'}. Players can read it now.` : `Hidden ${r ? r.name : 'it'} from players again.`;
    },
  };

  // a revealed map, for the table screen
  function figure(id, opts) {
    const r = byId(id);
    if (!r || !r.revealed || !hasPicture(r)) return null;
    return mapFigure(r, opts);
  }

  return { init, renderList, renderDetail, onEscape, siteHits, KIND, api, figure };
};
