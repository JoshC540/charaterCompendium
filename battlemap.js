/* Battle maps, on the table screen. The DM switches the table screen from a picture to a battle map: an encounter map
   (uploaded here, or a revealed atlas map) with a grid lined up on it and tokens on top.
   Players move their own character's token; the DM moves anything. Everyone can measure with the ruler and place
   spell templates. The DM paints fog over what the party hasn't seen and can keep enemies hidden until they appear.
   Clicking a token opens its card: your own character's live sheet (HP, statuses, spell uses, the dice), the other
   characters' health, or, for the DM, anyone's sheet and the token's settings.
   Everything goes through the database's rules (supabase/setup.sql): players never receive hidden tokens, and they
   can only move their own. Fog is a cover drawn over the picture, not a lock: it's for the table, not for secrets. */
window.HandbookBattle = function (H) {
  'use strict';
  const { el, Notes } = H;
  const DB = H.DB || { items: [], byId: new Map() };
  const render = () => H.render();
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missing = e => /does not exist|schema cache|relation .* not|could not find the function/i.test(String((e && e.message) || e || ''));
  const SETUP = 'Run the latest supabase/setup.sql in the Supabase SQL editor, then reload.';
  const NS = 'http://www.w3.org/2000/svg';
  const sv = (tag, a = {}) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) if (v != null) n.setAttribute(k, v); return n; };
  const lsGet = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* this visit only */ } };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const now = () => new Date().toISOString();

  const KIND_LABEL = { pc: 'Character', foe: 'Enemy', npc: 'Ally or NPC', marker: 'Marker' };
  const KIND_COLOUR = { pc: '#a07629', foe: '#8e2a1c', npc: '#23537a', marker: '#57402c' };
  const SIZES = [[1, 'Medium or small (1 square)'], [2, 'Large (2 × 2)'], [3, 'Huge (3 × 3)'], [4, 'Gargantuan (4 × 4)'], [6, 'Colossal (6 × 6)']];
  const SHAPES = [['circle', 'Circle', 'radius'], ['cone', 'Cone', 'long'], ['line', 'Line', 'long'], ['cube', 'Square', 'across']];
  const FEET = [5, 10, 15, 20, 25, 30, 40, 50, 60, 90, 120];
  const TPL_COLOURS = ['#8e2a1c', '#23537a', '#3a6340', '#5b3a7c', '#9a6510', '#2f6a66', '#a0522d'];
  const tplColour = by => { let h = 0; for (const ch of String(by || '')) h = (h * 31 + ch.charCodeAt(0)) | 0; return TPL_COLOURS[Math.abs(h) % TPL_COLOURS.length]; };

  /* ================= the data ================= */
  // maps: this campaign's battle maps; data: { on, map, templates, v }; tokens: the map that's up; chars: the party
  const S = { camp: '', maps: null, data: null, tokens: [], chars: null, err: '', busy: false, key: '', fight: null, loadedFor: '' };
  const pend = new Map();          // token id → time until which this device's move wins over what the server says
  let fog = null;                  // { map, base, flip: Set of "x,y" }, the current map's fog
  let fogDirty = false, fogT = 0, gridDirty = false, gridT = 0, visDirty = false, visT = 0, chan = null, chanCamp = '', flash = '', flashT = 0;

  const curMap = () => (S.maps || []).find(m => S.data && m.id === S.data.map) || null;
  const gridOf = m => {
    const g = (m && m.grid) || {};
    const size = clamp(Number(g.size) || 70, 10, 400);
    const mod = (v, n) => ((Number(v) || 0) % n + n) % n;
    return { size, ox: mod(g.ox, size), oy: mod(g.oy, size), feet: [5, 10].includes(Number(g.feet)) ? Number(g.feet) : 5, lines: g.lines !== false };
  };
  const mine = () => new Set((S.chars || []).filter(c => user() && c.owner_id === user().id).map(c => c.id));
  const canMove = t => admin() || ((t.kind === 'pc' || !!t.companion_id) && !!t.character_id && mine().has(t.character_id));
  // a companion's token (companions.js), linked to its card
  const compOf = t => t.companion_id && H.Comp ? H.Comp.get(t.companion_id) : null;
  const say = t => { flash = t; clearTimeout(flashT); flashT = setTimeout(() => { flash = ''; hintPaint(); }, 6000); hintPaint(); };

  async function load() {
    const c = S.camp;
    if (!c || !sb() || !user() || S.busy) return;
    S.busy = true;
    try {
      const cols = 'id, campaign_id, name, image_path, atlas_id, grid, fog, created_at';
      let [m, s] = await Promise.all([
        sb().from('battle_maps').select(VIS.missing ? cols : cols + ', vision').eq('campaign_id', c).order('created_at', { ascending: false }),
        sb().from('battle_state').select('data').eq('campaign_id', c).maybeSingle(),
      ]);
      // walls and light need the latest setup.sql; without it the maps still open
      if (m.error && !VIS.missing && /vision/i.test(String(m.error.message || ''))) {
        VIS.missing = true;
        m = await sb().from('battle_maps').select(cols).eq('campaign_id', c).order('created_at', { ascending: false });
      }
      if (c !== S.camp) return;
      const e = m.error || s.error;
      if (e) { S.err = missing(e) ? SETUP : friendly(e); S.maps = S.maps || []; S.loadedFor = c; refresh(); return; }
      const maps = m.data || [], data = (s.data && s.data.data) || {};
      let toks = [];
      if (data.map && maps.some(x => x.id === data.map)) {
        const t = await sb().from('battle_tokens').select('*').eq('map_id', data.map);
        if (c !== S.camp) return;
        toks = t.data || [];
      }
      if (S.chars === null) {
        const r = await sb().rpc('campaign_characters', { c });
        S.chars = r.error ? [] : (r.data || []);
      }
      S.err = '';
      apply(maps, data, toks);
    } catch (err) {
      S.err = friendly(err);
    } finally { S.busy = false; }
  }
  // take what the server says, keeping this device's changes that are still on their way
  function apply(maps, data, toks) {
    const t = Date.now();
    for (const x of toks) { const p = pend.get(x.id); if (p && p.until > t) { x.x = p.x; x.y = p.y; } }
    const old = curMap();
    if (old && gridDirty) { const nm = maps.find(m => m.id === old.id); if (nm) nm.grid = old.grid; }
    if (old && fogDirty) { const nm = maps.find(m => m.id === old.id); if (nm) nm.fog = old.fog; }
    if (old && visDirty) { const nm = maps.find(m => m.id === old.id); if (nm) nm.vision = old.vision; }
    S.loadedFor = S.camp;
    const key = JSON.stringify([maps, data, toks, S.chars]);
    if (key === S.key) return;   // nothing new: keep the objects the panels are holding
    S.key = key;
    const was = S.data && S.data.on;
    S.maps = maps; S.data = data; S.tokens = toks;
    const m = curMap();
    if (m && (!fog || fog.map !== m.id || !fogDirty)) {
      const f = m.fog || {};
      fog = { map: m.id, base: f.base === 'hidden' ? 'hidden' : 'clear', flip: new Set(Array.isArray(f.flip) ? f.flip.map(String) : []) };
      fogDirty = false;
    }
    playLoad(true);
    if (!!data.on !== !!was) render(); else refresh();
    setTimeout(checkPing, 0);
  }
  function refresh() { chrome(); paintStage(); }
  // the party's live HP, for the health rings (players can read each other's live sheets, not their characters)
  let playAt = 0;
  function playLoad(force) {
    if (!H.Play || (!force && Date.now() - playAt < 10000)) return;
    playAt = Date.now();
    const ids = S.tokens.filter(t => t.kind === 'pc' && t.character_id).map(t => t.character_id);
    if (ids.length) H.Play.load(ids);
    const owners = [...new Set(S.tokens.filter(t => t.companion_id && t.character_id).map(t => t.character_id))];
    if (owners.length && H.Comp) H.Comp.load(owners);
  }
  function poke() { clearTimeout(poke.t); poke.t = setTimeout(load, 120); }
  function listen() {
    if (chanCamp === S.camp || !sb() || !sb().channel) return;
    try { if (chan && sb().removeChannel) sb().removeChannel(chan); } catch (e) { /* gone already */ }
    chanCamp = S.camp; chan = null;
    const f = `campaign_id=eq.${S.camp}`;
    try {
      chan = sb().channel('battle-' + S.camp)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'battle_tokens', filter: f }, poke)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'battle_state', filter: f }, poke)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'battle_maps', filter: f }, poke)
        .subscribe();
    } catch (e) { chan = null; }
  }
  function stop() {
    try { if (chan && sb() && sb().removeChannel) sb().removeChannel(chan); } catch (e) { /* gone already */ }
    chan = null; chanCamp = '';
  }
  // called by the table screen's 4-second poll
  function poll(c) {
    if (c !== S.camp) { S.camp = c; S.maps = null; S.data = null; S.tokens = []; S.chars = null; S.key = ''; S.loadedFor = ''; fog = null; sel = ''; selTpl = ''; ruler = null; V.fitted = ''; }
    listen();
    load();
    playLoad(false);
  }
  const isOn = c => !!(S.camp === c && S.data && S.data.on);

  // the DM's changes to which map is up and whether the screen shows it (read first, so nobody's templates are lost)
  async function setState(patch) {
    const c = S.camp;
    const r0 = await sb().from('battle_state').select('data').eq('campaign_id', c).maybeSingle();
    if (r0.error) { const m = missing(r0.error) ? SETUP : friendly(r0.error); say(m); return m; }
    const data = { ...((r0.data && r0.data.data) || {}), ...patch, v: Date.now() };
    const r = await sb().from('battle_state').upsert({ campaign_id: c, data, updated_at: now() });
    if (r.error) { const m = missing(r.error) ? SETUP : friendly(r.error); say(m); return m; }
    S.key = ''; await load();
    return '';
  }
  /* Switching the battle map on. If the table screen is showing an atlas map (atlasId), that map goes up: the battle
     map already made from it, or a new one (then the Grid tool opens to line its squares up). */
  async function setOn(c, on, atlasId) {
    if (c !== S.camp) poll(c);
    if (!on || !atlasId) return setState({ on: !!on });
    const f = await sb().from('battle_maps').select('id').eq('campaign_id', c).eq('atlas_id', atlasId).order('created_at', { ascending: false }).limit(1);
    if (f.error) { const m = missing(f.error) ? SETUP : friendly(f.error); say(m); return m; }
    if (f.data && f.data.length) { V.fitted = ''; return setState({ on: true, map: f.data[0].id }); }
    const row = ((H.Atlas && H.Atlas.api && H.Atlas.api.rows()) || []).find(r => r.id === atlasId);
    if (!row) return setState({ on: true });
    const ins = await sb().from('battle_maps').insert({ campaign_id: c, name: row.name.slice(0, 120), atlas_id: atlasId }).select('id').single();
    if (ins.error) { const m = missing(ins.error) ? SETUP : friendly(ins.error); say(m); return m; }
    V.fitted = ''; tool = 'grid';
    const m = await setState({ on: true, map: ins.data.id });
    if (!m) say(`Put ${row.name} up as a battle map. Line the grid up with its squares, then press Move.`);
    return m;
  }
  const bump = () => setState({});   // players can't be told a token was hidden or removed: this makes them look again

  /* ================= pictures ================= */
  const signed = new Map();   // path → { url, until }
  let signing = false;
  async function sign(path) {
    if (signing || !sb() || !sb().storage) return;
    signing = true;
    try {
      const r = await sb().storage.from('battlemaps').createSignedUrl(path, 3600);
      if (r && r.data && r.data.signedUrl) { signed.set(path, { url: r.data.signedUrl, until: Date.now() + 3600 * 1000 }); paintStage(); }
    } catch (e) { /* no picture then */ }
    signing = false;
  }
  function srcOf(m) {
    if (!m) return null;
    if (m.image_path) { const s = signed.get(m.image_path); if (s && s.until > Date.now() + 60000) return s.url; sign(m.image_path); return s ? s.url : null; }
    if (m.atlas_id && H.Atlas && H.Atlas.api && H.Atlas.api.picture) return H.Atlas.api.picture(m.atlas_id);
    return null;
  }
  // big pictures are shrunk before they're sent: at most 2400px on the long side, as WebP (JPEG if the browser can't)
  async function shrink(file) {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('That file isn’t a picture the browser can read.')); i.src = URL.createObjectURL(file); });
    const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    cv.getContext('2d').drawImage(img, 0, 0, w, h);
    URL.revokeObjectURL(img.src);
    const blob = await new Promise(res => cv.toBlob(res, 'image/webp', 0.85));
    if (blob && blob.type === 'image/webp') return { blob, ext: 'webp', type: 'image/webp', w };
    const jpg = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.88));
    return { blob: jpg, ext: 'jpg', type: 'image/jpeg', w };
  }

  /* ================= the DM's changes ================= */
  let busy = false;
  async function run(fn) {
    if (busy) return;
    busy = true; chrome();
    try { const m = await fn(); if (m) say(m); } catch (e) { say(missing(e) ? SETUP : friendly(e)); }
    busy = false; S.key = ''; await load(); chrome();
  }
  async function uploadMap(file, name) {
    if (!file) return 'Choose a picture first.';
    if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type)) return 'That isn’t a picture this can use. Try a PNG, JPEG, WebP or GIF.';
    if (file.size > 40 * 1024 * 1024) return 'That file is over 40 MB. Try a smaller copy.';
    const pic = await shrink(file);
    const label = (name || file.name.replace(/\.[^.]+$/, '') || 'Battle map').trim().slice(0, 120);
    const ins = await sb().from('battle_maps').insert({ campaign_id: S.camp, name: label, grid: { size: Math.round(pic.w / 30), ox: 0, oy: 0, feet: 5 } }).select('id').single();
    if (ins.error) throw ins.error;
    const path = `${ins.data.id}/map.${pic.ext}`;
    const up = await sb().storage.from('battlemaps').upload(path, pic.blob, { contentType: pic.type, upsert: true });
    if (up.error) { await sb().from('battle_maps').delete().eq('id', ins.data.id); throw up.error; }
    const r = await sb().from('battle_maps').update({ image_path: path }).eq('id', ins.data.id);
    if (r.error) throw r.error;
    await setState({ map: ins.data.id });
    tool = 'grid';
    return `Added ${label}. Line the grid up with the map's squares next.`;
  }
  async function atlasMap(id) {
    const row = ((H.Atlas && H.Atlas.api && H.Atlas.api.rows()) || []).find(r => r.id === id);
    if (!row) return 'Choose an atlas map first.';
    const ins = await sb().from('battle_maps').insert({ campaign_id: S.camp, name: row.name.slice(0, 120), atlas_id: id }).select('id').single();
    if (ins.error) throw ins.error;
    await setState({ map: ins.data.id });
    tool = 'grid';
    return `Added ${row.name}. Line the grid up with the map's squares next.`;
  }
  async function dropMap(m) {
    const r = await sb().from('battle_maps').delete().eq('id', m.id);
    if (r.error) throw r.error;
    if (m.image_path && sb().storage) await sb().storage.from('battlemaps').remove([m.image_path]);
    if (S.data && S.data.map === m.id) await setState({ map: null, templates: ((S.data && S.data.templates) || []).filter(t => t.m !== m.id) });
    return `Removed ${m.name}.`;
  }
  // new tokens go in a row near the middle of what's on screen
  function freeSpots(n, size) {
    const m = curMap(); const g = gridOf(m);
    const r = view ? view.getBoundingClientRect() : { width: 800, height: 600 };
    const c = { x: (r.width / 2 - V.tx) / V.k, y: (r.height / 2 - V.ty) / V.k };
    const cx = Math.floor((c.x - g.ox) / g.size), cy = Math.floor((c.y - g.oy) / g.size);
    const taken = new Set(S.tokens.map(t => `${t.x},${t.y}`));
    const out = [];
    for (let ring = 0; out.length < n && ring < 30; ring++) {
      for (let dy = -ring; dy <= ring && out.length < n; dy++) for (let dx = -ring; dx <= ring && out.length < n; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const x = cx + dx * size, y = cy + dy * size;
        if (taken.has(`${x},${y}`)) continue;
        taken.add(`${x},${y}`); out.push({ x: clamp(x, -10, 1000), y: clamp(y, -10, 1000) });
      }
    }
    return out;
  }
  async function addTokens(list) {
    const m = curMap();
    if (!m || !list.length) return;
    const spots = freeSpots(list.length, 1);
    const rows = list.map((t, i) => ({ campaign_id: S.camp, map_id: m.id, kind: t.kind, character_id: t.character_id || null, label: t.label.slice(0, 60), size: t.size || 1, colour: t.colour || null, hidden: !!t.hidden, x: spots[i] ? spots[i].x : 0, y: spots[i] ? spots[i].y : 0 }));
    const r = await sb().from('battle_tokens').insert(rows);
    if (r.error) throw r.error;
    return rows.length === 1 ? `Added ${rows[0].label}.` : `Added ${rows.length} tokens.`;
  }
  const partyMissing = () => (S.chars || []).filter(c => !S.tokens.some(t => t.character_id === c.id));
  const foesMissing = () => {
    const f = S.fight;
    if (!f || !f.active || !Array.isArray(f.order)) return [];
    return f.order.filter(x => x.side === 'foe' && !S.tokens.some(t => t.label === x.name));
  };
  /* ---------- pings: a square flashes on every screen (battle_ping); the DM's can bring everyone's view there ---------- */
  let pullPings = lsGet('hb-bm-pull') === '1', lastPing = '';
  async function sendPing(p) {
    const m = curMap(); if (!m || !sb()) return;
    const g = gridOf(m), c = cellAt(p);
    const ping = { id: uuid(), m: m.id, x: c.x + .5, y: c.y + .5, by: user() && user().id, pull: admin() && pullPings };
    lastPing = ping.id; showPing(ping);
    const r = await sb().rpc('battle_ping', { c: S.camp, m: m.id, px: ping.x, py: ping.y, pid: ping.id, pull: ping.pull });
    if (r.error) say(missing(r.error) ? SETUP : friendly(r.error));
  }
  function showPing(pg) {
    const m = curMap(); if (!m || !stage || pg.m !== m.id) return;
    const g = gridOf(m);
    const fx = el('div', { class: 'bm-pingfx', style: `left:${g.ox + pg.x * g.size}px;top:${g.oy + pg.y * g.size}px;--s:${g.size}px;--c:${tplColour(pg.by)}`, 'aria-hidden': 'true' }, el('span'), el('span'), el('span'));
    stage.append(fx); setTimeout(() => fx.remove(), 2600);
    if (pg.pull && !admin() && view) {
      V.tx = view.clientWidth / 2 - (g.ox + pg.x * g.size) * V.k; V.ty = view.clientHeight / 2 - (g.oy + pg.y * g.size) * V.k; clampView();
    }
  }
  function checkPing() {
    const pg = S.data && S.data.ping;
    if (!pg || !pg.id || pg.id === lastPing) return;
    lastPing = pg.id;
    if (Date.now() - Date.parse(pg.at) > 20000) return;   // an old ping, from before this screen opened
    showPing(pg);
  }
  /* ---------- auras: a ring round a token (battle_aura), set by the DM or the character's player ---------- */
  async function setAura(t, aura) {
    t.aura = aura; paintStage();
    const r = await sb().rpc('battle_aura', { t: t.id, aura });
    if (r.error) { say(missing(r.error) ? SETUP : friendly(r.error)); S.key = ''; load(); }
  }
  async function changeTok(t, patch, hides) {
    Object.assign(t, patch);
    paintStage();
    const r = await sb().from('battle_tokens').update({ ...patch, updated_at: now() }).eq('id', t.id);
    if (r.error) { say(friendly(r.error)); S.key = ''; load(); return; }
    if (hides) bump();
  }
  async function dropTok(t) {
    S.tokens = S.tokens.filter(x => x !== t);
    if (sel === t.id) sel = '';
    paintStage(); chrome();
    const r = await sb().from('battle_tokens').delete().eq('id', t.id);
    if (r.error) { say(friendly(r.error)); S.key = ''; load(); return; }
    bump();
  }
  async function moveTok(t, x, y) {
    if (t.x === x && t.y === y) return;
    const old = { x: t.x, y: t.y };
    t.x = x; t.y = y;
    pend.set(t.id, { x, y, until: Date.now() + 8000 });
    paintStage();
    const r = admin() ? await sb().from('battle_tokens').update({ x, y, updated_at: now() }).eq('id', t.id)
      : await sb().rpc('battle_move', { t: t.id, nx: x, ny: y });
    pend.delete(t.id);
    if (r.error) { t.x = old.x; t.y = old.y; paintStage(); say(missing(r.error) ? SETUP : friendly(r.error)); }
  }
  function saveFog() {
    clearTimeout(fogT);
    fogT = setTimeout(async () => {
      const m = curMap();
      if (!m || !fog || fog.map !== m.id) return;
      let { base, flip } = fog;
      const b = bounds(m);
      if (b && flip.size > b.n / 2) {   // more flipped than not: store the other way round
        const all = new Set();
        for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) { const k = `${x},${y}`; if (!flip.has(k)) all.add(k); }
        base = base === 'hidden' ? 'clear' : 'hidden'; flip = all;
        fog.base = base; fog.flip = flip;
      }
      const data = { base, flip: [...flip] };
      if (JSON.stringify(data).length > 60000) { say('That fog is too detailed to save. Use Hide all or Reveal all, then paint again.'); return; }
      m.fog = data;
      const r = await sb().from('battle_maps').update({ fog: data }).eq('id', m.id);
      fogDirty = false;
      if (r.error) say(friendly(r.error));
    }, 600);
  }
  function saveGrid() {
    clearTimeout(gridT);
    gridT = setTimeout(async () => {
      const m = curMap(); if (!m) return;
      const g = gridOf(m);
      m.grid = { size: Math.round(g.size * 10) / 10, ox: Math.round(g.ox * 10) / 10, oy: Math.round(g.oy * 10) / 10, feet: g.feet, ...(g.lines ? {} : { lines: false }) };
      const r = await sb().from('battle_maps').update({ grid: m.grid }).eq('id', m.id);
      gridDirty = false;
      if (r.error) say(friendly(r.error));
    }, 500);
  }
  async function addTemplate(t) {
    const r = await sb().rpc('battle_template', { c: S.camp, add_t: t, remove_id: null });
    if (r.error) { say(missing(r.error) ? SETUP : friendly(r.error)); S.key = ''; }
    load();
  }
  async function removeTemplates(ids) {
    for (const id of ids) {
      const r = await sb().rpc('battle_template', { c: S.camp, add_t: null, remove_id: id });
      if (r.error) { say(friendly(r.error)); break; }
    }
    if (selTpl && ids.includes(selTpl)) selTpl = '';
    S.key = ''; load();
  }
  const templatesHere = () => (((S.data && S.data.templates) || []).filter(t => curMap() && t.m === curMap().id));
  const canDropTpl = t => admin() || (user() && t.by === user().id);

  /* ================= walls, light and sight =================
     A map's vision (battle_maps.vision): { on, amb: 'bright' | 'dim' | 'dark', walls: [[x1, y1, x2, y2, kind]], lights: [{ id, x, y, b, d }] }.
     Walls run between grid corners; kind 0 is a wall, 1 a closed door, 2 an open door (which doesn't block).
     Lights sit in a square and give bright light to b ft and dim light for d ft more; a token can carry one (battle_tokens.light).
     The party (characters and their companions) shares what it sees: a square is seen when no wall is in the way and
     it's lit, or it's dark but within a token's dark sight (battle_tokens.sight, else the race's "darksight").
     Squares the party has seen stay on the map, dimmed (the fog, saved from the DM's screen); the rest is black. */
  const VIS = { missing: false, partyView: lsGet('hb-bm-partyview') === '1', mode: 'wall', lightPick: 'torch', cache: null };
  const LIGHTS = [['candle', 'Candle', 5, 5], ['lamp', 'Oil lamp', 15, 15], ['torch', 'Torch', 20, 20], ['lantern', 'Lantern', 30, 30], ['bullseye', 'Bullseye lantern', 60, 60], ['fire', 'Campfire', 20, 20], ['big', 'Bonfire or spell', 40, 40]];
  const AMB = [['bright', 'Daylight'], ['dim', 'Dim (dusk, moonlight)'], ['dark', 'Dark']];
  const visOf = m => {
    const v = (m && m.vision) || {};
    const walls = Array.isArray(v.walls) ? v.walls.filter(w => Array.isArray(w) && w.length >= 4 && w.slice(0, 4).every(Number.isFinite)).map(w => [w[0], w[1], w[2], w[3], [0, 1, 2].includes(w[4]) ? w[4] : 0]) : [];
    const lights = Array.isArray(v.lights) ? v.lights.filter(l => l && Number.isFinite(l.x) && Number.isFinite(l.y)).map(l => ({ id: String(l.id || uuid()), x: l.x, y: l.y, b: clamp(Number(l.b) || 0, 0, 240), d: clamp(Number(l.d) || 0, 0, 240), name: String(l.name || '').slice(0, 40) })) : [];
    return { on: !!v.on, amb: ['bright', 'dim', 'dark'].includes(v.amb) ? v.amb : 'dark', walls, lights };
  };
  // a race's "darksight" or "light" line (content/races.md); a Prime uses its base race's; "A / B" is a half variant
  const raceByName = new Map();
  function raceMeta(name, key) {
    if (!raceByName.size) for (const i of DB.items || []) if (i.type === 'race') raceByName.set(i.name.toLowerCase(), i);
    return String(name || '').split('/').map(nm => {
      const r = raceByName.get(nm.trim().toLowerCase());
      if (!r) return '';
      const b = r.baseId && DB.byId ? DB.byId.get(r.baseId) : null;
      return (r.meta && r.meta[key]) || (b && b.meta && b.meta[key]) || '';
    }).filter(Boolean);
  }
  const feetIn = v => parseInt(String(v).replace(/[^0-9]/g, ''), 10) || 0;
  const raceSight = name => Math.max(0, ...raceMeta(name, 'darksight').map(feetIn));
  const raceLight = name => { const r = raceMeta(name, 'light')[0]; if (!r) return null; const ft = feetIn(r); return /dim/i.test(r) ? { b: 0, d: ft } : { b: ft, d: ft }; };
  const charOf = t => t.character_id && (S.chars || []).find(c => c.id === t.character_id);
  // a token's dark sight in feet: what the DM set, else its character's race
  const sightOf = t => t.sight != null ? Number(t.sight) || 0 : t.kind === 'pc' ? raceSight(((charOf(t) || {}).card || {}).race) : 0;
  const lightOf = t => t.light && (t.light.b || t.light.d) ? t.light : t.kind === 'pc' && !t.light ? raceLight(((charOf(t) || {}).card || {}).race) : null;
  const isParty = t => t.kind === 'pc' || !!t.companion_id;
  // does the line from a to b (in squares) cross a wall?
  function blocked(ax, ay, bx, by, walls) {
    for (const w of walls) {
      if (w[4] === 2) continue;
      const x1 = w[0], y1 = w[1], x2 = w[2], y2 = w[3];
      const d = (bx - ax) * (y2 - y1) - (by - ay) * (x2 - x1);
      if (!d) continue;
      const u = ((x1 - ax) * (y2 - y1) - (y1 - ay) * (x2 - x1)) / d, v = ((x1 - ax) * (by - ay) - (y1 - ay) * (bx - ax)) / d;
      if (u > 1e-6 && u < 1 - 1e-6 && v >= -1e-6 && v <= 1 + 1e-6) return true;
    }
    return false;
  }
  /* What the party sees on map m: for each square in bounds b, 0 not now, 1 seen in dim light (or by dark sight), 2 in bright light.
     Also which non-party tokens are in sight. Kept until something it depends on changes. */
  function vision(m, b) {
    const V0 = visOf(m), g = gridOf(m);
    const toks = S.tokens.filter(t => !t.hidden || admin());
    const key = JSON.stringify([m.id, V0, b, g.feet, toks.map(t => [t.id, t.x, t.y, t.size, t.light, t.sight, t.kind, t.companion_id, t.hidden]), (S.chars || []).map(c => [c.id, c.card && c.card.race])]);
    if (VIS.cache && VIS.cache.key === key) return VIS.cache;
    const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1, N = w * h, ft = g.feet;
    const lit = new Uint8Array(N).fill(V0.amb === 'bright' ? 2 : V0.amb === 'dim' ? 1 : 0);
    const sources = [...V0.lights.map(l => ({ x: l.x + .5, y: l.y + .5, b: l.b, d: l.d }))];
    for (const t of S.tokens) { if (t.hidden) continue; const L = lightOf(t); if (L) { const sz = t.size || 1; sources.push({ x: t.x + sz / 2, y: t.y + sz / 2, b: Number(L.b) || 0, d: Number(L.d) || 0 }); } }
    if (V0.amb !== 'bright') for (const L of sources) {
      const R = (L.b + L.d) / ft; if (R <= 0) continue;
      const cx0 = Math.max(b.x0, Math.floor(L.x - R - 1)), cx1 = Math.min(b.x1, Math.ceil(L.x + R)), cy0 = Math.max(b.y0, Math.floor(L.y - R - 1)), cy1 = Math.min(b.y1, Math.ceil(L.y + R));
      for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) {
        const dd = Math.max(Math.abs(x + .5 - L.x), Math.abs(y + .5 - L.y)) - .5;   // squares between, as the ruler counts them
        if (dd * ft > L.b + L.d) continue;
        const want = dd * ft <= L.b ? 2 : 1, i = (y - b.y0) * w + (x - b.x0);
        if (lit[i] >= want) continue;
        if (!blocked(L.x, L.y, x + .5, y + .5, V0.walls)) lit[i] = want;
      }
    }
    const seen = new Uint8Array(N);
    const eyes = S.tokens.filter(t => isParty(t) && !t.hidden).map(t => { const sz = t.size || 1; return { x: t.x + sz / 2, y: t.y + sz / 2, s: sightOf(t) / ft + (sz - 1) / 2 }; });
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
      const i = (y - b.y0) * w + (x - b.x0), L = lit[i];
      for (const e of eyes) {
        const dd = Math.max(Math.abs(x + .5 - e.x), Math.abs(y + .5 - e.y)) - .5;
        const want = L ? L : dd <= e.s ? 1 : 0;
        if (!want || seen[i] >= want) continue;
        if (!blocked(e.x, e.y, x + .5, y + .5, V0.walls)) { seen[i] = want; if (want === 2) break; }
      }
    }
    const inSight = new Set();
    for (const t of S.tokens) {
      if (isParty(t)) { inSight.add(t.id); continue; }
      const sz = t.size || 1;
      outer: for (let y = t.y; y < t.y + sz; y++) for (let x = t.x; x < t.x + sz; x++) { if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue; if (seen[(y - b.y0) * w + (x - b.x0)]) { inSight.add(t.id); break outer; } }
    }
    VIS.cache = { key, seen, lit, w, h, b, inSight };
    return VIS.cache;
  }
  // does this screen draw what the party sees (players always; the DM when they ask)?
  const asParty = () => !admin() || VIS.partyView;
  // the DM's screen remembers what the party has seen, in the fog, so it's still there next session
  let exploredT = 0;
  function explore(m, b, vz) {
    if (!fog || fog.map !== m.id) return;
    let added = false;
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
      if (!vz.seen[(y - b.y0) * vz.w + (x - b.x0)]) continue;
      const k = `${x},${y}`;
      if (fog.base === 'hidden' ? !fog.flip.has(k) : fog.flip.has(k)) { if (fog.base === 'hidden') fog.flip.add(k); else fog.flip.delete(k); added = true; }
    }
    if (added && admin()) { fogDirty = true; clearTimeout(exploredT); exploredT = setTimeout(saveFog, 1500); }
  }
  function saveVision(patch) {
    const m = curMap(); if (!m) return;
    m.vision = { ...visOf(m), ...patch };
    visDirty = true; VIS.cache = null;
    paintStage(); chrome();
    clearTimeout(visT);
    visT = setTimeout(async () => {
      const cm = curMap(); if (!cm || cm.id !== m.id) { visDirty = false; return; }
      const data = visOf(cm);
      if (JSON.stringify(data).length > 60000) { say('That’s too many walls to save. Remove some, or split the map.'); return; }
      const r = await sb().from('battle_maps').update({ vision: data }).eq('id', cm.id);
      visDirty = false;
      if (r.error) say(missing(r.error) || /vision/i.test(String(r.error.message)) ? SETUP : friendly(r.error));
    }, 500);
  }
  function setVisionOn(on) {
    const m = curMap(); if (!m) return;
    // starting with vision: the party hasn't seen anything yet, unless the DM has already painted fog
    if (on && fog && fog.map === m.id && fog.base === 'clear' && !fog.flip.size) { fog.base = 'hidden'; fogDirty = true; saveFog(); }
    saveVision({ on });
  }
  async function setLight(t, light) {
    t.light = light; VIS.cache = null; paintStage();
    const r = admin() ? await sb().from('battle_tokens').update({ light, updated_at: now() }).eq('id', t.id) : await sb().rpc('battle_light', { t: t.id, light });
    if (r.error) { say(missing(r.error) || /light/i.test(String(r.error.message)) ? SETUP : friendly(r.error)); S.key = ''; load(); }
  }
  // the wall nearest a point (in squares), within half a square
  function wallNear(p, walls) {
    let best = -1, bd = .45;
    walls.forEach((w, i) => {
      const vx = w[2] - w[0], vy = w[3] - w[1], L2 = vx * vx + vy * vy || 1;
      const u = clamp(((p.x - w[0]) * vx + (p.y - w[1]) * vy) / L2, 0, 1);
      const d = Math.hypot(p.x - (w[0] + u * vx), p.y - (w[1] + u * vy));
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }
  const inSquares = p => { const g = gridOf(curMap()); return { x: (p.x - g.ox) / g.size, y: (p.y - g.oy) / g.size }; };

  /* ================= the view ================= */
  const V = { k: 1, tx: 0, ty: 0, W: 0, H: 0, fitted: '' };
  let root = null, bar = null, view = null, stage = null, img = null, fogCv = null, svgBase = null, tokLow = null, tokHigh = null, svgTop = null, hint = null, card = null, side = null;
  let tool = 'move', sel = '', selTpl = '', ruler = null, sideOpen = false, act = null;
  let tplShape = lsGet('hb-bm-shape') || 'circle', tplFt = Number(lsGet('hb-bm-ft')) || 20, fogMode = 'reveal', brush = 1;
  const ptrs = new Map();
  const F = { file: null, fname: '', atl: '', nt: { label: '', kind: 'foe', size: 1, hidden: false }, hideIn: false };   // the set-up forms, kept between redraws

  function build() {
    img = el('img', { class: 'bm-img', alt: '', draggable: 'false', referrerpolicy: 'no-referrer' });
    img.addEventListener('load', () => { V.W = img.naturalWidth; V.H = img.naturalHeight; paintStage(); });
    img.addEventListener('error', () => { img.dataset.key = ''; });
    fogCv = el('canvas', { class: 'bm-fog', 'aria-hidden': 'true' });
    svgBase = sv('svg', { class: 'bm-svg', 'aria-hidden': 'true' });
    svgTop = sv('svg', { class: 'bm-svg bm-over', 'aria-hidden': 'true' });
    tokLow = el('div', { class: 'bm-toks' });
    tokHigh = el('div', { class: 'bm-toks' });
    stage = el('div', { class: 'bm-stage' }, img, svgBase, tokLow, fogCv, tokHigh, svgTop);
    hint = el('div', { class: 'bm-hint', role: 'status', 'aria-live': 'polite' });
    view = el('div', { class: 'bm-view', tabindex: '0', 'aria-label': 'Battle map. Drag to move around; the mouse wheel zooms.' }, stage, hint);
    view.title = 'Press and hold, or Alt-click, to ping a square for everyone';
    view.addEventListener('pointerdown', down);
    view.addEventListener('pointermove', move);
    view.addEventListener('pointerup', up);
    view.addEventListener('pointercancel', up);
    view.addEventListener('wheel', wheel, { passive: false });
    view.addEventListener('contextmenu', e => { if (e.target.closest('.bm-tok')) e.preventDefault(); });
    card = el('aside', { class: 'bm-card', 'aria-label': 'Token card' });
    side = el('aside', { class: 'bm-side', id: 'bm-side', 'aria-label': 'Set up the battle map' });
    bar = el('div', { class: 'bm-bar' });
    root = el('div', { class: 'bm' }, bar, el('div', { class: 'bm-body' }, view, side, card));
    // a panel left alone while someone typed in it catches up once they leave the box
    for (const p of [bar, side]) p.addEventListener('focusout', () => setTimeout(() => { if ((bar._stale || side._stale) && !(document.activeElement && (bar.contains(document.activeElement) || side.contains(document.activeElement)) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName))) { side._key = ''; chrome(); } }, 0));
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (V.fitted && V.W) clampView(); }).observe(view);
    document.addEventListener('keydown', key);
  }

  // the table screen calls this on every redraw; the map itself stays put (so a drag isn't interrupted)
  function viewFor(c, opts) {
    if (c !== S.camp) poll(c);
    S.fight = (opts && opts.fight) || null;
    if (!root) build();
    chrome();
    paintStage();
    return root;
  }

  /* ---------- the toolbar, the set-up panel and the card ---------- */
  function chrome() {
    if (!root) return;
    barPaint();
    const atl = ((H.Atlas && H.Atlas.api && H.Atlas.api.rows()) || []).filter(r => r.revealed && (r.image_path || r.image_url)).map(r => r.id);
    const sk = JSON.stringify([admin(), sideOpen, busy, (S.maps || []).map(m => [m.id, m.name, m.atlas_id]), curMap() && curMap().id, S.tokens.map(t => [t.id, t.label, t.hidden, t.kind, t.colour]), partyMissing().map(c => c.id), foesMissing().map(x => x.name), atl]);
    if (sk !== side._key || side._stale) { keep(side, sidePaint(), true); if (!side._stale) side._key = sk; }
    root.classList.toggle('side-open', !!(sideOpen && admin()));
    keep(card, cardPaint(), false);
    root.classList.toggle('card-open', !!sel);
    hintPaint();
  }
  // swap a panel's contents, keeping what's open, where it's scrolled to and what's being typed in
  function keep(box, kids, guard) {
    const a = document.activeElement;
    const inside = a && box.contains(a) && a !== box;
    if (guard && inside && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'checkbox' && a.type !== 'file') { box._stale = true; return; }
    const opened = [...box.querySelectorAll('details')].map(d => d.open);
    const top = box.scrollTop;
    let focusPath = null;
    if (inside) { const all = [...box.querySelectorAll('input, textarea, select, button, summary')]; const i = all.indexOf(a); if (i >= 0) focusPath = { i, tag: a.tagName, s: a.selectionStart, e: a.selectionEnd }; }
    box.replaceChildren(...[].concat(kids).filter(Boolean));
    box._stale = false;
    const ds = [...box.querySelectorAll('details')];
    if (ds.length === opened.length) ds.forEach((d, i) => { d.open = opened[i]; });
    box.scrollTop = top;
    if (focusPath) {
      const all = [...box.querySelectorAll('input, textarea, select, button, summary')];
      const n = all[focusPath.i];
      if (n && n.tagName === focusPath.tag) { n.focus({ preventScroll: true }); try { if (focusPath.s != null) n.setSelectionRange(focusPath.s, focusPath.e); } catch (e) { /* not a text box */ } }
    }
  }
  const tb = (k, label, title, onclick) => el('button', { type: 'button', class: 'bm-tool' + (tool === k ? ' on' : ''), 'aria-pressed': String(tool === k), title, onclick: onclick || (() => setTool(k)) }, label);
  function setTool(k) { tool = k; if (k !== 'ruler') ruler = null; act = null; chrome(); paintTop(); view && view.setAttribute('data-tool', k); }
  function barPaint() {
    const dm = admin(), m = curMap();
    const g = gridOf(m);
    const mineTok = S.tokens.find(t => t.kind === 'pc' && mine().has(t.character_id));
    const row1 = el('div', { class: 'bm-row' },
      el('div', { class: 'bm-tools', role: 'group', 'aria-label': 'Tools' },
        tb('move', 'Move', 'Move tokens and the map (M)'),
        tb('ruler', 'Ruler', 'Measure a distance (R)'),
        tb('tpl', 'Template', 'Place a spell area (T)'),
        dm ? tb('fog', 'Fog', 'Hide or reveal parts of the map (F)') : null,
        dm && !VIS.missing ? tb('vis', 'Walls & light', 'Draw walls and doors, place lights, and turn on what the party can see (W)') : null,
        dm ? tb('grid', 'Grid', 'Line the grid up with the map (G)') : null),
      el('div', { class: 'bm-tools', role: 'group', 'aria-label': 'Zoom' },
        el('button', { type: 'button', class: 'bm-tool', title: 'Zoom out', 'aria-label': 'Zoom out', onclick: () => zoomBy(1 / 1.25) }, '−'),
        el('button', { type: 'button', class: 'bm-tool', title: 'Zoom in', 'aria-label': 'Zoom in', onclick: () => zoomBy(1.25) }, '+'),
        el('button', { type: 'button', class: 'bm-tool', title: 'Fit the whole map', onclick: () => { fit(); } }, 'Fit')),
      mineTok ? el('button', { type: 'button', class: 'bm-tool', title: 'Centre on your character and open your card', onclick: () => { centreOn(mineTok); sel = mineTok.id; chrome(); paintStage(); } }, 'My character') : null,
      dm ? el('button', { type: 'button', class: 'bm-tool' + (pullPings ? ' on' : ''), 'aria-pressed': String(pullPings), title: 'When on, your pings (press and hold, or Alt-click) move everyone’s view to that spot',
        onclick: () => { pullPings = !pullPings; lsSet('hb-bm-pull', pullPings ? '1' : ''); chrome(); } }, 'Pings bring everyone') : null,
      dm ? el('button', { type: 'button', class: 'bm-tool' + (sideOpen ? ' on' : ''), 'aria-pressed': String(sideOpen), 'aria-controls': 'bm-side', onclick: () => { sideOpen = !sideOpen; if (sideOpen) { S.chars = null; poke(); } chrome(); } }, 'Set up') : null);
    let row2 = null;
    if (tool === 'tpl') {
      const mineT = templatesHere().filter(t => user() && t.by === user().id);
      row2 = el('div', { class: 'bm-row sub' },
        el('div', { class: 'bm-tools', role: 'group', 'aria-label': 'Shape' }, ...SHAPES.map(([k, t]) => el('button', { type: 'button', class: 'bm-tool' + (tplShape === k ? ' on' : ''), 'aria-pressed': String(tplShape === k), onclick: () => { tplShape = k; lsSet('hb-bm-shape', k); chrome(); } }, t))),
        el('label', { class: 'bm-lab' }, (SHAPES.find(s => s[0] === tplShape) || SHAPES[0])[2] === 'radius' ? 'Radius ' : (SHAPES.find(s => s[0] === tplShape) || SHAPES[0])[2] === 'across' ? 'Across ' : 'Length ',
          el('select', { class: 'select', 'aria-label': 'Size in feet', onchange: e => { tplFt = Number(e.target.value); lsSet('hb-bm-ft', String(tplFt)); } }, ...FEET.map(f => el('option', { value: String(f), selected: f === tplFt }, `${f} ft`)))),
        el('span', { class: 'bm-tip' }, tplShape === 'cone' || tplShape === 'line' ? 'Press where it starts and drag to aim.' : 'Press where it’s centred.'),
        mineT.length ? el('button', { type: 'button', class: 'mini', onclick: () => removeTemplates(mineT.map(t => t.id)) }, `Clear mine (${mineT.length})`) : null,
        dm && templatesHere().length ? el('button', { type: 'button', class: 'mini', onclick: () => run(async () => { await setState({ templates: ((S.data && S.data.templates) || []).filter(t => t.m !== (m && m.id)) }); return 'Cleared the templates.'; }) }, 'Clear all') : null);
    } else if (tool === 'fog' && dm) {
      row2 = el('div', { class: 'bm-row sub' },
        el('div', { class: 'bm-tools', role: 'group', 'aria-label': 'Brush' },
          el('button', { type: 'button', class: 'bm-tool' + (fogMode === 'reveal' ? ' on' : ''), 'aria-pressed': String(fogMode === 'reveal'), onclick: () => { fogMode = 'reveal'; chrome(); } }, 'Reveal'),
          el('button', { type: 'button', class: 'bm-tool' + (fogMode === 'hide' ? ' on' : ''), 'aria-pressed': String(fogMode === 'hide'), onclick: () => { fogMode = 'hide'; chrome(); } }, 'Hide')),
        el('label', { class: 'bm-lab' }, 'Brush ', el('select', { class: 'select', onchange: e => { brush = Number(e.target.value); } }, ...[[1, '1 square'], [3, '3 × 3'], [5, '5 × 5'], [9, '9 × 9']].map(([v, t]) => el('option', { value: String(v), selected: v === brush }, t)))),
        el('button', { type: 'button', class: 'mini', onclick: () => fogAll('hidden') }, 'Hide all'),
        el('button', { type: 'button', class: 'mini', onclick: () => fogAll('clear') }, 'Reveal all'),
        el('span', { class: 'bm-tip' }, 'Drag over the map to paint. Players see solid fog; you see it shaded.'));
    } else if (tool === 'grid' && dm && m) {
      const setG = (patch, save) => { const cm = curMap(); if (!cm) return; cm.grid = { ...gridOf(cm), ...patch }; gridDirty = true; paintStage(); if (save !== false) saveGrid(); chrome(); };
      const num = (label, v, min, max, step, f) => el('label', { class: 'bm-lab' }, label + ' ', el('input', { type: 'number', class: 'num', value: String(Math.round(v * 10) / 10), min: String(min), max: String(max), step: String(step), onkeydown: e => { if (e.key === 'Enter') e.target.blur(); }, onchange: e => { const n = Number(e.target.value); if (Number.isFinite(n)) f(clamp(n, min, max)); } }));
      row2 = el('div', { class: 'bm-row sub' },
        num('Square size (px)', g.size, 10, 400, 0.5, v => setG({ size: v })),
        V.W ? num('Squares across', Math.round(V.W / g.size * 10) / 10, 2, 200, 1, v => setG({ size: V.W / v })) : null,
        el('label', { class: 'bm-lab' }, 'Each square ', el('select', { class: 'select', onchange: e => setG({ feet: Number(e.target.value) }) }, ...[5, 10].map(f => el('option', { value: String(f), selected: g.feet === f }, `${f} ft`)))),
        el('div', { class: 'bm-tools', role: 'group', 'aria-label': 'Nudge the grid' },
          ...[['←', -1, 0, 'left'], ['→', 1, 0, 'right'], ['↑', 0, -1, 'up'], ['↓', 0, 1, 'down']].map(([t, dx, dy, w]) => el('button', { type: 'button', class: 'bm-tool', 'aria-label': `Nudge the grid ${w}`, onclick: () => setG({ ox: g.ox + dx, oy: g.oy + dy }) }, t))),
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: g.lines, onchange: e => setG({ lines: e.target.checked }) }), 'Show the lines'),
        el('span', { class: 'bm-tip' }, 'Drag the map to slide the grid into place.'));
    } else if (tool === 'ruler') {
      row2 = el('div', { class: 'bm-row sub' }, el('span', { class: 'bm-tip' }, `Drag from one square to another. Diagonals count as one square; each square is ${g.feet} ft.`));
    } else if (tool === 'vis' && dm && m) {
      const v = visOf(m);
      const mb = (k, t, title) => el('button', { type: 'button', class: 'bm-tool' + (VIS.mode === k ? ' on' : ''), 'aria-pressed': String(VIS.mode === k), title, onclick: () => { VIS.mode = k; chrome(); } }, t);
      row2 = el('div', { class: 'bm-row sub' },
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: v.on, onchange: e => setVisionOn(e.target.checked) }), 'Party sight on'),
        el('label', { class: 'bm-lab' }, 'Light ', el('select', { class: 'select', 'aria-label': 'Light on the whole map', onchange: e => saveVision({ amb: e.target.value }) }, ...AMB.map(([k, t]) => el('option', { value: k, selected: v.amb === k }, t)))),
        el('div', { class: 'bm-tools', role: 'group', 'aria-label': 'Draw' },
          mb('wall', 'Wall', 'Drag from corner to corner to draw a wall'), mb('door', 'Door', 'Drag from corner to corner to draw a door; click a door to open or close it'),
          mb('light', 'Light', 'Click a square to place a light; click it again to remove it'), mb('erase', 'Erase', 'Click a wall, door or light to remove it')),
        VIS.mode === 'light' ? el('label', { class: 'bm-lab' }, 'Kind ', el('select', { class: 'select', onchange: e => { VIS.lightPick = e.target.value; } }, ...LIGHTS.map(([k, t, b2, d2]) => el('option', { value: k, selected: VIS.lightPick === k }, `${t} (${b2} ft + ${d2} ft dim)`)))) : null,
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: VIS.partyView, onchange: e => { VIS.partyView = e.target.checked; lsSet('hb-bm-partyview', VIS.partyView ? '1' : ''); paintStage(); } }), 'See what the party sees'),
        v.walls.length || v.lights.length ? el('button', { type: 'button', class: 'mini', onclick: e => { if (e.currentTarget.dataset.sure) saveVision({ walls: [], lights: [] }); else { e.currentTarget.dataset.sure = '1'; e.currentTarget.textContent = `Remove ${v.walls.length} walls and ${v.lights.length} lights?`; } } }, 'Clear all') : null,
        el('span', { class: 'bm-tip' }, v.on ? `${v.walls.length} wall${v.walls.length === 1 ? '' : 's'}, ${v.lights.length} light${v.lights.length === 1 ? '' : 's'}. Squares the party has seen stay revealed.` : 'Turn on party sight to hide what the party can’t see.'));
    }
    keep(bar, [row1, row2], true);
  }

  function sidePaint() {
    if (!admin()) return null;
    const m = curMap(), maps = S.maps || [];
    const atlasMaps = ((H.Atlas && H.Atlas.api && H.Atlas.api.rows()) || []).filter(r => r.revealed && (r.image_path || r.image_url));
    if (H.Atlas && H.Atlas.api && H.Atlas.api.rows() === null) H.Atlas.api.load();
    const nt = F.nt;
    const fileIn = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', class: 'bm-file', 'aria-label': 'Map picture', onchange: e => { F.file = e.target.files[0] || null; } });
    if (F.file && typeof DataTransfer !== 'undefined') { try { const dt = new DataTransfer(); dt.items.add(F.file); fileIn.files = dt.files; } catch (e) { /* the name shows below instead */ } }
    const sec = (h, ...kids) => el('section', { class: 'bm-sec' }, el('h3', { class: 'pl-h' }, h), ...kids);
    const pm = partyMissing(), fm = foesMissing();
    return [
      el('div', { class: 'bm-side-h' }, el('h2', {}, 'Set up'), el('button', { type: 'button', class: 'dlg-x', 'aria-label': 'Close set up', onclick: () => { sideOpen = false; chrome(); } }, '×')),
      sec('Maps',
        maps.length ? el('ul', { class: 'bm-maps' }, ...maps.map(x => el('li', { class: x === m ? 'on' : '' },
          el('button', { type: 'button', class: 'bm-mapbtn', 'aria-pressed': String(x === m), disabled: busy, onclick: () => run(async () => { V.fitted = ''; await setState({ map: x.id }); return ''; }) }, x.name, el('span', { class: 'bs-fine' }, x.atlas_id ? ' · atlas' : '')),
          el('input', { type: 'text', class: 'bm-rename', value: x.name, maxlength: 120, 'aria-label': `Rename ${x.name}`, onchange: e => { const v = e.target.value.trim(); if (v && v !== x.name) run(async () => { const r = await sb().from('battle_maps').update({ name: v }).eq('id', x.id); if (r.error) throw r.error; return ''; }); } }),
          el('button', { type: 'button', class: 'mini', disabled: busy, onclick: e => { if (e.currentTarget.dataset.sure) run(() => dropMap(x)); else { e.currentTarget.dataset.sure = '1'; e.currentTarget.textContent = 'Remove it and its tokens?'; } } }, 'Remove')))) : el('p', { class: 'd-note' }, 'No battle maps yet. Add one below.'),
        el('details', { class: 'bm-add', open: !maps.length || null }, el('summary', {}, 'Add a map'),
          el('label', { class: 'bm-lab col' }, 'Upload a picture', fileIn),
          el('label', { class: 'bm-lab col' }, 'Name', el('input', { type: 'text', maxlength: 120, value: F.fname, placeholder: 'e.g. The mill at dusk', oninput: e => { F.fname = e.target.value; } })),
          el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => run(async () => { const m = await uploadMap(F.file, F.fname); if (/^Added/.test(m)) { F.file = null; F.fname = ''; } return m; }) }, busy ? 'Working…' : 'Upload'),
          el('p', { class: 'bs-fine' }, 'Or ', el('a', { href: '#tab=mapmaker' }, 'make one from a Paint sketch'), ' in the Map maker; it comes back with the grid already lined up.'),
          atlasMaps.length ? el('label', { class: 'bm-lab col' }, 'Or use a revealed atlas map',
            el('select', { class: 'select', onchange: e => { F.atl = e.target.value; } }, el('option', { value: '' }, 'Choose…'), ...atlasMaps.map(r => el('option', { value: r.id, selected: r.id === F.atl }, r.name)))) : null,
          atlasMaps.length ? el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: () => run(() => atlasMap(F.atl)) }, 'Use this map') : null)),
      m ? sec('Tokens',
        el('div', { class: 'bm-quick' },
          el('button', { type: 'button', class: 'btn small', disabled: busy || !pm.length, onclick: () => run(() => addTokens(pm.map(c => ({ kind: 'pc', character_id: c.id, label: c.name || 'Character' })))) }, pm.length ? `Add the party (${pm.length})` : 'The party is on the map'),
          fm.length ? el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: () => run(() => addTokens(fm.map(x => ({ kind: 'foe', label: x.name, hidden: F.hideIn })))) }, `Add the fight’s enemies (${fm.length})`) : null,
          fm.length ? el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: F.hideIn, onchange: e => { F.hideIn = e.target.checked; } }), 'Add them hidden') : null),
        el('details', { class: 'bm-add' }, el('summary', {}, 'Add a token'),
          el('label', { class: 'bm-lab col' }, 'Name', el('input', { type: 'text', maxlength: 60, value: nt.label, placeholder: 'e.g. Cultist 3', oninput: e => { nt.label = e.target.value; } })),
          el('label', { class: 'bm-lab col' }, 'Kind', el('select', { class: 'select', onchange: e => { nt.kind = e.target.value; } }, ...['foe', 'npc', 'marker'].map(k => el('option', { value: k, selected: nt.kind === k }, KIND_LABEL[k])))),
          el('label', { class: 'bm-lab col' }, 'Size', el('select', { class: 'select', onchange: e => { nt.size = Number(e.target.value); } }, ...SIZES.map(([v, t]) => el('option', { value: String(v), selected: nt.size === v }, t)))),
          el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: nt.hidden, onchange: e => { nt.hidden = e.target.checked; } }), 'Hidden from players'),
          el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => { if (!nt.label.trim()) { say('Give the token a name first.'); return; } run(async () => { const m = await addTokens([{ ...nt, label: nt.label.trim() }]); nt.label = ''; return m; }); } }, 'Add')),
        S.tokens.length ? el('ul', { class: 'bm-toklist' }, ...S.tokens.slice().sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label)).map(t => el('li', { class: t.hidden ? 'hid' : '' },
          el('button', { type: 'button', class: 'bm-tokbtn', onclick: () => { sel = t.id; centreOn(t); chrome(); paintStage(); } }, el('span', { class: 'sw', style: `--c:${t.colour || KIND_COLOUR[t.kind]}` }), t.label, t.hidden ? el('span', { class: 'bs-fine' }, ' · hidden') : null),
          el('button', { type: 'button', class: 'mini', onclick: () => changeTok(t, { hidden: !t.hidden }, !t.hidden) }, t.hidden ? 'Show' : 'Hide')))) : el('p', { class: 'd-note' }, 'No tokens on this map yet.'),
        el('p', { class: 'bs-fine' }, 'Hidden tokens never reach players’ screens. Fog only covers the picture.')) : null,
    ];
  }

  // what the fight tracker says about a token
  function fightOf(t) {
    const f = S.fight;
    if (!f || !f.active || !Array.isArray(f.order)) return null;
    if (t.companion_id) return f.order.find(x => x.compId === t.companion_id) || null;
    return f.order.find(x => (t.character_id && x.charId === t.character_id) || (!x.charId && !x.compId && x.name === t.label)) || null;
  }
  function healthClass(t) {
    const x = fightOf(t);
    let w = x && x.health;
    const cr = compOf(t);
    if (cr) { const L = H.Comp.liveOf(cr); if (L.max) w = L.hp <= 0 ? 'Down' : L.hp <= L.max / 2 ? 'Badly hurt' : L.hp < L.max ? 'Hurt' : 'Unhurt'; }
    else if (t.kind === 'pc') {
      const L = (H.Play && t.character_id && H.Play.get(t.character_id)) || (x && x.max ? { hp: x.hp, max: x.max } : null);
      if (L && L.max) { const hp = L.hp == null ? L.max : L.hp; w = hp <= 0 ? 'Down' : hp <= L.max / 2 ? 'Badly hurt' : hp < L.max ? 'Hurt' : 'Unhurt'; }
    }
    return w === 'Down' ? 'h-down' : w === 'Badly hurt' ? 'h-bad' : w === 'Hurt' ? 'h-hurt' : '';
  }
  function cardPaint() {
    const t = S.tokens.find(x => x.id === sel);
    if (!t) { sel = ''; return null; }
    const dm = admin(), x = fightOf(t);
    const head = el('div', { class: 'bm-card-h' },
      el('span', { class: 'bm-dot', style: `--c:${t.colour || KIND_COLOUR[t.kind]}` }),
      el('div', {}, el('h2', {}, t.label), el('p', { class: 'bs-fine' }, (t.companion_id ? `Companion of ${((S.chars || []).find(c => c.id === t.character_id) || {}).name || 'a character'}` : KIND_LABEL[t.kind]) + (t.hidden ? ' · hidden from players' : ''))),
      el('button', { type: 'button', class: 'dlg-x', 'aria-label': 'Close the card', onclick: () => { sel = ''; chrome(); paintStage(); } }, '×'));
    const fight = x ? el('p', { class: 'bm-fightline' + (x.now ? ' now' : '') },
      x.now ? el('strong', {}, mine().has(t.character_id) ? 'Your turn. ' : 'Their turn. ') : null,
      t.kind !== 'pc' && x.health ? x.health : null,
      x.statuses && x.statuses.length ? (t.kind !== 'pc' && x.health ? ' · ' : '') + x.statuses.join(', ') : null) : null;
    let body = null;
    const cr = compOf(t);
    if (cr) body = H.Comp.card(cr, { canEdit: dm || mine().has(t.character_id), isDM: dm, campaign: true });
    else if (t.companion_id) body = el('p', { class: 'd-note' }, 'Opening its card…');
    else if (t.kind === 'pc' && t.character_id) {
      const C = H.Creator && H.Creator.playCard;
      const full = (dm || mine().has(t.character_id)) && C ? C(t.character_id) : null;
      if (full) body = full;
      else if ((dm || mine().has(t.character_id)) && H.Creator && H.Creator.mine && H.Creator.mine() === null) body = el('p', { class: 'd-note' }, 'Opening the sheet…');
      else if (H.Play) body = H.Play.sheet({ id: t.character_id, name: t.label, canEdit: false, compact: true });
    } else if (!dm) body = el('p', { class: 'd-note' }, x ? 'In the fight.' : t.kind === 'marker' ? 'A marker the DM placed.' : 'The DM keeps their details.');
    const ctl = dm ? el('section', { class: 'bm-sec bm-ctl' }, el('h3', { class: 'pl-h' }, 'Token'),
      el('label', { class: 'bm-lab col' }, 'Name', el('input', { type: 'text', value: t.label, maxlength: 60, onchange: e => { const v = e.target.value.trim(); if (v) changeTok(t, { label: v }).then(chrome); } })),
      el('div', { class: 'bm-ctlrow' },
        el('label', { class: 'bm-lab col' }, 'Size', el('select', { class: 'select', onchange: e => changeTok(t, { size: Number(e.target.value) }) }, ...SIZES.map(([v, s]) => el('option', { value: String(v), selected: t.size === v }, s)))),
        el('label', { class: 'bm-lab col' }, 'Colour', el('input', { type: 'color', value: t.colour || KIND_COLOUR[t.kind], onchange: e => changeTok(t, { colour: e.target.value }).then(chrome) }))),
      el('div', { class: 'bm-ctlrow' },
        el('button', { type: 'button', class: 'btn small', onclick: () => changeTok(t, { hidden: !t.hidden }, !t.hidden).then(chrome) }, t.hidden ? 'Show to players' : 'Hide from players'),
        el('button', { type: 'button', class: 'btn small', onclick: e => { if (e.currentTarget.dataset.sure) dropTok(t); else { e.currentTarget.dataset.sure = '1'; e.currentTarget.textContent = 'Remove it?'; } } }, 'Remove'))) : null;
    const canAura = dm || ((t.kind === 'pc' || !!t.companion_id) && mine().has(t.character_id));
    const A = t.aura || null;
    const auraBox = canAura ? el('section', { class: 'bm-sec bm-aurabox' }, el('h3', { class: 'pl-h' }, 'Aura'),
      el('div', { class: 'bm-ctlrow' },
        el('label', { class: 'bm-lab col' }, 'Reaches', el('select', { class: 'select', onchange: e => { const ft = Number(e.target.value); setAura(t, ft ? { ft, name: (A && A.name) || '' } : null); } },
          el('option', { value: '0', selected: !A }, 'No aura'), ...[5, 10, 15, 20, 25, 30, 40, 60].map(f => el('option', { value: String(f), selected: !!A && A.ft === f }, `${f} ft`)))),
        A ? el('label', { class: 'bm-lab col' }, 'Name', el('input', { type: 'text', maxlength: 40, value: A.name || '', placeholder: 'e.g. Aura of Peace', onchange: e => setAura(t, { ft: A.ft, name: e.target.value.trim() }) })) : null)) : null;
    const vOn = curMap() && visOf(curMap()).on && !VIS.missing;
    const L = t.light || null, rs = t.kind === 'pc' ? raceSight(((charOf(t) || {}).card || {}).race) : 0;
    const lightBox = vOn && canAura ? el('section', { class: 'bm-sec' }, el('h3', { class: 'pl-h' }, 'Light and sight'),
      el('div', { class: 'bm-ctlrow' },
        el('label', { class: 'bm-lab col' }, 'Carrying', el('select', { class: 'select', onchange: e => { const k = e.target.value; const P = LIGHTS.find(x => x[0] === k); setLight(t, P ? { b: P[2], d: P[3], name: P[1] } : k === 'none' ? { b: 0, d: 0, name: '' } : null); } },
          t.kind === 'pc' && raceLight(((charOf(t) || {}).card || {}).race) ? el('option', { value: '', selected: !L }, 'Their own glow (race)') : null,
          el('option', { value: 'none', selected: (!!L && !L.b && !L.d) || (!L && !(t.kind === 'pc' && raceLight(((charOf(t) || {}).card || {}).race))) }, 'No light'),
          ...LIGHTS.map(([k, nm, b2, d2]) => el('option', { value: k, selected: !!L && L.name === nm }, `${nm} (${b2} ft + ${d2} ft dim)`)))),
        dm ? el('label', { class: 'bm-lab col' }, 'Sees in the dark', el('select', { class: 'select', onchange: e => changeTok(t, { sight: e.target.value === '' ? null : Number(e.target.value) }).then(() => { VIS.cache = null; paintStage(); }) },
          el('option', { value: '', selected: t.sight == null }, t.kind === 'pc' ? `As their race (${rs ? rs + ' ft' : 'no'})` : 'No'),
          ...[0, 30, 60, 90, 120].map(f => el('option', { value: String(f), selected: t.sight != null && Number(t.sight) === f }, f ? `${f} ft` : 'Not at all')))) : el('p', { class: 'bs-fine' }, `Sees in the dark: ${sightOf(t) ? sightOf(t) + ' ft' : 'no'}.`))) : null;
    return [head, fight, ctl, auraBox, lightBox, body];
  }
  function hintPaint() {
    if (!hint) return;
    const tp = templatesHere().find(t => t.id === selTpl);
    const kids = [];
    if (flash) kids.push(el('span', { class: 'bm-flash' }, flash));
    if (S.err) kids.push(el('span', { class: 'bm-flash' }, S.err));
    if (tp) kids.push(el('span', {}, `${Number(tp.ft) || 0} ft ${(SHAPES.find(s => s[0] === tp.s) || ['', 'area'])[1].toLowerCase()}`), canDropTpl(tp) ? el('button', { type: 'button', class: 'mini', onclick: () => removeTemplates([tp.id]) }, 'Remove') : null);
    if (act && act.label) kids.push(el('span', { class: 'bm-dist' }, act.label));
    else if (ruler && ruler.label) kids.push(el('span', { class: 'bm-dist' }, ruler.label));
    hint.replaceChildren(...kids.filter(Boolean));
    hint.hidden = !kids.length;
  }

  /* ---------- the map ---------- */
  function applyView() {
    stage.style.transform = `translate(${V.tx}px, ${V.ty}px) scale(${V.k})`;
    stage.style.setProperty('--k', String(V.k));
  }
  function fit() {
    if (!view || !V.W) return;
    const w = view.clientWidth || 800, h = view.clientHeight || 600;
    V.k = Math.min(w / V.W, h / V.H);
    V.tx = (w - V.W * V.k) / 2; V.ty = (h - V.H * V.k) / 2;
    applyView();
  }
  const kMin = () => { const w = (view && view.clientWidth) || 800, h = (view && view.clientHeight) || 600; return Math.min(w / (V.W || 1), h / (V.H || 1)) * 0.5; };
  function clampView() {
    if (!view || !V.W) return;
    const w = view.clientWidth, h = view.clientHeight, pad = 80;
    V.tx = clamp(V.tx, pad - V.W * V.k, w - pad); V.ty = clamp(V.ty, pad - V.H * V.k, h - pad);
    applyView();
  }
  function zoomAt(k, cx, cy) {
    k = clamp(k, kMin(), 6);
    const ix = (cx - V.tx) / V.k, iy = (cy - V.ty) / V.k;
    V.k = k; V.tx = cx - ix * k; V.ty = cy - iy * k;
    clampView();
  }
  const zoomBy = f => { if (!view) return; zoomAt(V.k * f, view.clientWidth / 2, view.clientHeight / 2); };
  function centreOn(t) {
    const g = gridOf(curMap());
    if (!view || !V.W) return;
    const cx = g.ox + (t.x + (t.size || 1) / 2) * g.size, cy = g.oy + (t.y + (t.size || 1) / 2) * g.size;
    V.tx = view.clientWidth / 2 - cx * V.k; V.ty = view.clientHeight / 2 - cy * V.k;
    clampView();
  }
  function bounds(m) {
    if (!V.W) return null;
    const g = gridOf(m);
    const x0 = g.ox > 0 ? -1 : 0, y0 = g.oy > 0 ? -1 : 0;
    const x1 = Math.ceil((V.W - g.ox) / g.size) - 1, y1 = Math.ceil((V.H - g.oy) / g.size) - 1;
    return { x0, y0, x1, y1, n: (x1 - x0 + 1) * (y1 - y0 + 1) };
  }
  const fogged = (x, y) => { if (!fog) return false; const f = fog.flip.has(`${x},${y}`); return fog.base === 'hidden' ? !f : f; };

  function paintStage() {
    if (!root) return;
    const m = curMap();
    root.classList.toggle('dm', admin());
    if (!m) {
      stage.hidden = true;
      view.dataset.empty = S.loadedFor !== S.camp ? 'Opening the battle map…' : admin() ? 'Choose or add a battle map in Set up.' : 'The DM hasn’t put a battle map up yet.';
      if (admin() && S.loadedFor === S.camp && !(S.maps || []).length && !sideOpen) { sideOpen = true; chrome(); }
      return;
    }
    const src = srcOf(m);
    const want = m.id + '|' + (m.image_path || m.atlas_id || '');
    if (src && img.dataset.key !== want) { img.dataset.key = want; V.W = 0; img.src = src; }
    if (!src || !V.W || !img.complete) { stage.hidden = true; view.dataset.empty = src ? 'Opening the map…' : 'Opening the map picture…'; return; }
    stage.hidden = false; view.dataset.empty = '';
    if (V.fitted !== m.id) { V.fitted = m.id; fit(); }
    stage.style.width = V.W + 'px'; stage.style.height = V.H + 'px';
    applyView();
    const g = gridOf(m);
    // the grid and the templates
    svgBase.setAttribute('viewBox', `0 0 ${V.W} ${V.H}`); svgBase.setAttribute('width', V.W); svgBase.setAttribute('height', V.H);
    svgTop.setAttribute('viewBox', `0 0 ${V.W} ${V.H}`); svgTop.setAttribute('width', V.W); svgTop.setAttribute('height', V.H);
    const kids = [];
    if (g.lines) {
      const defs = sv('defs');
      const pat = sv('pattern', { id: 'bm-grid-pat', x: g.ox, y: g.oy, width: g.size, height: g.size, patternUnits: 'userSpaceOnUse' });
      pat.append(sv('path', { d: `M ${g.size} 0 L 0 0 0 ${g.size}`, class: 'bm-gl' }));
      defs.append(pat); kids.push(defs, sv('rect', { x: 0, y: 0, width: V.W, height: V.H, fill: 'url(#bm-grid-pat)', class: 'bm-grid' }));
    }
    for (const t of templatesHere()) kids.push(tplShapeEl(t, g, t.id === selTpl));
    for (const t of S.tokens) {
      const ft = t.aura && Number(t.aura.ft);
      if (!ft) continue;
      const s = t.size || 1, cx = g.ox + (t.x + s / 2) * g.size, cy = g.oy + (t.y + s / 2) * g.size;
      const ring = sv('circle', { cx, cy, r: (ft / g.feet + s / 2) * g.size, class: 'bm-aura' + (t.hidden ? ' hid' : ''), style: `--c:${t.colour || KIND_COLOUR[t.kind]}` });
      const tt = sv('title'); tt.textContent = `${t.label}: ${t.aura.name ? t.aura.name + ', ' : ''}${ft} ft`; ring.append(tt);
      kids.push(ring);
    }
    // walls, doors and lights: the DM sees them all; players see the doors they've found
    const VZ = visOf(m), b = bounds(m);
    const vz = VZ.on && b ? vision(m, b) : null;
    if (vz) explore(m, b, vz);
    for (const w of VZ.walls) {
      if (!admin()) {   // a door shows once the party has seen a square on either side of it
        if (!w[4] || !vz) continue;
        const mx = (w[0] + w[2]) / 2, my = (w[1] + w[3]) / 2;
        const sides = w[1] === w[3] ? [[Math.floor(mx), my - 1], [Math.floor(mx), my]] : w[0] === w[2] ? [[mx - 1, Math.floor(my)], [mx, Math.floor(my)]] : [[Math.floor(mx), Math.floor(my)]];
        if (sides.every(([x, y]) => fogged(x, y))) continue;
      }
      kids.push(sv('line', { x1: g.ox + w[0] * g.size, y1: g.oy + w[1] * g.size, x2: g.ox + w[2] * g.size, y2: g.oy + w[3] * g.size, class: 'bm-wall' + (w[4] === 1 ? ' door' : w[4] === 2 ? ' door open' : '') + (admin() ? '' : ' pl') }));
    }
    if (admin()) for (const l of VZ.lights) {
      const cx = g.ox + (l.x + .5) * g.size, cy = g.oy + (l.y + .5) * g.size;
      if (tool === 'vis') kids.push(sv('circle', { cx, cy, r: (l.b + l.d) / g.feet * g.size, class: 'bm-lightr' }));
      const c = sv('circle', { cx, cy, r: g.size * .18, class: 'bm-light' }); const tt = sv('title'); tt.textContent = `${l.name || 'Light'}: ${l.b} ft bright, ${l.d} ft dim`; c.append(tt); kids.push(c);
    }
    svgBase.replaceChildren(...kids);
    // the fog: one pixel a square, stretched over the map
    if (b && fog && fog.map === m.id) {
      const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1;
      // with party sight, 4 pixels a square, smoothed, so light fades at its edge without bleeding through walls
      const q = vz ? 4 : 1;
      fogCv.width = w * q; fogCv.height = h * q;
      const ctx = fogCv.getContext('2d'), im = ctx.createImageData(w * q, h * q);
      const dm = admin(), a = dm ? 120 : 255, party = asParty();
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let al = 0;
        if (vz) {
          const sn = vz.seen[y * w + x], gone = fogged(x + b.x0, y + b.y0);
          al = party ? (sn === 2 ? 0 : sn === 1 ? 80 : gone ? 255 : 175) : (sn ? 0 : gone ? 130 : 70);
        } else if (fogged(x + b.x0, y + b.y0)) al = a;
        if (al) for (let yy = 0; yy < q; yy++) for (let xx = 0; xx < q; xx++) { const i = ((y * q + yy) * w * q + x * q + xx) * 4; im.data[i] = 30; im.data[i + 1] = 21; im.data[i + 2] = 14; im.data[i + 3] = al; }
      }
      ctx.putImageData(im, 0, 0);
      Object.assign(fogCv.style, { left: g.ox + b.x0 * g.size + 'px', top: g.oy + b.y0 * g.size + 'px', width: w * g.size + 'px', height: h * g.size + 'px' });
      fogCv.classList.toggle('soft', !!vz);
      fogCv.hidden = false;
    } else fogCv.hidden = true;
    // the tokens: kept between paints so they glide rather than blink
    const seen = new Set();
    const me = mine();
    for (const t of S.tokens) {
      seen.add(t.id);
      const layer = t.kind === 'pc' || t.companion_id ? tokHigh : tokLow;
      let n = stage.querySelector(`.bm-tok[data-id="${t.id}"]`);
      if (!n) n = el('div', { class: 'bm-tok', 'data-id': t.id }, el('span', { class: 'bm-face' }), el('span', { class: 'bm-pin', 'aria-hidden': 'true', hidden: true }), el('span', { class: 'bm-nm' }));
      if (n.parentNode !== layer) layer.append(n);
      if (act && act.kind === 'tok' && act.t.id === t.id && act.moved) continue;   // being dragged: leave it under the pointer
      const s = t.size || 1, x = fightOf(t);
      const out = vz && !vz.inSight.has(t.id) ? (asParty() ? ' vis-out' : ' vis-dim') : '';
      n.className = `bm-tok k-${t.kind} ${healthClass(t)}` + (t.hidden ? ' hid' : '') + (x && x.now ? ' now' : '') + (sel === t.id ? ' sel' : '') + (me.has(t.character_id) ? ' me' : '') + (canMove(t) ? ' can' : '') + out;
      Object.assign(n.style, { left: g.ox + t.x * g.size + 'px', top: g.oy + t.y * g.size + 'px', width: s * g.size + 'px', height: s * g.size + 'px' });
      n.style.setProperty('--c', t.colour || KIND_COLOUR[t.kind]);
      n.style.setProperty('--s', String(g.size * s));
      n.setAttribute('aria-label', t.label + (x && x.health ? `, ${x.health}` : ''));
      n.title = t.label;
      n.lastChild.textContent = t.label;
      // a character's class pin on the token's edge, from the pin their owner's last save left (campaign_characters)
      const pc = t.kind === 'pc' && t.character_id && (S.chars || []).find(c => c.id === t.character_id);
      // and their portrait as the token's face (initials when there isn't one)
      const pt = pc && pc.portrait && H.Portraits ? pc.portrait : '', face = n.firstChild;
      if (face.dataset.pt !== pt || (!pt && face.textContent !== initials(t.label))) {
        face.dataset.pt = pt;
        const f = pt ? H.Portraits.face(t.character_id, t.label, 'md', pt) : null;
        face.classList.toggle('has-pt', !!f);
        if (f) face.replaceChildren(f); else face.textContent = initials(t.label);
      }
      const pk = pc && pc.pin && H.classPin ? JSON.stringify(pc.pin) : '', badge = n.children[1];
      if (badge.dataset.pk !== pk) { badge.dataset.pk = pk; const pe = pk ? H.classPin(pc.pin, 'xs') : null; badge.replaceChildren(...(pe ? [pe] : [])); badge.hidden = !pe; }
    }
    for (const n of [...stage.querySelectorAll('.bm-tok')]) if (!seen.has(n.dataset.id)) n.remove();
    paintTop();
  }
  const initials = s => {
    const w = String(s).trim().split(/\s+/);
    const num = /^\d+$/.test(w[w.length - 1]) ? w.pop() : '';
    return ((w.length > 1 ? w[0][0] + w[1][0] : (w[0] || '?').slice(0, 2)) + num).toUpperCase().slice(0, 3);
  };
  // a template in map pixels; x and y are in squares from the grid's corner, so they stay put if the grid is nudged
  function tplShapeEl(t, g, on) {
    // anyone at the table can place one, so nothing from it is trusted: numbers are numbers, colours are colours
    const px = v => v * g.size, ox = g.ox + px(Number(t.x) || 0), oy = g.oy + px(Number(t.y) || 0);
    const L = px(clamp(Number(t.ft) || 0, 0, 1000) / g.feet), a = (Number(t.a) || 0) * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a);
    const col = /^#[0-9a-f]{6}$/i.test(t.c || '') ? t.c : tplColour(t.by);
    const attrs = { class: 'bm-tpl' + (on ? ' on' : '') + (t.draft ? ' draft' : ''), 'data-tpl': t.id || '', style: `--c:${col}` };
    let n;
    if (t.s === 'circle') n = sv('circle', { cx: ox, cy: oy, r: L, ...attrs });
    else if (t.s === 'cube') n = sv('rect', { x: ox - L / 2, y: oy - L / 2, width: L, height: L, ...attrs });
    else if (t.s === 'cone') n = sv('polygon', { points: [[ox, oy], [ox + dx * L - dy * L / 2, oy + dy * L + dx * L / 2], [ox + dx * L + dy * L / 2, oy + dy * L - dx * L / 2]].map(p => p.join(',')).join(' '), ...attrs });
    else { const w = px(1) / 2; n = sv('polygon', { points: [[ox - dy * w, oy + dx * w], [ox + dx * L - dy * w, oy + dy * L + dx * w], [ox + dx * L + dy * w, oy + dy * L - dx * w], [ox + dy * w, oy - dx * w]].map(p => p.join(',')).join(' '), ...attrs }); }
    return n;
  }
  // what's being measured or dragged right now
  function paintTop() {
    if (!svgTop) return;
    const g = gridOf(curMap());
    const kids = [];
    const line = (a, b, label) => {
      const ca = { x: g.ox + (a.x + .5) * g.size, y: g.oy + (a.y + .5) * g.size }, cb = { x: g.ox + (b.x + .5) * g.size, y: g.oy + (b.y + .5) * g.size };
      kids.push(sv('line', { x1: ca.x, y1: ca.y, x2: cb.x, y2: cb.y, class: 'bm-ruler' }), sv('circle', { cx: ca.x, cy: ca.y, r: g.size * .12, class: 'bm-rdot' }), sv('circle', { cx: cb.x, cy: cb.y, r: g.size * .12, class: 'bm-rdot' }));
      const tx = sv('text', { x: cb.x, y: cb.y - g.size * .35, class: 'bm-rtext' }); tx.textContent = label; kids.push(tx);
    };
    if (ruler && ruler.a && ruler.b) line(ruler.a, ruler.b, ruler.label);
    if (act && act.kind === 'tok' && act.moved && act.to) {
      const s = act.t.size || 1;
      kids.push(sv('rect', { x: g.ox + act.to.x * g.size, y: g.oy + act.to.y * g.size, width: s * g.size, height: s * g.size, class: 'bm-ghost' }));
      line({ x: act.from.x + (s - 1) / 2, y: act.from.y + (s - 1) / 2 }, { x: act.to.x + (s - 1) / 2, y: act.to.y + (s - 1) / 2 }, act.label);
    }
    if (act && act.kind === 'tpl' && act.draft) kids.push(tplShapeEl(act.draft, g, false));
    if (act && act.kind === 'vis' && act.moved && (VIS.mode === 'wall' || VIS.mode === 'door'))
      kids.push(sv('line', { x1: g.ox + act.a.x * g.size, y1: g.oy + act.a.y * g.size, x2: g.ox + act.b.x * g.size, y2: g.oy + act.b.y * g.size, class: 'bm-wall draft' + (VIS.mode === 'door' ? ' door' : '') }));
    svgTop.replaceChildren(...kids);
    hintPaint();
  }
  const dist = (a, b) => { const g = gridOf(curMap()); const n = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)); return `${n * g.feet} ft · ${n} square${n === 1 ? '' : 's'}`; };

  /* ---------- pointer, wheel and keys ---------- */
  const toImg = e => { const r = view.getBoundingClientRect(); return { x: (e.clientX - r.left - V.tx) / V.k, y: (e.clientY - r.top - V.ty) / V.k }; };
  const cellAt = p => { const g = gridOf(curMap()); return { x: Math.floor((p.x - g.ox) / g.size), y: Math.floor((p.y - g.oy) / g.size) }; };
  const corner = p => { const g = gridOf(curMap()); return { x: Math.round((p.x - g.ox) / g.size), y: Math.round((p.y - g.oy) / g.size) }; };
  function down(e) {
    if (!curMap() || stage.hidden) return;
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { view.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
    view.focus({ preventScroll: true });
    if (ptrs.size === 2) {   // two fingers: pinch to zoom
      const [a, b] = [...ptrs.values()];
      const r = view.getBoundingClientRect();
      act = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, k0: V.k, mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top, tx0: V.tx, ty0: V.ty };
      paintTop(); paintStage();
      return;
    }
    if (ptrs.size > 2) return;
    const p = toImg(e), tokEl = e.target.closest && e.target.closest('.bm-tok'), tplEl = e.target.closest && e.target.closest('[data-tpl]');
    const base = { sx: e.clientX, sy: e.clientY, moved: false, id: e.pointerId };
    if (e.altKey && tool !== 'grid' && tool !== 'fog') { ptrs.delete(e.pointerId); sendPing(p); e.preventDefault(); return; }
    if (e.button === 1) { act = { ...base, kind: 'pan', tx0: V.tx, ty0: V.ty }; e.preventDefault(); return; }
    const t = tokEl ? S.tokens.find(x => x.id === tokEl.dataset.id) : null;
    if (t && tool === 'move') {
      const g = gridOf(curMap());
      act = { ...base, kind: 'tok', t, el: tokEl, can: canMove(t), from: { x: t.x, y: t.y }, gx: p.x - (g.ox + t.x * g.size), gy: p.y - (g.oy + t.y * g.size), tx0: V.tx, ty0: V.ty };
    } else if (tool === 'ruler') {
      const c = cellAt(p); ruler = { a: c, b: c, label: dist(c, c) }; act = { ...base, kind: 'ruler' }; paintTop();
    } else if (tool === 'tpl') {
      const o = tplShape === 'cone' || tplShape === 'line' ? corner(p) : corner(p);
      act = { ...base, kind: 'tpl', o, draft: { s: tplShape, x: o.x, y: o.y, a: 0, ft: tplFt, by: user() && user().id, draft: true } };
      paintTop();
    } else if (tool === 'fog' && admin()) {
      act = { ...base, kind: 'fog' }; paintFog(p);
    } else if (tool === 'grid' && admin()) {
      const g = gridOf(curMap()); act = { ...base, kind: 'grid', ox0: g.ox, oy0: g.oy };
    } else if (tool === 'vis' && admin()) {
      act = { ...base, kind: 'vis', a: corner(p), b: corner(p), p };
    } else act = { ...base, kind: 'pan', tx0: V.tx, ty0: V.ty, tpl: tplEl ? tplEl.dataset.tpl : '', tok: t };
    if (act.kind === 'pan' && !act.tok) {   // press and hold on the map (without moving) pings that square
      const a = act;
      a.pressT = setTimeout(() => { if (act === a && !a.moved) { a.pinged = true; sendPing(p); } }, 550);
    }
    e.preventDefault();
  }
  function move(e) {
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!act) return;
    if (act.kind === 'pinch') {
      if (ptrs.size < 2) return;
      const [a, b] = [...ptrs.values()];
      const r = view.getBoundingClientRect();
      const k = clamp(act.k0 * (Math.hypot(a.x - b.x, a.y - b.y) / act.d0), kMin(), 6);
      const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
      const ix = (act.mx - act.tx0) / act.k0, iy = (act.my - act.ty0) / act.k0;
      V.k = k; V.tx = mx - ix * k; V.ty = my - iy * k; clampView();
      return;
    }
    if (e.pointerId !== act.id) return;
    const dx = e.clientX - act.sx, dy = e.clientY - act.sy;
    if (!act.moved && Math.hypot(dx, dy) > 4) { act.moved = true; clearTimeout(act.pressT); }
    if (!act.moved) return;
    const p = toImg(e);
    if (act.kind === 'tok' && !act.can) { act = { ...act, kind: 'pan', tx0: act.tx0, ty0: act.ty0 }; }
    if (act.kind === 'pan') { V.tx = act.tx0 + dx; V.ty = act.ty0 + dy; clampView(); }
    else if (act.kind === 'tok') {
      const g = gridOf(curMap());
      const left = p.x - act.gx, top = p.y - act.gy;
      act.el.style.left = left + 'px'; act.el.style.top = top + 'px';
      act.el.classList.add('drag');
      act.to = { x: clamp(Math.round((left - g.ox) / g.size), -10, 1000), y: clamp(Math.round((top - g.oy) / g.size), -10, 1000) };
      act.label = dist(act.from, act.to);
      paintTop();
    } else if (act.kind === 'ruler') {
      const c = cellAt(p); ruler.b = c; ruler.label = dist(ruler.a, c); paintTop();
    } else if (act.kind === 'tpl') {
      if (act.draft.s === 'cone' || act.draft.s === 'line') { const g = gridOf(curMap()); const ox = g.ox + act.o.x * g.size, oy = g.oy + act.o.y * g.size; act.draft.a = Math.round(Math.atan2(p.y - oy, p.x - ox) * 180 / Math.PI); }
      else { const c = corner(p); act.draft.x = c.x; act.draft.y = c.y; }
      paintTop();
    } else if (act.kind === 'fog') paintFog(p);
    else if (act.kind === 'vis') { act.b = corner(p); act.p = p; paintTop(); }
    else if (act.kind === 'grid') {
      const m = curMap(); const g = gridOf(m);
      m.grid = { ...g, ox: act.ox0 + dx / V.k, oy: act.oy0 + dy / V.k }; gridDirty = true;
      paintStage();
    }
  }
  function up(e) {
    ptrs.delete(e.pointerId);
    if (!act) return;
    if (act.kind === 'pinch') { if (!ptrs.size) act = null; return; }
    if (e.pointerId !== act.id) return;
    const a = act; act = null;
    clearTimeout(a.pressT);
    if (a.pinged) { if (a.el) a.el.classList.remove('drag'); paintStage(); return; }
    if (e.type === 'pointercancel') { paintStage(); return; }
    if (a.kind === 'tok') {
      a.el.classList.remove('drag');
      if (!a.moved) { sel = sel === a.t.id ? '' : a.t.id; selTpl = ''; chrome(); paintStage(); return; }
      if (a.to) moveTok(a.t, a.to.x, a.to.y); else paintStage();
    } else if (a.kind === 'pan') {
      if (!a.moved) {
        const dw = !a.tok && !a.tpl && admin() && curMap() ? (() => { const v = visOf(curMap()); const i = wallNear(inSquares(toImg(e)), v.walls); return i >= 0 && v.walls[i][4] ? i : -1; })() : -1;
        if (dw >= 0) { toggleDoor(dw); return; }
        if (a.tok) { sel = a.tok.id; selTpl = ''; }
        else if (a.tpl) selTpl = a.tpl;
        else { selTpl = ''; sel = ''; }
        chrome(); paintStage();
      }
    } else if (a.kind === 'ruler') {
      if (!a.moved) ruler = null;
      paintTop();
    } else if (a.kind === 'tpl') {
      const d = a.draft;
      const t = { id: uuid(), m: curMap().id, s: d.s, x: d.x, y: d.y, a: d.a | 0, ft: d.ft };
      S.data = { ...(S.data || {}), templates: [...((S.data && S.data.templates) || []), { ...t, by: user() && user().id }] };
      paintStage();
      addTemplate(t);
    } else if (a.kind === 'fog') { fogDirty = true; saveFog(); }
    else if (a.kind === 'vis') visClick(a);
    else if (a.kind === 'grid') { saveGrid(); chrome(); }
  }
  function toggleDoor(i) {
    const v = visOf(curMap()); const w = v.walls[i]; if (!w || !w[4]) return;
    const walls = v.walls.slice(); walls[i] = [w[0], w[1], w[2], w[3], w[4] === 1 ? 2 : 1];
    saveVision({ walls });
    say(walls[i][4] === 2 ? 'Opened the door.' : 'Closed the door.');
  }
  // the Walls & light tool: drag to draw, click to place a light, open a door or remove something
  function visClick(a) {
    const m = curMap(); if (!m) return;
    const v = visOf(m), sq = inSquares(a.p);
    if ((VIS.mode === 'wall' || VIS.mode === 'door') && a.moved && (a.a.x !== a.b.x || a.a.y !== a.b.y)) {
      saveVision({ walls: [...v.walls, [a.a.x, a.a.y, a.b.x, a.b.y, VIS.mode === 'door' ? 1 : 0]] });
      return;
    }
    if (a.moved) { paintTop(); return; }
    const c = cellAt(a.p);
    const li = v.lights.findIndex(l => l.x === c.x && l.y === c.y);
    if (VIS.mode === 'light') {
      if (li >= 0) { saveVision({ lights: v.lights.filter((_, i) => i !== li) }); return; }
      const L = LIGHTS.find(x => x[0] === VIS.lightPick) || LIGHTS[2];
      saveVision({ lights: [...v.lights, { id: uuid(), x: c.x, y: c.y, b: L[2], d: L[3], name: L[1] }] });
      return;
    }
    const wi = wallNear(sq, v.walls);
    if (VIS.mode === 'erase') {
      if (wi >= 0) saveVision({ walls: v.walls.filter((_, i) => i !== wi) });
      else if (li >= 0) saveVision({ lights: v.lights.filter((_, i) => i !== li) });
      return;
    }
    if (wi >= 0 && v.walls[wi][4]) toggleDoor(wi);
  }
  function paintFog(p) {
    const m = curMap(); if (!m) return;
    if (!fog || fog.map !== m.id) fog = { map: m.id, base: 'clear', flip: new Set() };
    const c = cellAt(p), r = (brush - 1) / 2;
    const want = fogMode === 'hide';
    for (let y = c.y - r; y <= c.y + r; y++) for (let x = c.x - r; x <= c.x + r; x++) {
      const k = `${x},${y}`;
      const flipNeeded = fog.base === 'hidden' ? !want : want;
      if (flipNeeded) fog.flip.add(k); else fog.flip.delete(k);
    }
    fogDirty = true;
    paintStage();
  }
  function fogAll(base) {
    const m = curMap(); if (!m) return;
    fog = { map: m.id, base, flip: new Set() }; fogDirty = true;
    paintStage(); saveFog();
  }
  function wheel(e) {
    if (!curMap() || stage.hidden) return;
    e.preventDefault();
    const r = view.getBoundingClientRect();
    const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomAt(V.k * Math.exp(-d * 0.0015), e.clientX - r.left, e.clientY - r.top);
  }
  function key(e) {
    if (!root || !root.isConnected) return;
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
    if (e.key === 'Escape') {
      if (act) { act = null; paintStage(); return; }
      if (ruler) { ruler = null; paintTop(); return; }
      if (sel) { sel = ''; chrome(); paintStage(); return; }
      if (selTpl) { selTpl = ''; paintStage(); return; }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = { m: 'move', r: 'ruler', t: 'tpl', f: 'fog', g: 'grid', w: 'vis' }[e.key.toLowerCase()];
    if (k && (admin() || !['fog', 'grid', 'vis'].includes(k)) && !(k === 'vis' && VIS.missing)) { setTool(k); e.preventDefault(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selTpl) { const t = templatesHere().find(x => x.id === selTpl); if (t && canDropTpl(t)) removeTemplates([t.id]); }
    else if (e.key === '+' || e.key === '=') zoomBy(1.25);
    else if (e.key === '-') zoomBy(1 / 1.25);
  }

  // the "Battle map" switch, and whether a card is open, for the table screen
  const busyNow = () => !!(act || ptrs.size);
  return { poll, isOn, setOn, view: viewFor, stop, busy: busyNow, _test: { S, V, gridOf, initials, dist: (a, b) => dist(a, b) } };
};
