/* Companions: summons, tames, mounts and familiars, each with its own card on the character's sheet.
   A player fills a card in and the DM approves it (and may change its numbers). Spell and Summoner summons are
   templates: once approved, Summon makes a fresh copy for the fight, which goes when the fight ends or when the
   caster stops concentrating on the spell. Tames, mounts and familiars are kept. Live state (HP, temp HP,
   statuses, wildness) changes only through companion_play, so the DM and the player never overwrite each other. */
window.HandbookCompanions = function (H) {
  'use strict';
  const { el, render } = H;
  const Notes = H.Notes;
  const sb = () => Notes && Notes.client();
  const user = () => Notes && Notes.user();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missing = e => /companion|does not exist|schema cache|function/i.test(String((e && e.message) || e)) && /find|exist|schema/i.test(String((e && e.message) || e));
  const SETUP = 'Run the latest supabase/setup.sql to switch on companions.';

  const KINDS = [['tame', 'Tame'], ['mount', 'Mount'], ['familiar', 'Familiar'], ['summon', 'Summoner summon'], ['spell', 'Spell summon']];
  const KIND = Object.fromEntries(KINDS);
  const isSummonKind = k => k === 'summon' || k === 'spell';

  const rows = new Map();          // companion id → row
  const loaded = new Set();        // characters whose companions have been read
  const watched = new Set();
  const pending = new Map();       // companion id → writes in flight
  let channel = null, live = false, pollT = null, lastErr = '';
  let redrawT = 0;
  const redraw = () => { if (redrawT) return; redrawT = setTimeout(() => { redrawT = 0; render(); }, 60); };
  const ui = new Map();            // character id → { form, msg, busy }
  const U = ch => { if (!ui.has(ch)) ui.set(ch, { form: null, msg: '', busy: false, open: new Set() }); return ui.get(ch); };

  function put(r) {
    if (!r || !r.id || pending.get(r.id)) return false;
    const old = rows.get(r.id);
    if (old && JSON.stringify(old) === JSON.stringify(r)) return false;
    rows.set(r.id, r);
    return true;
  }
  async function load(ids) {
    ids = [...new Set(ids)].filter(Boolean);
    if (!ids.length || !sb() || !user()) return;
    const { data, error } = await sb().from('companions').select('*').in('character_id', ids);
    if (error) { lastErr = missing(error) ? SETUP : friendly(error); ids.forEach(i => loaded.add(i)); redraw(); return; }
    lastErr = '';
    let changed = false;
    const seen = new Set((data || []).map(r => r.id));
    for (const [id, r] of rows) if (ids.includes(r.character_id) && !seen.has(id) && !pending.get(id)) { rows.delete(id); changed = true; }
    for (const r of data || []) changed = put(r) || changed;
    for (const i of ids) if (!loaded.has(i)) { loaded.add(i); changed = true; }
    if (changed) redraw();
  }
  function watch(ids) {
    const before = [...watched].join();
    for (const id of ids) if (id) watched.add(id);
    if ([...watched].join() !== before) load([...watched]);
    if (watched.size && !channel && sb() && sb().channel) {
      try {
        channel = sb().channel('companions-live')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'companions' }, p => {
            if (p && p.eventType === 'DELETE' && p.old && p.old.id) { if (rows.delete(p.old.id)) redraw(); return; }
            if (p && p.new && put(p.new)) redraw();
          })
          .subscribe(status => { live = status === 'SUBSCRIBED'; });
      } catch (e) { channel = null; live = false; }
    }
    if (watched.size && !pollT) pollT = setInterval(() => {
      if (!watched.size) { clearInterval(pollT); pollT = null; return; }
      if (document.visibilityState === 'visible') load([...watched]);
    }, live ? 15000 : 4000);
  }
  const ofChar = ch => [...rows.values()].filter(r => r.character_id === ch).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  // companions that are out in the world: approved, not a template
  const active = ch => ofChar(ch).filter(r => r.status === 'approved' && !r.is_template);
  const get = id => rows.get(id) || null;
  const liveOf = r => { const d = r.data || {}, L = r.live || {}; const max = d.max | 0; return { hp: L.hp == null ? max : L.hp | 0, max, temp: L.temp | 0, statuses: L.statuses || {}, wildness: L.wildness == null ? (d.wildness == null ? null : d.wildness | 0) : L.wildness | 0 }; };

  async function change(id, delta, patch) {
    const r = rows.get(id); if (!r || !sb()) return;
    const L = { ...(r.live || {}), ...(patch || {}) };
    if (delta) {
      const mx = (r.data || {}).max | 0; let hp = L.hp == null ? mx : L.hp | 0; let tmp = Math.max(0, L.temp | 0);
      if (delta < 0) { let d = -delta; const t = Math.min(tmp, d); tmp -= t; d -= t; hp = Math.max(0, hp - d); } else hp = mx ? Math.min(mx, hp + delta) : hp + delta;
      L.hp = hp; L.temp = tmp;
    }
    rows.set(id, { ...r, live: L });
    pending.set(id, (pending.get(id) || 0) + 1);
    redraw();
    let res; try { res = await sb().rpc('companion_play', { cid: id, hp_delta: delta | 0, patch: patch || {} }); } catch (e) { res = { error: e }; }
    pending.set(id, pending.get(id) - 1);
    if (res.error) { lastErr = missing(res.error) ? SETUP : friendly(res.error); await load([r.character_id]); return; }
    lastErr = '';
    const cur = rows.get(id); if (cur && !pending.get(id)) rows.set(id, { ...cur, live: res.data || L });
    redraw();
  }
  async function rpc(name, args, ch) {
    let res; try { res = await sb().rpc(name, args); } catch (e) { res = { error: e }; }
    if (res.error) { const m = missing(res.error) ? SETUP : friendly(res.error); if (ch) U(ch).msg = m; else lastErr = m; redraw(); return null; }
    if (res.data && res.data.id) { rows.set(res.data.id, res.data); }
    if (ch) await load([ch]);
    redraw();
    return res.data;
  }
  const summon = (tid, ch, conc) => rpc('companion_summon', { tid, conc: !!conc }, ch);
  const toMap = (cid, ch) => rpc('companion_token', { cid }, ch);
  async function remove(id) {
    const r = rows.get(id); if (!r || !sb()) return;
    rows.delete(id); redraw();
    const { error } = await sb().from('companions').delete().eq('id', id);
    if (error) { U(r.character_id).msg = friendly(error); await load([r.character_id]); }
  }
  async function endFight(chars) {
    chars = [...new Set(chars)].filter(Boolean);
    if (!chars.length || !sb()) return 0;
    for (const [id, r] of rows) if (r.temp && chars.includes(r.character_id)) rows.delete(id);
    redraw();
    const res = await sb().rpc('companion_end_fight', { chars });
    if (res.error) { lastErr = missing(res.error) ? SETUP : friendly(res.error); await load(chars); return 0; }
    return res.data | 0;
  }
  // a roll in the companion's name, into the campaign's dice log
  async function roll(r, what, dice, need, ui0) {
    if (!sb()) return null;
    ui0.busy = true; ui0.msg = ''; redraw();
    let res; try { res = await sb().rpc('companion_roll', { cid: r.id, what, dice, need: need == null ? null : need, mode: 'normal', bonus: 0 }); } catch (e) { res = { error: e }; }
    ui0.busy = false;
    if (res.error) { ui0.msg = missing(res.error) ? SETUP : friendly(res.error); redraw(); return null; }
    const o = (res.data.detail || {}).outcome;
    ui0.msg = `${what}: ${res.data.total}${o === 'success' ? ' · success' : o === 'fail' ? ' · fail' : ''}`;
    redraw();
    return res.data;
  }

  /* ---------- numbers from the rules: "**Clockwork Soldier (3)** – 20 hp, 5 str, 10 dex, 2d6 damage" ---------- */
  let STAT = null;
  function statLines() {
    const DB = H.DB && (typeof H.DB === 'function' ? H.DB() : H.DB);
    if (STAT && STAT.size) return STAT;
    STAT = new Map();
    for (const i of (DB && DB.items) || []) {
      if (i.type !== 'subclass' && i.type !== 'class') continue;
      const re = /\*\*([^*]+?)(?:\s*\((\d+(?:\.\d+)?)\))?\*\*\s*[–-]\s*(\d+)\s*hp,\s*(\d+)\s*str,\s*(\d+)\s*dex,\s*([^\n]+)/gi;
      let m;
      while ((m = re.exec(i.bodyText || ''))) {
        const rest = m[6].trim(), dice = (rest.match(/\b\d*d\d+\b/) || [''])[0];
        STAT.set(m[1].trim().toLowerCase(), { max: +m[3], str: +m[4], dex: +m[5], attacks: dice ? [{ name: 'Attack', stat: 'STR', dice }] : [], abilities: rest.replace(/^\d*d\d+\s*(damage)?[;,]?\s*/i, ''), from: `${i.name}` });
      }
    }
    return STAT;
  }

  /* ---------- the card ---------- */
  const statList = () => ((H.statuses && H.statuses()) || { statuses: [] }).statuses;
  const stOf = id => statList().find(s => s.id === id);
  const num = v => v == null || v === '' ? null : Number(v);
  function card(r, opts) {
    const edit = !!opts.canEdit;
    const d = r.data || {}, L = liveOf(r);
    const key = 'c:' + r.id;
    if (!ui.has(key)) ui.set(key, { msg: '', busy: false });
    const C = ui.get(key);
    const down = L.max > 0 && L.hp <= 0;
    const amt = el('input', { type: 'number', min: '0', inputmode: 'numeric', placeholder: 'amount', 'aria-label': `Damage or healing for ${r.name}`, class: 'pl-amt' });
    const doHp = sign => { const n = parseInt(amt.value, 10); if (n > 0) { amt.value = ''; change(r.id, sign * n); } };
    amt.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doHp(-1); } });
    const sts = L.statuses;
    const setSt = (k, n) => { const next = { ...sts }; if (n > 0) next[k] = n; else delete next[k]; change(r.id, 0, { statuses: next }); };
    let stSel = null;
    if (edit) {
      stSel = el('select', { class: 'select cp-stadd', 'aria-label': `Add a status to ${r.name}` }, el('option', { value: '' }, 'Add a status…'), ...statList().map(s => el('option', { value: s.id }, s.name)));
      stSel.addEventListener('change', () => { if (stSel.value) setSt(stSel.value, (sts[stSel.value] || 0) + 1); });
    }
    const stats = [['Min hit', d.minHit], ['STR', d.str], ['DEX', d.dex], ['WIS', d.wis], ['Speed', d.speed], ['Initiative', d.init != null && d.init !== '' ? (d.init >= 0 ? '+' : '') + d.init : null]].filter(([, v]) => v != null && v !== '');
    const need = st => num(st === 'DEX' ? d.dex : d.str);
    const atk = (d.attacks || []).filter(a => a && (a.name || a.dice));
    const wild = r.kind === 'tame' && L.wildness != null;
    const wis = opts.wis == null ? null : Number(opts.wis);
    return el('article', { class: 'cp-card' + (down ? ' down' : '') + (r.temp ? ' temp' : ''), 'data-comp': r.id },
      el('div', { class: 'cp-h' },
        el('span', { class: 'cp-nm' }, r.name),
        el('span', { class: 'cp-kind' }, KIND[r.kind] || r.kind),
        r.temp ? el('span', { class: 'bs-fine' }, d.conc ? 'Summoned · ends with your concentration or the fight' : 'Summoned · goes at the end of the fight') : null,
        down ? el('span', { class: 'pl-down' }, 'Down') : null),
      el('div', { class: 'cp-hp' },
        el('span', { class: 'k' }, 'HP'), el('span', { class: 'v' }, String(L.hp), el('small', {}, ` / ${L.max || '–'}`)), L.temp ? el('span', { class: 'pl-temp' }, `+${L.temp}`) : null,
        el('span', { class: 'pl-bar' + (L.hp / (L.max || 1) <= 0.33 ? ' low' : L.hp / (L.max || 1) <= 0.66 ? ' mid' : '') },
          el('span', { class: 'hp', style: `width:${L.max ? Math.min(100, L.hp / L.max * 100) : 0}%` }))),
      edit ? el('div', { class: 'pl-dmg' }, amt,
        el('button', { class: 'btn small primary', onclick: () => doHp(-1) }, 'Damage'),
        el('button', { class: 'btn small', onclick: () => doHp(1) }, 'Heal'),
        el('label', { class: 'pl-tempf' }, el('span', {}, 'Temp HP'), el('input', { type: 'number', min: '0', inputmode: 'numeric', value: String(L.temp), onchange: e => change(r.id, 0, { temp: Math.max(0, parseInt(e.target.value, 10) || 0) }) }))) : null,
      stats.length ? el('p', { class: 'cp-stats' }, ...stats.map(([k, v]) => el('span', {}, el('span', { class: 'k' }, k), ' ', String(v)))) : null,
      Object.keys(sts).length || stSel ? el('div', { class: 'cp-sts' },
        ...Object.entries(sts).filter(([, n]) => n > 0).map(([k, n]) => { const s0 = stOf(k); return el('span', { class: 'cp-st', title: s0 ? s0.effect : null },
          (s0 ? s0.name : k) + (n > 1 ? ` ×${n}` : ''), edit ? el('button', { type: 'button', class: 'cp-x', 'aria-label': `Take one ${s0 ? s0.name : k} off ${r.name}`, onclick: () => setSt(k, n - 1) }, '×') : null); }),
        stSel) : null,
      wild ? el('div', { class: 'cp-wild' },
        el('span', { class: 'k' }, 'Wildness'),
        el('span', { class: 'cp-pips', role: 'img', 'aria-label': `Wildness ${L.wildness}` }, ...Array.from({ length: Math.max(5, L.wildness) }, (_, i) => el('span', { class: 'pip' + (i < L.wildness ? ' on' : '') }))),
        el('span', { class: 'v' }, String(L.wildness)),
        opts.isDM ? el('button', { type: 'button', class: 'bs-step', 'aria-label': 'Less wild', disabled: L.wildness <= 0, onclick: () => change(r.id, 0, { wildness: Math.max(0, L.wildness - 1) }) }, '−') : null,
        opts.isDM ? el('button', { type: 'button', class: 'bs-step', 'aria-label': 'Wilder', onclick: () => change(r.id, 0, { wildness: L.wildness + 1 }) }, '+') : null,
        edit && opts.campaign && L.wildness > 0 ? el('button', { class: 'btn small', disabled: C.busy, title: wis == null ? 'Roll a d20 for your WIS check' : `Roll a d20: ${wis} or more`,
          onclick: async () => {
            const x = await roll(r, `Reduce ${r.name}'s wildness: WIS check`, 'd20', wis, C);
            if (!x) return;
            const o = (x.detail || {}).outcome;
            if (o === 'success') { change(r.id, 0, { wildness: Math.max(0, L.wildness - 1) }); C.msg = `Rolled ${x.total}: ${r.name} is a little tamer.`; }
            else if (o === 'fail') C.msg = `Rolled ${x.total}: it didn't take. Your DM says what happens (more wildness, a duel, or it leaves).`;
            else C.msg = `Rolled ${x.total}. Did it pass? Your DM can lower its wildness.`;
            redraw();
          } }, `Reduce wildness (WIS check${wis != null && window.HandbookOdds ? `, ${window.HandbookOdds.text(Number(wis))}` : ''})`) : null) : null,
      atk.length ? el('div', { class: 'cp-atks' }, ...atk.map(a => el('div', { class: 'dc-atk' },
        el('span', { class: 'nm' }, a.name || 'Attack'),
        edit && opts.campaign && need(a.stat) != null ? el('button', { type: 'button', class: 'btn small', disabled: C.busy, title: `Roll a d20: ${need(a.stat)} or more, plus the target’s Defence`, onclick: () => roll(r, `${a.name || 'Attack'}: to hit`, 'd20', need(a.stat), C) }, `To hit · ${a.stat || 'STR'} ${need(a.stat)}${window.HandbookOdds ? ` · ${window.HandbookOdds.pct(window.HandbookOdds.chance(need(a.stat)))} before Defence` : ''}`) : null,
        a.dice ? (edit && opts.campaign ? el('button', { type: 'button', class: 'btn small', disabled: C.busy, onclick: () => roll(r, `${a.name || 'Attack'}: damage`, a.dice, null, C) }, `Damage · ${a.dice}`) : el('span', { class: 'bs-fine' }, a.dice)) : null))) : null,
      d.abilities ? el('p', { class: 'cp-ab' }, d.abilities) : null,
      C.msg ? el('p', { class: 'notes-msg', role: 'status' }, C.msg) : null,
      edit ? el('div', { class: 'cp-btns' },
        opts.battle ? el('button', { class: 'mini', onclick: async () => { const ok = await toMap(r.id, r.character_id); if (ok !== null) { C.msg = 'On the battle map beside you.'; redraw(); } } }, 'Put on the battle map') : null,
        el('button', { class: 'mini danger', onclick: () => { if (confirm(r.temp ? `Dismiss ${r.name}?` : `Let ${r.name} go? This removes its card for good.`)) remove(r.id); } }, r.temp ? 'Dismiss' : 'Let it go')) : null);
  }

  /* ---------- the form: a new card, or changes to one waiting for the DM ---------- */
  const blank = () => ({ id: null, kind: 'tame', name: '', spell: '', max: '', minHit: '', str: '', dex: '', wis: '', speed: '', init: '', wildness: '', abilities: '', attacks: [{ name: '', stat: 'STR', dice: '' }] });
  const fromRow = r => { const d = r.data || {}; return { id: r.id, kind: r.kind, name: r.name, spell: d.spell || '', max: d.max ?? '', minHit: d.minHit ?? '', str: d.str ?? '', dex: d.dex ?? '', wis: d.wis ?? '', speed: d.speed ?? '', init: d.init ?? '', wildness: d.wildness ?? '', abilities: d.abilities || '', attacks: (d.attacks && d.attacks.length ? d.attacks : [{ name: '', stat: 'STR', dice: '' }]).map(a => ({ name: a.name || '', stat: a.stat || 'STR', dice: a.dice || '' })) }; };
  const DICE = /^\s*(\d{0,2}d\d{1,4}|\d{1,4})(\s*[+-]\s*(\d{0,2}d\d{1,4}|\d{1,4})){0,4}\s*$/i;
  function toData(F) {
    const n = v => { const x = parseInt(v, 10); return isNaN(x) ? null : x; };
    const d = { max: Math.max(0, n(F.max) || 0), minHit: n(F.minHit), str: n(F.str), dex: n(F.dex), wis: n(F.wis), speed: String(F.speed || '').trim().slice(0, 30) || null,
      init: n(F.init), abilities: String(F.abilities || '').trim().slice(0, 2000) || null,
      attacks: F.attacks.filter(a => a.name.trim() || a.dice.trim()).slice(0, 6).map(a => ({ name: a.name.trim().slice(0, 60) || 'Attack', stat: a.stat === 'DEX' ? 'DEX' : 'STR', dice: DICE.test(a.dice) ? a.dice.replace(/\s/g, '') : '' })) };
    if (isSummonKind(F.kind)) d.spell = String(F.spell || '').trim().slice(0, 80) || null;
    if (F.kind === 'tame') d.wildness = Math.max(0, n(F.wildness) || 0);
    for (const k of Object.keys(d)) if (d[k] == null) delete d[k];
    return d;
  }
  function form(ch, F, opts) {
    const S = U(ch);
    const set = (k, v, redrawToo) => { F[k] = v; if (redrawToo) redraw(); };
    const inp = (k, label, attrs = {}) => el('label', { class: 'cp-f' + (attrs.wide ? ' wide' : '') }, el('span', { class: 'k' }, label),
      el('input', { type: attrs.type || 'text', value: String(F[k] ?? ''), inputmode: attrs.type === 'number' ? 'numeric' : null, min: attrs.min || null, maxlength: attrs.max || null, list: attrs.list || null, placeholder: attrs.ph || null,
        oninput: e => set(k, e.target.value) }));
    const known = statLines().get(String(F.name || F.spell || '').trim().toLowerCase());
    const dl = 'cp-spells-' + ch;
    const save = async () => {
      if (!String(F.name).trim()) { S.msg = 'Give it a name.'; redraw(); return; }
      if (F.attacks.some(a => a.dice.trim() && !DICE.test(a.dice))) { S.msg = 'Write attack dice like 2d6 or 1d8+2.'; redraw(); return; }
      S.busy = true; S.msg = ''; redraw();
      const out = await rpc('companion_save', { cid: F.id, ch, k: F.kind, nm: String(F.name).trim(), d: toData(F), tpl: isSummonKind(F.kind) }, ch);
      S.busy = false;
      if (out) { S.form = null; S.msg = opts.isDM ? `${out.name} is ready.` : `${out.name} is with your DM to approve.`; }
      redraw();
    };
    return el('section', { class: 'cp-form', 'aria-label': F.id ? 'Change a companion' : 'Add a companion' },
      el('h3', { class: 'pl-h' }, F.id ? `Change ${F.name || 'this companion'}` : 'Add a companion'),
      el('div', { class: 'cp-grid' },
        el('label', { class: 'cp-f' }, el('span', { class: 'k' }, 'What it is'),
          el('select', { class: 'select', onchange: e => set('kind', e.target.value, true) }, ...KINDS.map(([k, t]) => el('option', { value: k, selected: F.kind === k || null }, t)))),
        inp('name', 'Name', { max: 80, ph: isSummonKind(F.kind) ? 'e.g. Earth Wisp' : 'e.g. Grey wolf' }),
        isSummonKind(F.kind) ? inp('spell', 'From the spell', { max: 80, list: dl, ph: 'The spell that calls it' }) : null,
        inp('max', 'Max HP', { type: 'number', min: '0' }), inp('minHit', 'Min hit', { type: 'number', min: '0' }),
        inp('str', 'STR', { type: 'number', min: '0' }), inp('dex', 'DEX', { type: 'number', min: '0' }), inp('wis', 'WIS', { type: 'number', min: '0' }),
        inp('speed', 'Speed', { max: 30, ph: '30 ft' }), inp('init', 'Initiative bonus', { type: 'number' }),
        F.kind === 'tame' ? inp('wildness', 'Wildness', { type: 'number', min: '0' }) : null),
      el('datalist', { id: dl }, ...(opts.spells || []).map(s => el('option', { value: s }))),
      known ? el('p', { class: 'cp-known' }, `The rules give numbers for ${F.name || F.spell} (${known.from}). `,
        el('button', { type: 'button', class: 'mini', onclick: () => { Object.assign(F, { max: known.max, str: known.str, dex: known.dex, abilities: F.abilities || known.abilities, attacks: known.attacks.length ? known.attacks.map(a => ({ ...a })) : F.attacks }); redraw(); } }, 'Use them')) : null,
      el('div', { class: 'cp-atkf' }, el('span', { class: 'k' }, 'Attacks'),
        ...F.attacks.map((a, i) => el('div', { class: 'cp-atkrow' },
          el('input', { type: 'text', value: a.name, maxlength: 60, placeholder: 'Bite', 'aria-label': `Attack ${i + 1} name`, oninput: e => { a.name = e.target.value; } }),
          el('select', { class: 'select', 'aria-label': `Attack ${i + 1} rolls to hit with`, onchange: e => { a.stat = e.target.value; } }, ...['STR', 'DEX'].map(s => el('option', { value: s, selected: a.stat === s || null }, s))),
          el('input', { type: 'text', value: a.dice, maxlength: 30, placeholder: '1d8', 'aria-label': `Attack ${i + 1} damage dice`, oninput: e => { a.dice = e.target.value; } }),
          F.attacks.length > 1 ? el('button', { type: 'button', class: 'cp-x', 'aria-label': `Remove attack ${i + 1}`, onclick: () => { F.attacks.splice(i, 1); redraw(); } }, '×') : null)),
        F.attacks.length < 6 ? el('button', { type: 'button', class: 'mini', onclick: () => { F.attacks.push({ name: '', stat: 'STR', dice: '' }); redraw(); } }, '+ Another attack') : null),
      el('label', { class: 'cp-f wide' }, el('span', { class: 'k' }, 'Abilities'),
        el('textarea', { rows: '3', maxlength: 2000, placeholder: 'What else it can do, in a sentence or two.', oninput: e => set('abilities', e.target.value) }, F.abilities || '')),
      isSummonKind(F.kind) ? el('p', { class: 'bs-fine' }, 'Once approved, press Summon each time you cast it: a fresh copy appears at full HP and goes at the end of the fight (or when you stop concentrating, if the spell needs concentration).') : null,
      el('div', { class: 'cp-btns' },
        el('button', { class: 'btn small primary', disabled: S.busy, onclick: save }, S.busy ? 'Sending…' : opts.isDM ? 'Save' : (F.id ? 'Send the changes to your DM' : 'Send to your DM')),
        el('button', { class: 'btn small', onclick: () => { S.form = null; S.msg = ''; redraw(); } }, 'Cancel')));
  }

  /* ---------- the Companions section of a sheet ----------
     opts: { charId, canEdit, isDM, campaign, spells: [names], isConc: name → bool, wis, cap: { n, of } | null,
             battle: bool (the campaign's battle map is up), onConc: spell name → () } */
  function section(opts) {
    const ch = opts.charId;
    if (!ch) return null;
    if (!loaded.has(ch)) load([ch]);
    watch([ch]);
    const S = U(ch);
    const mine = ofChar(ch);
    const out = active(ch);
    const tpls = mine.filter(r => r.is_template && r.status === 'approved');
    const waiting = mine.filter(r => r.status !== 'approved');
    const edit = !!opts.canEdit;
    if (!edit && !out.length) return null;
    const summonsOut = out.filter(r => r.kind === 'summon').length;
    const atCap = opts.cap && summonsOut >= opts.cap.n;
    const head = el('h2', {}, 'Companions', opts.cap ? el('span', { class: 'cp-cap' + (atCap ? ' full' : ''), title: opts.cap.of }, `Active summons ${summonsOut} / ${opts.cap.n}`) : null);
    const tplRows = edit && tpls.length ? el('div', { class: 'cp-tpls' }, el('span', { class: 'k' }, 'Summons you can call'),
      ...tpls.map(t => {
        const conc = !!(t.data && t.data.spell && opts.isConc && opts.isConc(t.data.spell));
        const blocked = t.kind === 'summon' && atCap && !opts.isDM;
        return el('div', { class: 'cp-tpl' },
          el('span', { class: 'nm' }, t.name), t.data && t.data.spell ? el('span', { class: 'bs-fine' }, t.data.spell + (conc ? ' · concentration' : '')) : null,
          el('button', { class: 'btn small primary', disabled: blocked || S.busy, title: blocked ? `You have ${summonsOut} of ${opts.cap.n} summons out` : null, onclick: async () => {
            S.busy = true; S.msg = ''; redraw();
            const r = await summon(t.id, ch, conc);
            S.busy = false;
            if (r) { S.msg = `${r.name} is here.`; if (conc && opts.onConc) opts.onConc(t.data.spell); }
            redraw();
          } }, 'Summon'),
          el('button', { class: 'mini', onclick: () => { S.form = fromRow(t); redraw(); }, hidden: !opts.isDM || null }, 'Change'),
          el('button', { class: 'mini danger', onclick: () => { if (confirm(`Remove the ${t.name} summon? You'd need your DM to approve it again.`)) remove(t.id); } }, 'Remove'));
      })) : null;
    const waitRows = edit && waiting.length ? el('div', { class: 'cp-wait' },
      ...waiting.map(r => el('div', { class: 'cp-waitrow ' + r.status },
        el('span', { class: 'nm' }, r.name), el('span', { class: 'cp-kind' }, KIND[r.kind] || r.kind),
        el('span', { class: 'cp-status' }, r.status === 'pending' ? 'With your DM' : r.status === 'returned' ? 'Sent back' : 'Turned down'),
        r.dm_note ? el('span', { class: 'cp-note' }, `Your DM: ${r.dm_note}`) : null,
        r.status !== 'declined' ? el('button', { class: 'mini', onclick: () => { S.form = fromRow(r); redraw(); } }, 'Change') : null,
        el('button', { class: 'mini danger', onclick: () => { if (confirm(`Withdraw ${r.name}?`)) remove(r.id); } }, 'Withdraw')))) : null;
    return el('section', { class: 'pl-sec cp' }, head,
      lastErr ? el('p', { class: 'notes-msg' }, lastErr) : null,
      out.length ? el('div', { class: 'cp-cards' }, ...out.map(r => card(r, opts))) : el('p', { class: 'pl-none' }, edit ? 'None yet. Tames, mounts, familiars and summons each get a card here once your DM approves them.' : 'None.'),
      tplRows, waitRows,
      S.msg ? el('p', { class: 'notes-msg', role: 'status' }, S.msg) : null,
      edit ? (S.form ? form(ch, S.form, opts) : el('button', { class: 'btn small', onclick: () => { S.form = blank(); S.msg = ''; redraw(); } }, '+ Add a companion')) : null);
  }

  /* ---------- the DM's queue: cards waiting for approval ---------- */
  let queue = null, qBusy = false, qErr = '', qAt = 0;
  const qEdit = new Map();         // companion id → form values while the DM changes the numbers
  async function loadQueue() {
    if (qBusy || !sb()) return;
    qBusy = true;
    const [c, ch] = await Promise.all([
      sb().from('companions').select('*').eq('status', 'pending').order('created_at', { ascending: true }),
      sb().from('characters').select('id, name')]);
    qBusy = false; qAt = Date.now();
    if (c.error) { qErr = missing(c.error) ? SETUP : friendly(c.error); queue = []; redraw(); return; }
    qErr = '';
    const names = new Map(((ch && ch.data) || []).map(x => [x.id, x.name]));
    queue = (c.data || []).map(r => ({ ...r, charName: names.get(r.character_id) || 'A character' }));
    for (const r of c.data || []) rows.set(r.id, r);
    redraw();
  }
  function dmQueue() {
    if (!queue || Date.now() - qAt > 20000) loadQueue();
    if (!queue || (!queue.length && !qErr)) return null;
    return el('section', { class: 'lab-card ss-card cp-q' },
      el('h2', { class: 'section-head' }, 'Companions to approve', el('span', { class: 'cp-count' }, String(queue.length))),
      qErr ? el('p', { class: 'notes-msg' }, qErr) : null,
      ...queue.map(r => {
        const F = qEdit.get(r.id);
        const d = r.data || {};
        const note = el('input', { type: 'text', maxlength: 600, placeholder: 'A note for the player (if you send it back)', 'aria-label': `Note for ${r.charName}` });
        const act = async verdict => {
          const out = await rpc('companion_review', { cid: r.id, verdict, nm: F ? F.name : null, d: F ? toData(F) : null, note: note.value.trim() || null });
          if (out) { qEdit.delete(r.id); queue = queue.filter(x => x.id !== r.id); redraw(); }
        };
        return el('div', { class: 'cp-qrow' },
          el('div', { class: 'cp-qh' }, el('strong', {}, r.name), ` · ${KIND[r.kind] || r.kind} for ${r.charName}`, d.spell ? el('span', { class: 'bs-fine' }, ` · ${d.spell}`) : null),
          F ? (() => { const node = form('dm:' + r.id, F, { isDM: true, spells: [] }); const b = node.querySelector('.cp-btns'); if (b) b.remove(); return node; })() : el('p', { class: 'cp-stats' },
            ...[['HP', d.max], ['Min hit', d.minHit], ['STR', d.str], ['DEX', d.dex], ['WIS', d.wis], ['Speed', d.speed], ['Wildness', d.wildness]].filter(([, v]) => v != null && v !== '').map(([k, v]) => el('span', {}, el('span', { class: 'k' }, k), ' ', String(v))),
            ...(d.attacks || []).map(a => el('span', {}, el('span', { class: 'k' }, a.name), ' ', a.dice || '–'))),
          !F && d.abilities ? el('p', { class: 'cp-ab' }, d.abilities) : null,
          note,
          el('div', { class: 'cp-btns' },
            el('button', { class: 'btn small primary', onclick: () => act('approve') }, F ? 'Approve with my changes' : 'Approve'),
            F ? null : el('button', { class: 'btn small', onclick: () => { qEdit.set(r.id, fromRow(r)); redraw(); } }, 'Change the numbers'),
            el('button', { class: 'btn small', onclick: () => act('return') }, 'Send back'),
            el('button', { class: 'mini danger', onclick: () => act('decline') }, 'Turn down')));
      }));
  }
  return { load, watch, get, ofChar, active, isLoaded: ch => loaded.has(ch), liveOf, change, summon, remove, endFight, roll, section, card, dmQueue, toMap, kinds: KIND, live: () => live };
};
