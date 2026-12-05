/* The soundboard, on the table screen. The DM uploads music, ambience and sound effects (private Supabase Storage
   bucket "sounds", under <campaign id>/<file>, listed in the sounds table) and plays them; every screen at the table
   that has turned its sound on plays the same thing, in step (table_screen.data.sound, read with the screen's poll).
   Music: one track at a time, looping. Ambience: as many layers as you like, looping. Effects: play once.
   Browsers only play sound after a click on the page, so each screen turns its own sound on. */
window.HandbookSound = function (H) {
  'use strict';
  const { el, Notes } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missing = e => /does not exist|schema cache|relation .* not|could not find the function|bucket not found/i.test(String((e && e.message) || e || ''));
  const SETUP = 'Run the latest supabase/setup.sql in the Supabase SQL editor, then reload.';
  const lsGet = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* this visit only */ } };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
  const KINDS = [['music', 'Music', 'One track at a time, on a loop'], ['ambience', 'Ambience', 'Layers that loop under the music'], ['effect', 'Effects', 'Plays once']];
  const TYPES = /^audio\/(mpeg|mp3|ogg|wav|x-wav|wave|webm|mp4|x-m4a|aac|flac)$/i;
  const MAX = 25 * 1024 * 1024;

  const S = { libOpen: null, camp: '', list: null, err: '', busy: false, msg: '', file: null, name: '', kind: 'music', loadedFor: '' };
  let on = lsGet('hb-sound-on') === '1', vol = Number(lsGet('hb-sound-vol') || 0.8);
  let playing = [];            // what the DM has playing: [{ id, s, at, loop, vol }]
  const audio = new Map();     // play id → Audio
  const urls = new Map();      // path → { url, until }
  let redraw = () => {};

  async function load(c) {
    if (!sb() || !user() || S.busy) return;
    S.busy = true;
    try {
      const r = await sb().from('sounds').select('id, campaign_id, name, path, kind, created_at').eq('campaign_id', c).order('name');
      if (c !== S.camp) return;
      S.err = r.error ? (missing(r.error) ? SETUP : friendly(r.error)) : '';
      S.list = r.error ? [] : r.data || [];
      S.loadedFor = c;
    } catch (e) { S.err = friendly(e); S.list = []; } finally { S.busy = false; }
    sync(); redraw();
  }
  async function urlOf(path) {
    const u = urls.get(path);
    if (u && u.until > Date.now() + 60000) return u.url;
    const r = await sb().storage.from('sounds').createSignedUrl(path, 3 * 3600);
    if (!r || r.error || !r.data) return '';
    urls.set(path, { url: r.data.signedUrl, until: Date.now() + 3 * 3600 * 1000 });
    return r.data.signedUrl;
  }
  const soundOf = id => (S.list || []).find(x => x.id === id);

  // make this screen's speakers match what's playing
  function sync() {
    const want = new Map(on ? playing.map(p => [p.id, p]) : []);
    for (const [id, a] of audio) if (!want.has(id)) { try { a.pause(); a.src = ''; } catch (e) { /* gone */ } audio.delete(id); }
    for (const p of want.values()) {
      const a = audio.get(p.id);
      if (a) { a.volume = Math.max(0, Math.min(1, (Number(p.vol) || 1) * vol)); continue; }
      const snd = soundOf(p.s); if (!snd) continue;
      const elapsed = (Date.now() - Date.parse(p.at)) / 1000;
      if (!p.loop && elapsed > 600) continue;   // an effect from long ago
      const n = new Audio();
      n.loop = !!p.loop; n.preload = 'auto';
      n.volume = Math.max(0, Math.min(1, (Number(p.vol) || 1) * vol));
      audio.set(p.id, n);
      urlOf(snd.path).then(url => {
        if (!url || audio.get(p.id) !== n) return;
        n.addEventListener('loadedmetadata', () => {
          const d = n.duration, t = (Date.now() - Date.parse(p.at)) / 1000;
          if (Number.isFinite(d) && d > 0) { if (p.loop) n.currentTime = t % d; else if (t < d) n.currentTime = Math.max(0, t); else { audio.delete(p.id); return; } }
          n.play().catch(() => { S.msg = 'Click Sound on again to let this screen play sound.'; redraw(); });
        }, { once: true });
        n.src = url;
      });
    }
  }
  // the table screen passes what its poll read (table_screen.data.sound)
  function take(c, data) {
    if (c !== S.camp) { S.camp = c; S.list = null; S.loadedFor = ''; playing = []; sync(); }
    if (S.list === null && !S.busy) load(c);
    const p = data && Array.isArray(data.playing) ? data.playing.filter(x => x && x.id && x.s) : [];
    if (JSON.stringify(p) !== JSON.stringify(playing)) { playing = p; sync(); }
  }

  /* ---------- the DM's changes ---------- */
  async function setPlaying(next, setScreen) {
    playing = next; sync(); redraw();
    const m = await setScreen({ sound: { playing: next, v: Date.now() } });
    if (m) { S.msg = m; redraw(); }
  }
  function play(snd, setScreen) {
    const now = new Date().toISOString();
    let next = playing.slice();
    const live = snd.kind !== 'effect' && next.some(p => p.s === snd.id);
    if (snd.kind === 'music') next = next.filter(p => (soundOf(p.s) || {}).kind !== 'music');
    if (live) next = next.filter(p => p.s !== snd.id);   // playing already: this stops it
    else next.push({ id: uuid(), s: snd.id, at: now, loop: snd.kind !== 'effect', vol: 1 });
    // effects that have finished drop off the list
    next = next.filter(p => p.loop || Date.now() - Date.parse(p.at) < 120000).slice(-12);
    setPlaying(next, setScreen);
  }
  const stop = (id, setScreen) => setPlaying(playing.filter(p => p.id !== id), setScreen);
  const level = (id, v, setScreen) => setPlaying(playing.map(p => p.id === id ? { ...p, vol: v } : p), setScreen);
  async function upload() {
    const f = S.file;
    if (!f) return 'Choose a sound file first.';
    if (!TYPES.test(f.type) && !/\.(mp3|ogg|oga|wav|m4a|aac|flac|webm)$/i.test(f.name)) return 'That isn’t a sound file this can play. Try MP3, OGG, WAV or M4A.';
    if (f.size > MAX) return 'That file is over 25 MB. Try a shorter or smaller copy (MP3 or OGG).';
    const ext = (f.name.match(/\.([a-z0-9]{2,5})$/i) || [, 'mp3'])[1].toLowerCase();
    const path = `${S.camp}/${uuid()}.${ext}`;
    const type = TYPES.test(f.type) ? f.type : ext === 'ogg' || ext === 'oga' ? 'audio/ogg' : ext === 'wav' ? 'audio/wav' : ext === 'm4a' ? 'audio/mp4' : 'audio/mpeg';
    const up = await sb().storage.from('sounds').upload(path, f, { contentType: type, upsert: false });
    if (up.error) return missing(up.error) ? SETUP : friendly(up.error);
    const name = (S.name.trim() || f.name.replace(/\.[^.]+$/, '')).slice(0, 80);
    const ins = await sb().from('sounds').insert({ campaign_id: S.camp, name, path, kind: S.kind });
    if (ins.error) { await sb().storage.from('sounds').remove([path]); return missing(ins.error) ? SETUP : friendly(ins.error); }
    S.file = null; S.name = '';
    await load(S.camp);
    return `Added ${name}.`;
  }
  async function drop(snd, setScreen) {
    if (playing.some(p => p.s === snd.id)) await setPlaying(playing.filter(p => p.s !== snd.id), setScreen);
    const r = await sb().from('sounds').delete().eq('id', snd.id);
    if (r.error) return friendly(r.error);
    await sb().storage.from('sounds').remove([snd.path]);
    await load(S.camp);
    return `Removed ${snd.name}.`;
  }

  /* ---------- the card on the table screen ---------- */
  function card(c, data, opts) {
    redraw = (opts && opts.redraw) || redraw;
    take(c, data);
    const setScreen = (opts && opts.setScreen) || (async () => '');
    const dm = admin();
    const now = playing.filter(p => p.loop || Date.now() - Date.parse(p.at) < 60000).map(p => ({ p, snd: soundOf(p.s) })).filter(x => x.snd);
    const run = async fn => { S.msg = 'Working…'; redraw(); try { S.msg = (await fn()) || ''; } catch (e) { S.msg = friendly(e); } redraw(); };
    const head = el('div', { class: 'snd-me' },
      el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: on, onchange: e => { on = e.target.checked; lsSet('hb-sound-on', on ? '1' : ''); S.msg = ''; sync(); redraw(); } }), 'Sound on this screen'),
      el('label', { class: 'snd-vol' }, el('span', { class: 'sr-only' }, 'Volume'), el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(vol), 'aria-label': 'Volume on this screen',
        oninput: e => { vol = Number(e.target.value); lsSet('hb-sound-vol', String(vol)); sync(); } })));
    const nowList = now.length ? el('ul', { class: 'snd-now' }, ...now.map(({ p, snd }) => el('li', {},
      el('span', { class: 'snd-k k-' + snd.kind, 'aria-hidden': 'true' }), el('span', { class: 'nm' }, snd.name),
      dm ? el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(p.vol == null ? 1 : p.vol), 'aria-label': `Volume of ${snd.name} for everyone`, onchange: e => level(p.id, Number(e.target.value), setScreen) }) : null,
      dm ? el('button', { class: 'mini', onclick: () => stop(p.id, setScreen) }, 'Stop') : null))) : el('p', { class: 'ts-none' }, 'Nothing playing.');
    const kids = [el('h2', {}, 'Sound'), head, nowList];
    if (dm) {
      const list = S.list || [];
      kids.push(
        now.length > 1 ? el('button', { class: 'mini', onclick: () => setPlaying([], setScreen) }, 'Stop everything') : null,
        el('details', { class: 'snd-lib', open: (S.libOpen != null ? S.libOpen : !list.length) || null, ontoggle: e => { S.libOpen = e.currentTarget.open; } }, el('summary', {}, `Your sounds (${list.length})`),
          S.err ? el('p', { class: 'notes-msg' }, S.err) : null,
          ...KINDS.map(([k, label, tip]) => {
            const xs = list.filter(x => x.kind === k);
            return xs.length ? el('div', { class: 'snd-group' }, el('h3', { class: 'pl-h', title: tip }, label),
              el('ul', { class: 'snd-list' }, ...xs.map(x => {
                const live = playing.some(p => p.s === x.id && (p.loop || Date.now() - Date.parse(p.at) < 60000));
                return el('li', { class: live ? 'on' : '' }, el('button', { class: 'btn small' + (live ? ' primary' : ''), 'aria-pressed': k === 'effect' ? null : String(live), onclick: () => play(x, setScreen) }, live && k !== 'effect' ? '■' : '▶', el('span', { class: 'sr-only' }, live && k !== 'effect' ? ` Stop ${x.name}` : ` Play ${x.name}`)),
                  el('span', { class: 'nm' }, x.name),
                  el('button', { class: 'mini', 'aria-label': `Remove ${x.name}`, onclick: e => { if (e.currentTarget.dataset.sure) run(() => drop(x, setScreen)); else { e.currentTarget.dataset.sure = '1'; e.currentTarget.textContent = 'Remove it?'; } } }, '×'));
              }))) : null;
          }),
          el('div', { class: 'snd-add' },
            el('label', { class: 'bm-lab col' }, 'Add a sound', el('input', { type: 'file', accept: 'audio/*,.mp3,.ogg,.wav,.m4a', onchange: e => { S.file = e.target.files[0] || null; if (S.file && !S.name) S.name = S.file.name.replace(/\.[^.]+$/, ''); redraw(); } })),
            el('label', { class: 'bm-lab col' }, 'Name', el('input', { type: 'text', maxlength: 80, value: S.name, placeholder: 'e.g. Tavern at night', oninput: e => { S.name = e.target.value; } })),
            el('label', { class: 'bm-lab col' }, 'Kind', el('select', { class: 'select', onchange: e => { S.kind = e.target.value; } }, ...KINDS.map(([k, t]) => el('option', { value: k, selected: S.kind === k }, t)))),
            el('button', { class: 'btn small', disabled: !S.file, onclick: () => run(upload) }, 'Upload'),
            el('p', { class: 'bs-fine' }, 'MP3, OGG, WAV or M4A, up to 25 MB each. Supabase’s free plan holds about 1 GB of files in all.'))));
    }
    if (S.msg) kids.push(el('p', { class: 'notes-msg', role: 'status' }, S.msg));
    return el('section', { class: 'ts-card ts-sound' }, ...kids);
  }
  // leaving the table screen stops the sound on this screen
  function leave() { playing = []; sync(); S.camp = ''; }
  return { card, leave };
};
