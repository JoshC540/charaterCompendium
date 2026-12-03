/* Character portraits: one square picture per character.
   The picture is cropped in the browser (drag and zoom), shrunk to 512 px WebP (JPEG where the browser can't make WebP)
   and kept in the private "portraits" storage bucket as <character id>/<file>. The portraits table says which file is
   a character's current one. The owner and the DM can set or remove it; the owner, the DM and the character's campaign
   can see it (supabase/setup.sql: portraits, portrait_can_see, portrait_can_set). Pages ask for short-lived links. */
window.HandbookPortraits = function (H) {
  'use strict';
  const { el, Notes } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const BUCKET = 'portraits', SIZE = 512;

  /* ---------- which file is whose ---------- */
  const paths = new Map();      // character id → path, or '' for none
  const asked = new Set();      // ids waiting for the next lookup
  let lookT = null, missing = false;
  function note(id, path) {
    if (!id) return;
    const was = paths.get(id);
    paths.set(id, path || '');
    if (was !== (path || '') && path) sign([path]);
  }
  function pathOf(id) {
    if (!id) return '';
    if (paths.has(id)) return paths.get(id);
    if (!missing && sb()) { asked.add(id); if (!lookT) lookT = setTimeout(lookUp, 0); }
    return undefined;
  }
  async function lookUp() {
    lookT = null;
    const ids = [...asked]; asked.clear();
    if (!ids.length || !sb()) return;
    for (const id of ids) paths.set(id, paths.get(id) || '');
    const r = await sb().from('portraits').select('character_id, path').in('character_id', ids);
    if (r.error) { if (/does not exist|schema cache|relation/i.test(String(r.error.message))) missing = true; return; }
    const got = (r.data || []).filter(x => x && x.path);
    for (const x of got) paths.set(x.character_id, x.path);
    if (got.length) { sign(got.map(x => x.path)); if (H.render) H.render(); }
  }

  /* ---------- short-lived links ---------- */
  const links = new Map();      // path → { url, until }
  const waiting = new Map();    // path → <img> elements to fill in
  let signT = null;
  const pend = new Set();
  function sign(ps) {
    const now = Date.now();
    for (const p of ps) if (p && !(links.get(p) && links.get(p).until > now + 60000)) pend.add(p);
    if (pend.size && !signT) signT = setTimeout(signNow, 0);
  }
  async function signNow() {
    signT = null;
    const want = [...pend]; pend.clear();
    if (!want.length || !sb() || !sb().storage) return;
    const r = await sb().storage.from(BUCKET).createSignedUrls(want, 3600);
    if (r.error || !r.data) return;
    const now = Date.now();
    for (const x of r.data) {
      if (!x || !x.signedUrl || x.error) continue;
      links.set(x.path, { url: x.signedUrl, until: now + 3600 * 1000 });
      for (const img of waiting.get(x.path) || []) if (img.isConnected || !img.src) img.src = x.signedUrl;
      waiting.delete(x.path);
    }
  }
  const urlOf = p => { const l = p && links.get(p); return l && l.until > Date.now() ? l.url : ''; };

  /* ---------- drawing one ----------
     face(id, name, size): the portrait as a round picture, or null when the character has none (the caller keeps
     whatever it showed before: the class pin or the initial seal). size: xs 24, sm 36, md 56, lg 96 pixels. */
  function face(id, name, size = 'md', path) {
    const p = path !== undefined ? (path || '') : pathOf(id);
    if (path !== undefined) note(id, path);
    if (!p) return null;
    const img = el('img', { class: 'pt-img', alt: '', decoding: 'async', draggable: 'false' });
    const u = urlOf(p);
    if (u) img.src = u;
    else { if (!waiting.has(p)) waiting.set(p, []); waiting.get(p).push(img); sign([p]); }
    img.addEventListener('error', () => { img.closest('.pt') && img.closest('.pt').classList.add('pt-broken'); });
    return el('span', { class: `pt pt-${size}`, role: 'img', 'aria-label': name ? `Portrait of ${name}` : 'Portrait' }, img);
  }

  /* ---------- choosing and cropping a picture ---------- */
  function pickFile() {
    return new Promise(res => {
      const inp = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', style: 'display:none' });
      inp.addEventListener('change', () => { res(inp.files && inp.files[0] || null); inp.remove(); });
      document.body.append(inp);
      inp.click();
    });
  }
  // a dialog: the picture under a round window; drag to move it, the slider (or wheel, or pinch) to zoom
  function cropper(file, name) {
    return new Promise(async res => {
      let bmp;
      try { bmp = await createImageBitmap(file); } catch (e) { res({ error: 'That picture couldn’t be opened. Try a PNG, JPEG or WebP.' }); return; }
      const V = 280;                                   // the crop window, in CSS pixels
      const fit = V / Math.min(bmp.width, bmp.height); // the smallest zoom that still fills the window
      let z = 1, cx = bmp.width / 2, cy = bmp.height / 2;
      const cv = el('canvas', { class: 'pt-crop-cv', width: String(V * 2), height: String(V * 2), 'aria-label': 'Drag to move the picture' });
      const ctx = cv.getContext('2d');
      const scale = () => fit * z;
      function clampC() {
        const half = V / 2 / scale();
        cx = Math.max(half, Math.min(bmp.width - half, cx));
        cy = Math.max(half, Math.min(bmp.height - half, cy));
      }
      function draw() {
        clampC();
        const s = scale() * 2;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, cv.width, cv.height);
        ctx.setTransform(s, 0, 0, s, V - cx * s, V - cy * s);
        ctx.drawImage(bmp, 0, 0);
      }
      const zoom = el('input', { type: 'range', min: '1', max: '4', step: '0.01', value: '1', class: 'pt-zoom', 'aria-label': 'Zoom' });
      zoom.addEventListener('input', () => { z = Number(zoom.value) || 1; draw(); });
      let drag = null; const pts = new Map();
      cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); drag = { x: e.clientX, y: e.clientY, cx, cy, z, d: null }; });
      cv.addEventListener('pointermove', e => {
        if (!pts.has(e.pointerId)) return;
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const k = cv.getBoundingClientRect().width / V;   // the canvas may be shown smaller on a phone
        if (pts.size === 2) {
          const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
          if (!drag.d) drag.d = d;
          z = Math.max(1, Math.min(4, drag.z * d / drag.d)); zoom.value = String(z);
        } else { cx = drag.cx - (e.clientX - drag.x) / k / scale(); cy = drag.cy - (e.clientY - drag.y) / k / scale(); }
        draw();
      });
      const up = e => { pts.delete(e.pointerId); if (pts.size < 2 && drag) { drag = { x: e.clientX, y: e.clientY, cx, cy, z, d: null }; } };
      cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
      cv.addEventListener('wheel', e => { e.preventDefault(); z = Math.max(1, Math.min(4, z * (e.deltaY < 0 ? 1.1 : 1 / 1.1))); zoom.value = String(z); draw(); }, { passive: false });
      cv.addEventListener('keydown', e => {
        const step = 12 / scale(), mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        if (mv) { e.preventDefault(); cx += mv[0]; cy += mv[1]; draw(); }
        else if (e.key === '+' || e.key === '=') { z = Math.min(4, z * 1.1); zoom.value = String(z); draw(); }
        else if (e.key === '-') { z = Math.max(1, z / 1.1); zoom.value = String(z); draw(); }
      });
      cv.tabIndex = 0;
      const dlg = el('dialog', { class: 'hb-dialog pt-dlg', 'aria-label': 'Crop the portrait' });
      let done = false;
      const finish = v => { if (done) return; done = true; if (bmp.close) bmp.close(); dlg.close(); res(v); };
      const useIt = async () => {
        const out = el('canvas', { width: String(SIZE), height: String(SIZE) });
        const s = SIZE / (V / scale()), o = out.getContext('2d');
        o.imageSmoothingQuality = 'high';
        o.setTransform(s, 0, 0, s, SIZE / 2 - cx * s, SIZE / 2 - cy * s);
        o.drawImage(bmp, 0, 0);
        let blob = await new Promise(r => out.toBlob(r, 'image/webp', 0.85)), ext = 'webp';
        if (!blob || blob.type !== 'image/webp') { blob = await new Promise(r => out.toBlob(r, 'image/jpeg', 0.88)); ext = 'jpg'; }
        finish({ blob, ext });
      };
      dlg.append(el('div', { class: 'dlg pt-crop' },
        el('button', { class: 'dlg-x', 'aria-label': 'Close', onclick: () => finish(null) }, '×'),
        el('h2', {}, name ? `Portrait of ${name}` : 'Portrait'),
        el('p', { class: 'dlg-note' }, 'Drag the picture to place it in the circle, and zoom to fit. Arrow keys move it too.'),
        el('div', { class: 'pt-crop-box' }, cv, el('span', { class: 'pt-crop-ring', 'aria-hidden': 'true' })),
        el('label', { class: 'pt-zoom-l' }, el('span', { class: 'k' }, 'Zoom'), zoom),
        el('div', { class: 'pt-crop-btns' },
          el('button', { class: 'btn primary', onclick: useIt }, 'Use this'),
          el('button', { class: 'btn ghost', onclick: () => finish(null) }, 'Cancel'))));
      dlg.addEventListener('close', () => { finish(null); dlg.remove(); });
      document.body.append(dlg);
      draw(); dlg.showModal(); cv.focus();
    });
  }

  /* ---------- setting and removing ---------- */
  // choose(id, name): pick a file, crop it, upload it and make it the character's portrait. Resolves to a message.
  async function choose(id, name) {
    if (!sb() || !id) return { error: 'Save the character first, then add a portrait.' };
    const file = await pickFile();
    if (!file) return null;
    if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type)) return { error: 'That isn’t a picture this can use. Try a PNG, JPEG, WebP or GIF.' };
    if (file.size > 40 * 1024 * 1024) return { error: 'That file is over 40 MB. Try a smaller copy.' };
    const out = await cropper(file, name);
    if (!out) return null;
    if (out.error) return out;
    const path = `${id}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.${out.ext}`;
    const up = await sb().storage.from(BUCKET).upload(path, out.blob, { contentType: out.blob.type, upsert: false });
    if (up.error) return { error: setupMsg(up.error) || 'The picture couldn’t be uploaded. ' + (up.error.message || '') };
    const old = paths.get(id);
    const r = await sb().from('portraits').upsert({ character_id: id, path, updated_at: new Date().toISOString() });
    if (r.error) { sb().storage.from(BUCKET).remove([path]); return { error: setupMsg(r.error) || (Notes.friendly ? Notes.friendly(r.error) : r.error.message) }; }
    if (old && old !== path) sb().storage.from(BUCKET).remove([old]);
    links.set(path, { url: URL.createObjectURL(out.blob), until: Date.now() + 3000 * 1000 });
    paths.set(id, path);
    return { ok: 'Portrait saved.' };
  }
  async function remove(id) {
    if (!sb() || !id) return null;
    const old = paths.get(id);
    const r = await sb().from('portraits').delete().eq('character_id', id);
    if (r.error) return { error: setupMsg(r.error) || r.error.message };
    if (old) sb().storage.from(BUCKET).remove([old]);
    paths.set(id, '');
    return { ok: 'Portrait removed.' };
  }
  const setupMsg = e => /does not exist|schema cache|relation|bucket not found/i.test(String((e && e.message) || e)) ? 'Portraits need the latest supabase/setup.sql: run it in the Supabase SQL editor, then reload.' : '';

  // for the exports: the picture as a data URL (null if there isn't one or it can't be fetched)
  async function dataUrl(id, type) {
    let p = pathOf(id);
    if (p === undefined) { await lookUp(); p = paths.get(id); }
    if (!p) return null;
    if (!urlOf(p)) { pend.add(p); await signNow(); }
    const u = urlOf(p); if (!u) return null;
    try {
      let b = await (await fetch(u)).blob();
      if (type && b.type !== type) {   // Word wants JPEG: redraw it
        const bmp = await createImageBitmap(b), cv = el('canvas', { width: String(bmp.width), height: String(bmp.height) });
        const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, bmp.width, bmp.height); g.drawImage(bmp, 0, 0);
        b = await new Promise(r => cv.toBlob(r, type, 0.9));
        if (!b) return null;
      }
      return await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => res(null); fr.readAsDataURL(b); });
    } catch (e) { return null; }
  }

  // the portrait with the class pin as a small badge on its edge; or, with no portrait, just the fallback (pin or seal)
  function badged(id, name, size, pinEl, fallback, path) {
    const f = face(id, name, size, path);
    if (!f) return fallback || pinEl || null;
    return el('span', { class: `pt-badged pt-b-${size}` }, f, pinEl ? el('span', { class: 'pt-badge' }, pinEl) : null);
  }

  return { face, badged, pathOf, note, choose, remove, dataUrl };
};
