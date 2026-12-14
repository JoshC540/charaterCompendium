/* Live character sheets: HP, temporary HP, statuses, death saves, daily spell uses and uses-per-rest trackers, kept at the table.
   One row per character in Supabase (character_play), changed only through play_change(), so the DM's damage
   from the combat tracker and the player's healing on their phone never overwrite each other.
   Updates arrive by Supabase Realtime where it's on, and by a light poll while a sheet or the tracker is open. */
window.HandbookPlay = function (H) {
  'use strict';
  const { el, render } = H;
  const Notes = H.Notes;
  const sb = () => Notes && Notes.client();
  const user = () => Notes && Notes.user();

  const cache = new Map();          // character id -> { data, updated_at, updated_by }
  const watched = new Set();
  const pending = new Map();        // character id -> number of writes in flight (a poll mustn't undo them)
  const NEWUX = () => document.documentElement.dataset.layout === 'new';   // the new layout (ux.js, ux-table.js)
  const syncing = new Set();        // characters whose max HP is being set from their sheet
  let channel = null, live = false, pollT = null, lastErr = '';
  const PERS = [['combat', 'Per combat'], ['rest', 'Per rest'], ['long', 'Per long rest'], ['day', 'Per day'], ['session', 'Per session'], ['arc', 'Per arc'], ['none', 'Doesn’t reset']];
  const PER_LABEL = Object.fromEntries(PERS);
  const uid = () => Math.random().toString(36).slice(2, 9);
  const statusList = () => ((H.statuses && H.statuses()) || { statuses: [] }).statuses;
  const stOf = id => statusList().find(s => s.id === id);
  const stCap = id => { const n = parseInt((stOf(id) || {}).max, 10); return isNaN(n) ? Infinity : n; };

  const concUi = new Map();   // character id → { text, busy, msg } for the concentration box
  const resting = new Set(), restNote = new Map();   // short rests rolling now, and what the last rest did
  let redrawT = 0;
  const redraw = () => { if (redrawT) return; redrawT = setTimeout(() => { redrawT = 0; render(); }, 60); };

  /* Bad signal at the table: a change that can't reach the server waits on this device (localStorage) and is sent,
     in order, as soon as the connection is back. HP changes are sent as damage or healing, so they add up correctly
     with whatever the DM did meanwhile; statuses and uses are sent as they were set. */
  const QKEY = 'hb-play-queue';
  const qLoad = () => { try { const q = JSON.parse(localStorage.getItem(QKEY) || '[]'); return Array.isArray(q) ? q : []; } catch (e) { return []; } };
  const qSave = q => { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch (e) { /* storage blocked: kept for this visit */ } };
  let queue = qLoad(), flushing = false;
  const queued = id => queue.filter(x => x.id === id).length;
  const isNet = e => (typeof navigator !== 'undefined' && navigator.onLine === false) || /fetch|network|load failed|timed? ?out|offline|ERR_INTERNET/i.test(String((e && (e.message || e)) || ''));
  async function flush() {
    if (flushing || !queue.length || !sb() || !user()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    flushing = true;
    while (queue.length) {
      const x = queue[0];
      let res;
      try { res = await sb().rpc('play_change', { ch: x.id, hp_delta: x.delta | 0, patch: x.patch || {} }); } catch (e) { res = { error: e }; }
      if (res.error && isNet(res.error)) break;                 // still offline: try again later
      queue.shift(); qSave(queue);
      if (res.error) lastErr = Notes.friendly(res.error);        // refused (not the network): drop it and say why
      else if (!queued(x.id) && !pending.get(x.id)) cache.set(x.id, { data: res.data || (cache.get(x.id) || {}).data, updated_at: new Date().toISOString(), updated_by: user().id });
    }
    flushing = false;
    redraw();
  }
  if (typeof window !== 'undefined') { window.addEventListener('online', () => flush()); setTimeout(flush, 1500); }

  function put(row) {
    if (!row || !row.character_id) return false;
    if (pending.get(row.character_id) || queued(row.character_id)) return false;
    const old = cache.get(row.character_id);
    if (old && old.updated_at && row.updated_at && old.updated_at === row.updated_at && JSON.stringify(old.data) === JSON.stringify(row.data)) return false;
    cache.set(row.character_id, { data: row.data || {}, updated_at: row.updated_at, updated_by: row.updated_by });
    return true;
  }

  async function load(ids) {
    ids = [...new Set(ids)].filter(Boolean);
    if (!ids.length || !sb() || !user()) return;
    const { data, error } = await sb().from('character_play').select('character_id, data, updated_at, updated_by').in('character_id', ids);
    if (error) { lastErr = Notes.friendly(error); if (/character_play|play_change/.test(lastErr)) lastErr = 'Run the latest supabase/setup.sql to switch on live sheets.'; return; }
    lastErr = '';
    let changed = false;
    for (const r of data || []) changed = put(r) || changed;
    for (const id of ids) if (!cache.has(id)) { cache.set(id, { data: {} }); changed = true; }
    if (changed) redraw();
  }

  // apply a change: hp delta (damage negative, healing positive) and/or whole keys to replace
  async function change(id, delta, patch) {
    if (!sb() || !user()) return;
    const cur = (cache.get(id) || { data: {} }).data;
    // show it straight away; the server's answer replaces it
    const guess = { ...cur, ...(patch || {}) };
    if (delta) {
      const mx = guess.max | 0; let hp = guess.hp == null ? mx : guess.hp | 0; let tmp = Math.max(0, guess.temp | 0);
      if (delta < 0) { let d = -delta; const t = Math.min(tmp, d); tmp -= t; d -= t; hp = Math.max(0, hp - d); } else hp = mx ? Math.min(mx, hp + delta) : hp + delta;
      guess.hp = hp; guess.temp = tmp;
    }
    cache.set(id, { ...(cache.get(id) || {}), data: guess });
    pending.set(id, (pending.get(id) || 0) + 1);
    render();
    let res;
    if (queue.length || (typeof navigator !== 'undefined' && navigator.onLine === false)) res = { error: { message: 'offline' } };   // keep the order: queue behind earlier changes
    else { try { res = await sb().rpc('play_change', { ch: id, hp_delta: delta | 0, patch: patch || {} }); } catch (e) { res = { error: e }; } }
    const { data, error } = res;
    pending.set(id, pending.get(id) - 1);
    if (error && isNet(error)) { queue.push({ id, delta: delta | 0, patch: patch || {}, at: Date.now() }); qSave(queue); redraw(); flush(); return; }
    if (error) { lastErr = Notes.friendly(error); if (/play_change|character_play/.test(lastErr)) lastErr = 'Run the latest supabase/setup.sql to switch on live sheets.'; await load([id]); render(); return; }
    lastErr = '';
    if (!pending.get(id)) cache.set(id, { data: data || guess, updated_at: new Date().toISOString(), updated_by: user().id });
    redraw();
  }

  // keep these characters fresh while something on screen shows them
  function watch(ids) {
    const before = [...watched].join();
    watched.clear();
    for (const id of ids) if (id) watched.add(id);
    if ([...watched].join() !== before) load([...watched]);
    if (watched.size && !channel && sb() && sb().channel) {
      try {
        channel = sb().channel('play-live')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'character_play' }, p => { if (p && p.new && put(p.new)) redraw(); })
          .subscribe(status => { live = status === 'SUBSCRIBED'; });
      } catch (e) { channel = null; live = false; }
    }
    if (watched.size && !pollT) pollT = setInterval(() => {
      if (!watched.size) { clearInterval(pollT); pollT = null; return; }
      if (document.visibilityState === 'visible') { flush(); load([...watched]); }
    }, live ? 15000 : 4000);
  }

  const get = id => (cache.get(id) || { data: null }).data;

  /* ---------- rests ---------- */
  // a short or long rest, exactly as the Play sheet's rest buttons take it. at: the sheet as it was drawn
  // ({ id, opts, p, hp, max, trk }, opts being the sheet's own). Gives back what the rest did, as the sheet says it.
  const restSheets = new Map();   // character id → { opts, at }: the character's own Play sheet that its player or the DM can change, last drawn at
  async function takeRest(kind, at) {
    const { id, opts, p, hp, max, trk } = at;
    const resetList = pers => trk.map(t => pers.includes(t.per) ? { ...t, used: 0 } : t);
    const Leg = H.legend && H.legend();
    const legRest = pers => (Leg && opts.legendItems ? Leg.restPatch(p, pers, opts.legendItems) : {});
    const armourThp = Math.max(0, opts.armourThp | 0);
    if (kind === 'long') {
      restNote.set(id, `Long rest: full HP${armourThp ? `, ${armourThp} temp HP from your armour` : ''}, and your uses are back.`);
      change(id, 0, { hp: max, temp: armourThp, saves: { pass: 0, fail: 0 }, trackers: resetList(['combat', 'rest', 'long']), ...legRest(['combat', 'rest', 'long', 'turn']) });
      return restNote.get(id);
    }
    if (resting.has(id)) return null;
    const die = String(opts.hitDie || '').match(/(\d*)d(\d+)/i);
    let gain = 0, how = '';
    if (die && hp < max) {
      resting.add(id); render();
      const dice = `${die[1] || 1}d${die[2]}`;
      let r = null;
      if (opts.campaign) { try { r = await sb().rpc('roll_dice', { c: opts.campaign, ch: id, what: 'Short rest: hit die', dice, need: null, mode: 'normal', bonus: 0, exh: 0, halve: false, secret: false }); } catch (e) { r = null; } }
      if (r && !r.error && r.data) { gain = r.data.total | 0; how = ' (in the dice log)'; }
      else { const n = Math.max(1, parseInt(die[1] || '1', 10)), f = parseInt(die[2], 10); for (let k = 0; k < n; k++) gain += 1 + Math.floor(Math.random() * f); }
      resting.delete(id);
      restNote.set(id, `Short rest: rolled ${dice} for ${gain} HP${how}.`);
    } else restNote.set(id, hp >= max ? 'Short rest: already at full HP.' : 'Short rest: no hit die on the sheet to roll.');
    // the roll took a moment: rest from the sheet as it is now, not as it was when the button was drawn
    const now = get(id) || p, nowTrk = Array.isArray(now.trackers) ? now.trackers : trk;
    change(id, gain, { trackers: nowTrk.map(t => ['combat', 'rest', 'turn'].includes(t.per) ? { ...t, used: 0 } : t),
      ...(Leg && opts.legendItems ? Leg.restPatch(now, ['combat', 'rest', 'turn'], opts.legendItems) : {}) });
    return restNote.get(id);
  }
  // Play.rest(id, 'short' | 'long'): the same rest as the buttons on that character's Play sheet, for other parts of the
  // site (the new layout's search box). It needs that sheet to have been drawn on this device by someone who can change
  // it (see restReady), and reads the character's live numbers as they are now. Resolves to what the rest did, or null
  // when it couldn't rest (no sheet yet, signed out, or a short rest already rolling).
  function rest(id, kind) {
    const r = restSheets.get(id);
    if (!r || !sb() || !user() || !cache.has(id) || (kind !== 'short' && kind !== 'long')) return Promise.resolve(null);
    const p = (cache.get(id) || { data: {} }).data || {};
    const max = p.max || r.opts.maxHp || 0;
    return takeRest(kind, { id, opts: r.opts, p, hp: p.hp == null ? max : p.hp, max, trk: p.trackers || [] });
  }
  // when that character's own Play sheet was last drawn with rest buttons (0: not yet), so a caller can open Play and wait for it
  const restReady = id => (restSheets.get(id) || { at: 0 }).at;

  /* ---------- the sheet ---------- */
  const ago = t => { if (!t) return ''; const s = Math.max(0, (Date.now() - Date.parse(t)) / 1000); return s < 50 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`; };

  // opts: { id, name, maxHp, canEdit, suggestions: [{name, per, max}], compact, hitDie, armourThp, campaign }
  function sheet(opts) {
    const id = opts.id;
    if (!cache.has(id)) load([id]);
    watch([...watched, id]);
    const row = cache.get(id) || { data: {} };
    const p = row.data || {};
    const edit = !!opts.canEdit;
    // the sheet's max HP follows the character; set it (and full HP) the first time. Only the character's own page
    // writes it (opts.syncMax): it is the one that counts the DM's grants, so two screens can't fight over max HP.
    if (edit && opts.syncMax && opts.maxHp && row.data && cache.has(id) && p.max !== opts.maxHp && !pending.get(id) && !syncing.has(id)) {
      const hp = p.hp == null ? opts.maxHp : Math.min(p.hp, opts.maxHp);
      syncing.add(id);
      setTimeout(() => change(id, 0, { max: opts.maxHp, hp }).finally(() => syncing.delete(id)), 0);
    }
    const max = p.max || opts.maxHp || 0;
    const hp = p.hp == null ? max : p.hp;
    const temp = p.temp | 0;
    const down = max > 0 && hp <= 0;

    const amt = el('input', { type: 'number', min: '0', inputmode: 'numeric', placeholder: 'amount', 'aria-label': 'Damage or healing', class: 'pl-amt', disabled: !edit });
    const doHp = sign => { const n = parseInt(amt.value, 10); if (n > 0) { amt.value = ''; change(id, sign * n); } };
    amt.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doHp(-1); } });
    const bar = el('span', { class: 'pl-bar' + (hp / (max || 1) <= 0.33 ? ' low' : hp / (max || 1) <= 0.66 ? ' mid' : ''), 'data-bar': 'pl:' + id },
      el('span', { class: 'hp', style: `width:${max ? Math.min(100, hp / max * 100) : 0}%` }),
      temp ? el('span', { class: 'tmp', style: `width:${max ? Math.min(100, temp / max * 100) : 0}%` }) : null);
    const hpBox = el('section', { class: 'pl-hp' + (down ? ' down' : '') },
      el('div', { class: 'pl-hpnum' },
        el('span', { class: 'k' }, 'HP'),
        el('span', { class: 'v' }, String(hp), el('small', {}, ` / ${max || '–'}`)),
        temp ? el('span', { class: 'pl-temp' }, `+${temp} temporary`) : null,
        opts.armourThp ? el('span', { class: 'bs-fine pl-athp' }, `Armour: ${opts.armourThp} temp HP each long rest`) : null,
        down ? el('span', { class: 'pl-down' }, 'Down') : null),
      bar,
      edit ? el('div', { class: 'pl-dmg' }, amt,
        el('button', { class: 'btn small primary', onclick: () => doHp(-1) }, 'Damage'),
        el('button', { class: 'btn small', onclick: () => doHp(1) }, 'Heal'),
        el('label', { class: 'pl-tempf' }, el('span', {}, 'Temp HP'),
          el('input', { type: 'number', min: '0', inputmode: 'numeric', value: String(temp), onchange: e => change(id, 0, { temp: Math.max(0, parseInt(e.target.value, 10) || 0) }) }))) : null,
      edit && down ? el('button', { class: 'mini', onclick: () => change(id, 0, { hp: max, saves: { pass: 0, fail: 0 } }) }, 'Back to full HP') : null);

    // death saves while down
    const saves = p.saves || { pass: 0, fail: 0 };
    const pip = (k, i) => el('button', { type: 'button', class: 'pl-pip ' + k + (i < (saves[k] | 0) ? ' on' : ''), disabled: !edit, 'aria-label': `${k === 'pass' ? 'Passed' : 'Failed'} death save ${i + 1}`,
      onclick: () => change(id, 0, { saves: { ...saves, [k]: i < (saves[k] | 0) ? i : i + 1 } }) });
    const deathBox = down ? el('section', { class: 'pl-saves' }, el('span', { class: 'k' }, 'Death saves'),
      el('span', { class: 'grp' }, el('span', { class: 'lbl' }, 'Passed'), ...[0, 1, 2].map(i => pip('pass', i))),
      el('span', { class: 'grp' }, el('span', { class: 'lbl' }, 'Failed'), ...[0, 1, 2].map(i => pip('fail', i))),
      (saves.pass | 0) >= 3 ? el('span', { class: 'pl-stable' }, 'Stable') : (saves.fail | 0) >= 3 ? el('span', { class: 'pl-dead' }, 'Dead') : el('span', { class: 'bs-fine' }, 'Your DM says when to roll.')) : null;

    // statuses (the shared list from Core rules)
    const sts = p.statuses || {};
    const setSt = (k, n) => { const next = { ...sts }; if (n > 0) next[k] = Math.min(stCap(k), n); else delete next[k]; change(id, 0, { statuses: next }); };
    const stRows = Object.entries(sts).filter(([, n]) => n > 0).map(([k, n]) => {
      const s0 = stOf(k);
      const lv = s0 && s0.levels ? ` Level ${Math.min(n, s0.levels.length)}: ${s0.levels[Math.min(n, s0.levels.length) - 1]}.` : '';
      return el('div', { class: 'pl-st', 'data-st': k },
        el('span', { class: 'nm' }, s0 ? s0.name : k),
        edit ? el('span', { class: 'bs-count' },
          el('button', { type: 'button', class: 'bs-step', 'aria-label': `One fewer ${k}`, onclick: () => setSt(k, n - 1) }, '−'),
          el('span', { class: 'v' }, String(n)),
          el('button', { type: 'button', class: 'bs-step', 'aria-label': `One more ${k}`, disabled: n >= stCap(k), onclick: () => setSt(k, n + 1) }, '+')) : el('span', { class: 'v' }, `×${n}`),
        s0 ? el('span', { class: 'tx' }, `${s0.effect.replace(/\.$/, '')}.${lv} Ends: ${s0.ends.replace(/\.$/, '')}.`) : null);
    });
    let stSel = null;
    if (edit) {
      stSel = el('select', { class: 'select pl-stadd', 'aria-label': 'Add a status' }, el('option', { value: '' }, 'Add a status…'), ...statusList().map(s0 => el('option', { value: s0.id }, s0.name)));
      stSel.addEventListener('change', () => { if (stSel.value) setSt(stSel.value, (sts[stSel.value] || 0) + 1); });
    }
    const stBox = el('section', { class: 'pl-sec' }, el('h2', {}, 'Statuses', el('a', { class: 'pl-help', href: '#tab=adv&item=adv%2Fcore-rules%2Fstatus-effects', title: 'What each status does' }, 'How they work')),
      stRows.length ? el('div', { class: 'pl-sts' }, ...stRows) : el('p', { class: 'pl-none' }, 'None.'), stSel);

    // uses per rest, per day and so on
    const trk = p.trackers || [];
    const setTrk = next => change(id, 0, { trackers: next });
    const tRows = trk.map((t, i) => el('div', { class: 'pl-trk' },
      el('span', { class: 'nm' }, t.name, el('span', { class: 'per' }, PER_LABEL[t.per] || '')),
      el('span', { class: 'pips' }, ...Array.from({ length: Math.min(t.max, 20) }, (_, k) => el('button', {
        type: 'button', class: 'pl-use' + (k < (t.used | 0) ? ' used' : ''), disabled: !edit, 'aria-label': `${t.name}: ${k < (t.used | 0) ? 'mark unused' : 'use one'}`,
        onclick: () => { const next = trk.slice(); next[i] = { ...t, used: k < (t.used | 0) ? k : k + 1 }; setTrk(next); } }))),
      el('span', { class: 'left' }, `${Math.max(0, t.max - (t.used | 0))} left`),
      edit ? el('button', { class: 'mini', 'aria-label': `Remove ${t.name}`, onclick: () => setTrk(trk.filter((_, k) => k !== i)) }, 'Remove') : null));
    const resetList = pers => trk.map(t => pers.includes(t.per) ? { ...t, used: 0 } : t);
    // legendary items' uses, charges and pools come back (or drain) with the same rests (legend.js)
    const Leg = H.legend && H.legend();
    const legRest = pers => (Leg && opts.legendItems ? Leg.restPatch(p, pers, opts.legendItems) : {});
    const legPers = Leg && opts.legendItems ? Leg.pers(opts.legendItems) : new Set();
    const reset = pers => change(id, 0, { trackers: resetList(pers), ...legRest(pers) });
    const armourThp = Math.max(0, opts.armourThp | 0);
    const restMsg = restNote.get(id) || '';
    // the rest buttons below and Play.rest() take a rest the same way (takeRest), from the sheet as drawn here
    if (edit && opts.syncMax) restSheets.set(id, { opts, at: Date.now() });
    const shortRest = () => takeRest('short', { id, opts, p, hp, max, trk });
    const longRest = () => takeRest('long', { id, opts, p, hp, max, trk });
    let addRow = null;
    if (edit) {
      const nm = el('input', { type: 'text', placeholder: 'e.g. Second Wind, tier 1 spells', maxlength: '60', 'aria-label': 'What it counts' });
      const mx = el('input', { type: 'number', min: '1', max: '20', value: '1', inputmode: 'numeric', 'aria-label': 'Uses' });
      const per = el('select', { class: 'select', 'aria-label': 'Resets' }, ...PERS.map(([k, l]) => el('option', { value: k }, l)));
      const add = () => { const n = nm.value.trim(); if (!n) { nm.focus(); return; } setTrk([...trk, { id: uid(), name: n.slice(0, 60), max: Math.max(1, Math.min(20, parseInt(mx.value, 10) || 1)), per: per.value, used: 0 }]); };
      nm.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
      const sugg = (opts.suggestions || []).filter(s => !trk.some(t => t.name === s.name));
      addRow = el('div', { class: 'pl-addt' },
        el('div', { class: 'row' }, nm, mx, per, el('button', { class: 'btn small', onclick: add }, 'Add')),
        sugg.length ? el('p', { class: 'pl-sugg' }, el('span', { class: 'k' }, 'From your feats'), ...sugg.map(s => el('button', { type: 'button', class: 'chip', title: s.text || '', onclick: () => setTrk([...trk, { id: uid(), name: s.name, max: s.max, per: s.per, used: 0 }]) }, `${s.name} · ${(PER_LABEL[s.per] || '').toLowerCase()}`))) : null);
    }
    const trkBox = el('section', { class: 'pl-sec' }, el('h2', {}, 'Uses'),
      tRows.length ? el('div', { class: 'pl-trks' }, ...tRows) : el('p', { class: 'pl-none' }, edit ? 'Add anything you use a set number of times: a feat, a skill, spells of a tier.' : 'None.'),
      edit ? el('div', { class: 'pl-rests' }, el('span', { class: 'k' }, 'Rest'),
        el('button', { class: 'btn small', disabled: resting.has(id), onclick: shortRest, title: 'Roll your hit die for HP; per combat and per rest uses come back' }, resting.has(id) ? 'Rolling…' : 'Short rest'),
        el('button', { class: 'btn small', onclick: longRest, title: `Full HP${armourThp ? ' and your armour’s temp HP' : ''}; per combat, per rest and per long rest uses come back` }, 'Long rest'),
        legPers.has('turn') ? el('button', { class: 'mini', onclick: () => reset(['turn']) }, 'Next turn') : null,
        trk.some(t => t.per === 'combat') || legPers.has('combat') ? el('button', { class: 'mini', onclick: () => reset(['combat', 'turn']) }, 'End of combat') : null,
        trk.some(t => t.per === 'day') || legPers.has('day') ? el('button', { class: 'mini', onclick: () => reset(['day']) }, 'New day') : null,
        trk.some(t => t.per === 'session') || legPers.has('session') ? el('button', { class: 'mini', onclick: () => reset(['session']) }, 'New session') : null,
        trk.some(t => t.per === 'arc') ? el('button', { class: 'mini', onclick: () => reset(['arc']) }, 'New arc') : null) : null,
      edit && restMsg ? el('p', { class: 'pl-restmsg', role: 'status' }, restMsg) : null,
      addRow);

    // spell uses per day, from the class's own limits (creator.js reads them); they come back on a new day
    const sl = opts.spellUses || [];
    const su = p.spellUsed || {};
    const suBox = sl.length ? el('section', { class: 'pl-sec pl-spells' }, el('h2', {}, 'Spell uses'),
      el('div', { class: 'pl-trks' }, ...sl.map(x => {
        const used = Math.min(x.max, su[x.tier] | 0);
        return el('div', { class: 'pl-trk' },
          el('span', { class: 'nm' }, `Tier ${x.tier} spells`, el('span', { class: 'per' }, 'Per day')),
          el('span', { class: 'pips' }, ...Array.from({ length: x.max }, (_, k) => el('button', {
            type: 'button', class: 'pl-use' + (k < used ? ' used' : ''), disabled: !edit, 'aria-label': `Tier ${x.tier} spells: ${k < used ? 'mark unused' : 'use one'}`,
            onclick: () => change(id, 0, { spellUsed: { ...su, [x.tier]: k < used ? k : k + 1 } }) }))),
          el('span', { class: 'left' }, `${x.max - used} left`));
      })),
      edit ? el('div', { class: 'pl-rests' }, el('button', { class: 'mini', onclick: () => change(id, 0, { spellUsed: {} }) }, 'New day: spell uses back')) : null,
      sl.some(x => x.why && x.why.length) ? el('details', { class: 'pl-why' }, el('summary', {}, 'Where these come from'),
        el('ul', {}, ...sl.map(x => el('li', {}, `Tier ${x.tier}, ${x.max} a day: `, (x.why || []).map(([a, b]) => `${a} ${b}`).join('; '))))) : null,
      el('p', { class: 'bs-fine' }, 'From your class’s daily limits. Tier 1 spells have none.')) : null;

    const noteBox = opts.compact ? null : el('section', { class: 'pl-sec' }, el('h2', {}, 'Table notes'),
      el('textarea', { class: 'pl-notes', rows: '3', maxlength: '2000', disabled: !edit, placeholder: edit ? 'Owes the ferryman…, anything to remember this session' : '', onchange: e => change(id, 0, { notes: e.target.value.slice(0, 2000) }) }, p.notes || ''));

    // concentration: one spell at a time. A hit while concentrating asks for a WIS check (play_change sets concCheck),
    // at disadvantage if it was half their max HP or more; failing ends it.
    const conc = p.conc && p.conc.name ? p.conc : null, chk = conc && p.concCheck && p.concCheck.dmg ? p.concCheck : null;
    const C = concUi.get(id) || { text: '', busy: false, msg: '' }; concUi.set(id, C);
    const concRoll = async () => {
      if (!opts.campaign) return;
      C.busy = true; C.msg = ''; redraw();
      const r = await sb().rpc('roll_dice', { c: opts.campaign, ch: id, what: `Concentration (${conc.name}): WIS check`, dice: 'd20', need: opts.wis == null ? null : Number(opts.wis),
        mode: chk.half ? 'dis' : 'normal', bonus: 0, exh: 0, halve: false, secret: false });
      C.busy = false;
      if (r.error) { C.msg = Notes.friendly(r.error); redraw(); return; }
      const o = (r.data.detail || {}).outcome, ok = o === 'success' || o === 'pass';
      C.msg = opts.wis == null ? `Rolled ${r.data.total}. Did it hold?` : ok ? `Rolled ${r.data.total}: still concentrating.` : `Rolled ${r.data.total}: concentration lost.`;
      if (opts.wis != null) change(id, 0, ok ? { concCheck: null } : { concCheck: null, conc: null });
      else redraw();
    };
    const concList = (opts.concSpells || []).filter(n => !conc || n !== conc.name);
    const dl = 'pl-conc-' + id;
    const concBox = conc || edit ? el('section', { class: 'pl-sec pl-conc' + (chk ? ' check' : '') }, el('h2', {}, 'Concentration'),
      conc ? el('p', { class: 'pl-conc-on' }, el('span', { class: 'pl-conc-mark', 'aria-hidden': 'true' }), 'Concentrating on ', el('strong', {}, conc.name),
        edit ? el('button', { type: 'button', class: 'mini', onclick: () => change(id, 0, { conc: null, concCheck: null }) }, 'Stop') : null) : null,
      chk ? el('div', { class: 'pl-conc-chk', role: 'alert' },
        el('p', {}, `Hit for ${chk.dmg} while concentrating: make a WIS check${opts.wis != null ? ` (${opts.wis} or more)` : ''}${chk.half ? ', at disadvantage (half your max HP or more)' : ''}. Fail, and ${conc.name} ends.`),
        edit ? el('div', { class: 'pl-conc-btns' },
          opts.campaign ? el('button', { type: 'button', class: 'btn small primary', disabled: C.busy, onclick: concRoll }, C.busy ? 'Rolling…' : `Roll WIS${chk.half ? ' (disadvantage)' : ''}${opts.wis != null && window.HandbookOdds ? ` · ${window.HandbookOdds.text(Number(opts.wis), { mode: chk.half ? 'dis' : 'normal' })}` : ''}`) : null,
          el('button', { type: 'button', class: 'btn small', onclick: () => { C.msg = ''; change(id, 0, { concCheck: null }); } }, 'It held'),
          el('button', { type: 'button', class: 'btn small ghost', onclick: () => { C.msg = ''; change(id, 0, { concCheck: null, conc: null }); } }, 'Lost it')) : null) : null,
      C.msg ? el('p', { class: 'bs-fine', role: 'status' }, C.msg) : null,
      edit && !conc ? el('div', { class: 'pl-conc-set' },
        el('input', { type: 'text', maxlength: '60', placeholder: 'A spell you’re concentrating on', value: C.text, list: concList.length ? dl : null, 'aria-label': 'Spell you are concentrating on',
          oninput: e => { C.text = e.target.value; }, onkeydown: e => { if (e.key === 'Enter' && C.text.trim()) { change(id, 0, { conc: { name: C.text.trim().slice(0, 60) }, concCheck: null }); C.text = ''; } } }),
        concList.length ? el('datalist', { id: dl }, ...concList.map(n => el('option', { value: n }))) : null,
        el('button', { type: 'button', class: 'btn small', onclick: () => { if (!C.text.trim()) return; change(id, 0, { conc: { name: C.text.trim().slice(0, 60) }, concCheck: null }); C.text = ''; } }, 'Start')) : null,
      edit && !conc && concList.length ? el('p', { class: 'bs-fine' }, `Your concentration spells: ${concList.join(', ')}.`) : null) : null;

    const who = row.updated_by && user() && row.updated_by !== user().id ? ' by the DM or another player' : '';
    if (opts.deck && NEWUX()) {
      // the new layout's Play sheet (ux-table.js) lays these same boxes out around a turn: uses without the rest
      // buttons, the rests on their own, and the end-of-turn resets by themselves
      const rests = edit ? el('div', { class: 'pl-rests' }, el('span', { class: 'k' }, 'Rest'),
        el('button', { class: 'btn small', disabled: resting.has(id), onclick: shortRest, title: 'Roll your hit die for HP; per combat and per rest uses come back' }, resting.has(id) ? 'Rolling…' : 'Short rest'),
        el('button', { class: 'btn small', onclick: longRest, title: `Full HP${armourThp ? ' and your armour’s temp HP' : ''}; per combat, per rest and per long rest uses come back` }, 'Long rest'),
        trk.some(t => t.per === 'day') || legPers.has('day') ? el('button', { class: 'mini', onclick: () => reset(['day']) }, 'New day') : null,
        trk.some(t => t.per === 'session') || legPers.has('session') ? el('button', { class: 'mini', onclick: () => reset(['session']) }, 'New session') : null,
        trk.some(t => t.per === 'arc') ? el('button', { class: 'mini', onclick: () => reset(['arc']) }, 'New arc') : null) : null;
      const turnEnd = edit && (legPers.has('turn') || trk.some(t => t.per === 'combat') || legPers.has('combat')) ? el('div', { class: 'pl-rests ux-turnend' },
        legPers.has('turn') ? el('button', { class: 'btn small', onclick: () => reset(['turn']) }, 'Next turn: per-turn uses back') : null,
        trk.some(t => t.per === 'combat') || legPers.has('combat') ? el('button', { class: 'btn small', onclick: () => reset(['combat', 'turn']) }, 'End of combat') : null) : null;
      return {
        err: lastErr ? el('p', { class: 'notes-msg', role: 'alert' }, lastErr) : null,
        hp: hpBox, saves: deathBox, conc: concBox, statuses: stBox, spells: suBox,
        uses: tRows.length ? el('section', { class: 'pl-sec' }, el('h2', {}, 'Uses left'), el('div', { class: 'pl-trks' }, ...tRows)) : null,
        rests, turnEnd, restMsg: edit && restMsg ? el('p', { class: 'pl-restmsg', role: 'status' }, restMsg) : null,
        addUse: addRow ? el('section', { class: 'pl-sec' }, el('h2', {}, 'Track a use'), el('p', { class: 'bs-fine' }, 'Anything you use a set number of times: a feat, a skill, spells of a tier.'), addRow) : null,
        legend: Leg && opts.legendItems ? Leg.playBox(id, { p, items: opts.legendItems, canEdit: edit, campaign: opts.campaign, fx: opts.legendFx, maxHp: max }) : null,
        notes: noteBox,
        offline: queued(id) ? el('p', { class: 'pl-offline', role: 'status' }, `Offline: ${queued(id)} change${queued(id) === 1 ? '' : 's'} saved on this device, sent when you’re back online.`) : null,
        foot: el('p', { class: 'pl-foot' }, row.updated_at ? `Last changed ${ago(row.updated_at)}${who}. ` : '', live ? 'Live.' : 'Updates every few seconds.'),
        live: { hp, max, temp, down, statuses: sts, conc, saves },
      };
    }
    return el('div', { class: 'pl' + (opts.compact ? ' compact' : '') },
      lastErr ? el('p', { class: 'notes-msg', role: 'alert' }, lastErr) : null,
      hpBox, deathBox, concBox, stBox, suBox, trkBox, Leg && opts.legendItems ? Leg.playBox(id, { p, items: opts.legendItems, canEdit: edit, campaign: opts.campaign, fx: opts.legendFx, maxHp: max }) : null, noteBox,
      queued(id) ? el('p', { class: 'pl-offline', role: 'status' }, `Offline: ${queued(id)} change${queued(id) === 1 ? '' : 's'} saved on this device, sent when you’re back online.`) : null,
      el('p', { class: 'pl-foot' }, row.updated_at ? `Last changed ${ago(row.updated_at)}${who}. ` : '', live ? 'Live.' : 'Updates every few seconds.'));
  }

  return { load, change, watch, get, sheet, rest, restReady, live: () => live };
};
