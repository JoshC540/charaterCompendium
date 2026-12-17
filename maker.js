/* Monster maker (DM only): build a creature for Volume IV from the bestiary's own rules.
   Its KR is worked out as you type, the way the Balance lab checks the book: the creature's damage a round and the
   damage it takes to bring down, against the standard adventurer, set beside the creatures of about the same KR.
   It's saved in Supabase (table made_monsters, DM only) and joins the rest of the bestiary: search, encounters,
   the combat tracker and the battle map. bestiary.js passes in what it shares (B). */
window.HandbookMaker = function ({ el, go, render, Notes, B }) {
  const S = () => window.HandbookLabSim;
  const STATS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  const COMBAT = ['melee', 'ranged', 'dodge', 'disengage', 'casting'];
  const DRAFT = 'hb-maker-draft';
  const sb = () => Notes && Notes.client && Notes.client();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const slug = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  const numOr = v => { if (v === '' || v == null) return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
  const r1 = x => Math.round(x * 10) / 10;
  const median = a => { const s = a.filter(x => x != null && Number.isFinite(x)).sort((x, y) => x - y); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

  let draft = null;        // { id (null for a new one), f: the form's fields }
  let msg = '', busy = false, confirmDel = '';
  let tableMissing = false;

  /* ---------------- the form's fields, and the creature they make ---------------- */

  const blankForm = () => ({
    name: '', type: '', role: '', tags: '', speed: '30 ft', description: '', kr: '',
    hp: '', defence: '', minHit: '',
    stats: Object.fromEntries(STATS.map(k => [k, ''])), combat: Object.fromEntries(COMBAT.map(k => [k, ''])),
    attacks: [{ name: '', limit: '', recharge: '', multi: false, text: '' }], traits: [],
    wants: '', tactics: '', tell: '', exploit: '', harvest: '',
  });
  // a creature from the book (or Volume IV) as form fields: "start from" and editing
  function formOf(c) {
    const f = blankForm();
    Object.assign(f, { name: c.name || '', type: c.type || '', role: c.role || '', tags: (c.tags || []).join(', '), speed: c.speed || '', description: c.description || '',
      kr: c.kr == null ? '' : String(c.kr), hp: c.hp == null ? '' : String(c.hp), defence: c.defence == null ? '' : String(c.defence), minHit: c.minHit == null ? '' : String(c.minHit),
      wants: c.wants || '', tactics: c.tactics || '', tell: c.tell || '', exploit: c.exploit || '', harvest: c.harvest || '' });
    for (const k of STATS) f.stats[k] = c.stats && c.stats[k] != null ? String(c.stats[k]) : '';
    for (const k of COMBAT) f.combat[k] = c.combat && c.combat[k] != null ? String(c.combat[k]) : '';
    f.attacks = (c.attacks || []).map(a => {
      // "Bite (×2): 2d6 piercing" → name, limit and text
      const m = String(a.text || '').match(/^\*?([^:*(]{1,48}?)\*?(?:\s*\(([^)]*)\))?:\s([\s\S]*)$/);
      const lim = String(a.limit || (m && m[2]) || '').replace(/(^|,\s*)\d+-turn recharge/, '').replace(/^,\s*|,\s*$/g, '');
      return { name: a.name || (m ? m[1].trim() : ''), limit: lim, recharge: a.recharge ? String(a.recharge) : '', multi: !!a.multiattack, text: m ? m[3] : String(a.text || '') };
    });
    if (!f.attacks.length) f.attacks = [{ name: '', limit: '', recharge: '', multi: false, text: '' }];
    f.traits = (c.traits || []).map(t => {
      const m = String(t.text || '').match(/^\*([^*]+)\*(?:\s*\(([^)]*)\))?[.:]?\s*([\s\S]*)$/);
      return { name: t.name || (m ? m[1] : ''), text: m ? m[3] : String(t.text || '') };
    });
    return f;
  }
  // damage dice in an attack's text: "2d6+3", "1d8"; not status dice (+1d2 burn) or durations (1d4 turns)
  function damageOf(text) {
    const out = [];
    const re = /(\+?)(\d*)d(\d+)(\s*[+-]\s*\d+)?/g;
    let m;
    while ((m = re.exec(text))) {
      if (m[1] && m[3] === '2') continue;
      const after = text.slice(m.index + m[0].length);
      if (/^\s*(turns?|rounds?|hours?|minutes?|days?|healing)\b/i.test(after)) continue;
      if (/(heals?|regains?|for|by)\s*$/i.test(text.slice(0, m.index))) continue;
      out.push(`${m[2] || 1}d${m[3]}${m[4] ? m[4].replace(/\s+/g, '') : ''}`);
    }
    return out;
  }
  function creatureOf(f, id) {
    const tags = f.tags.split(',').map(t => t.trim()).filter(Boolean).slice(0, 8);
    const stats = Object.fromEntries(STATS.map(k => [k, numOr(f.stats[k])]));
    const combat = Object.fromEntries(COMBAT.map(k => [k, numOr(f.combat[k])]));
    const attacks = f.attacks.filter(a => a.name.trim() || a.text.trim()).map(a => {
      const rech = Math.max(0, Math.round(numOr(a.recharge) || 0));
      const lim = [a.limit.trim(), rech ? `${rech}-turn recharge` : ''].filter(Boolean).join(', ');
      const name = a.name.trim() || 'Attack';
      return { name, text: `${name}${lim ? ` (${lim})` : ''}: ${a.text.trim()}`, damage: damageOf(a.text), limit: lim, recharge: rech || null, multiattack: !!a.multi };
    });
    const traits = f.traits.filter(t => t.name.trim() || t.text.trim()).map(t => ({ name: t.name.trim(), text: `*${t.name.trim() || 'Trait'}*. ${t.text.trim()}` }));
    const type = f.type.trim() || 'Creature';
    return {
      id: id || null, kind: 'made', volume: 4, name: f.name.trim() || 'Unnamed creature', type, role: f.role.trim() || 'Brute', tags,
      typeLine: `${type}${tags.length ? ', ' + tags.join(', ') : ''}`, speed: f.speed.trim() || null, description: f.description.trim(),
      kr: B.parseKr(f.kr), hp: numOr(f.hp), defence: numOr(f.defence), minHit: numOr(f.minHit),
      stats: STATS.some(k => stats[k] != null) ? stats : null, combat, attacks, traits,
      wants: f.wants.trim(), tactics: f.tactics.trim(), tell: f.tell.trim(), exploit: f.exploit.trim(), harvest: f.harvest.trim() || null,
    };
  }

  function loadDraft() { try { const x = JSON.parse(localStorage.getItem(DRAFT) || 'null'); return x && x.f ? x : null; } catch (e) { return null; } }
  function saveDraft() { try { if (draft) localStorage.setItem(DRAFT, JSON.stringify(draft)); else localStorage.removeItem(DRAFT); } catch (e) { /* storage blocked */ } }

  /* ---------------- KR: how it plays against the book ---------------- */

  let book = null, bookFor = null;
  function bookNow() {
    const D = B.data();
    if (bookFor === D && book) return book;
    bookFor = D; book = null;
    const Sm = S(); if (!Sm) return null;
    const cs = D.creatures.filter(c => c.volume !== 4 && c.kind !== 'tier' && c.hp && c.kr != null);
    const specs = cs.map(c => { const sp = Sm.fromCreature(B.view(c, [])); sp.c = c; return sp; }).filter(s => s.kr > 0 && Sm.profile(s).dpr > 0);
    if (specs.length < 8) return (book = { few: true });
    const cv = Sm.curve(specs);
    if (cv.points.length < 2) return (book = { few: true });
    let slope = 1;
    try { const k = Sm.krCheck(specs, cv).slope; if (Number.isFinite(k) && k > 0.05) slope = k; } catch (e) { /* keep 1 */ }
    const krs = [...new Set(cs.map(c => c.kr).filter(k => k > 0))].sort((a, b) => a - b);
    return (book = { specs, cv, slope, krs, peerMed: new Map(), maxKr: krs[krs.length - 1] || 1 });
  }
  const peersAt = (bk, K) => bk.specs.filter(p => p.kr >= K / 1.5 && p.kr <= K * 1.5);
  function peerPower(bk, K) {
    const key = Math.round(K * 100);
    if (!bk.peerMed.has(key)) { const ps = peersAt(bk, K); bk.peerMed.set(key, ps.length >= 4 ? median(ps.map(p => S().powerVs(p, K, bk.cv))) : null); }
    return bk.peerMed.get(key);
  }
  const snap = (bk, K) => bk.krs.reduce((a, k) => Math.abs(Math.log(k / K)) < Math.abs(Math.log(a / K)) ? k : a, bk.krs[0]);

  function analyse(c) {
    const Sm = S(), bk = bookNow();
    if (!Sm || !bk) return { none: 'The KR check needs the Balance lab, which didn’t load.' };
    if (bk.few) return { none: 'There aren’t enough creatures in the bestiary yet to compare against.' };
    if (!(c.hp > 0)) return { none: 'Give it HP to work out its KR.' };
    const spec = Sm.fromCreature(B.view(c, []));
    const p = Sm.profile(spec);
    if (!(p.dpr > 0)) return { none: 'Give it an attack with damage dice (like 2d6+3) to work out its KR.' };
    const ratioAt = K => { const med = peerPower(bk, K); return med ? Sm.powerVs(spec, K, bk.cv) / med : null; };
    // the KR at which it plays like the creatures around it: K where its power over theirs is 1
    let K = c.kr > 0 ? c.kr : 1, ok = false;
    for (let i = 0; i < 40; i++) {
      const r = ratioAt(K);
      if (r == null) break;
      ok = true;
      const implied = Math.max(0.25, Math.min(bk.maxKr * 2, K * Math.pow(r, 1 / bk.slope)));
      const next = Math.exp((Math.log(K) + Math.log(implied)) / 2);
      if (Math.abs(Math.log(next / K)) < 0.005) { K = next; break; }
      K = next;
    }
    if (!ok) return { none: 'Too few creatures near this KR to compare with.' };
    const plays = K, near = snap(bk, K);
    const given = c.kr > 0 ? ratioAt(c.kr) : null;
    const T = bk.cv.get(near);
    const mine = { hp: spec.hp, dpr: p.dpr, hit: p.hit === 99 ? null : p.hit, dodge: spec.dodge, defence: spec.defence, minHit: spec.minHit };
    const pMine = Sm.powerVs(spec, near, bk.cv);
    const like = peersAt(bk, near).map(x => ({ c: x.c, d: Math.abs(Math.log(Sm.powerVs(x, near, bk.cv) / pMine)) })).sort((a, b) => a.d - b.d).slice(0, 5).map(x => x.c);
    return { plays, near, given, T, mine, like };
  }

  /* ---------------- saving ---------------- */

  async function save() {
    const f = draft.f;
    if (!f.name.trim()) { msg = 'Give it a name first.'; render(); return; }
    const c = creatureOf(f, draft.id);
    if (c.kr == null) { const a = analyse(c); if (a.near) c.kr = a.near; }
    if (c.kr == null || !(c.hp > 0)) { msg = 'It needs a KR and HP before it can be saved.'; render(); return; }
    c.id = draft.id || `my-${slug(c.name) || 'creature'}-${Math.random().toString(36).slice(2, 6)}`;
    busy = true; msg = ''; render();
    const { kind, volume, ...data } = c;
    const r = await sb().from('made_monsters').upsert({ id: c.id, data });
    busy = false;
    if (r.error) { msg = /made_monsters/.test(String(r.error.message)) ? 'Run the latest supabase/setup.sql first: it adds Volume IV.' : friendly(r.error); render(); return; }
    B.putMade(c);
    draft = null; saveDraft();
    go({ tab: 'vol4', mon: c.id, rs: '' }, true);
  }
  async function remove(c) {
    busy = true; msg = ''; render();
    const r = await sb().from('made_monsters').delete().eq('id', c.id);
    busy = false; confirmDel = '';
    if (r.error) { msg = friendly(r.error); render(); return; }
    B.dropMade(c.id);
    go({ tab: 'vol4', mon: '', rs: '' }, true);
  }

  /* ---------------- the editor ---------------- */

  function start(from, editId) {
    draft = { id: editId || null, f: from ? formOf(from) : blankForm() };
    if (from && !editId) { draft.f.name = `${from.name} (copy)`; }
    msg = ''; saveDraft();
  }
  function openNew(from) { start(from || null, null); go({ tab: 'vol4', mon: 'new', rs: '' }, true); }
  function openEdit(c) { start(c, c.id); go({ tab: 'vol4', mon: c.id, rs: 'edit' }, true); }

  const field = (label, input, hint) => el('label', { class: 'mk-f' }, el('span', { class: 'k' }, label), input, hint ? el('span', { class: 'hint' }, hint) : null);

  function editor(pane, editing) {
    if (!draft || (editing && draft.id !== editing.id) || (!editing && draft.id)) {
      const kept = loadDraft();
      if (kept && ((editing && kept.id === editing.id) || (!editing && !kept.id))) draft = kept;
      else start(editing || null, editing ? editing.id : null);
    }
    const f = draft.f, D = B.data();
    let live = null, preview = null, krBox = null, t = 0;
    const mini = el('p', { class: 'mk-mini', 'aria-hidden': 'true' });
    const refresh = () => { clearTimeout(t); t = setTimeout(() => { saveDraft(); paintLive(); }, 120); };
    const inp = (obj, key, attrs = {}) => el('input', Object.assign({ type: 'text', class: 'mk-in', value: obj[key] == null ? '' : String(obj[key]), oninput: e => { obj[key] = e.target.value; refresh(); } }, attrs));
    const area = (obj, key, attrs = {}) => el('textarea', Object.assign({ class: 'mk-in mk-ta', rows: '2', oninput: e => { obj[key] = e.target.value; refresh(); } }, attrs), obj[key] || '');
    const numIn = (obj, key, label) => el('label', { class: 'mk-n' }, el('span', { class: 'k' }, label), inp(obj, key, { inputmode: 'decimal', class: 'mk-in num', 'aria-label': label }));

    // start from a creature already in the book
    const startSel = el('select', { class: 'select', 'aria-label': 'Start from a creature', onchange: e => { const c = D.byId.get(e.target.value); if (c) { start(c, draft.id); render(); } } },
      el('option', { value: '' }, 'Start from a creature in the book…'),
      ...D.creatures.filter(c => c.volume !== 4 && c.kind !== 'tier' && c.attacks && c.attacks.length).slice().sort((a, b) => a.name.localeCompare(b.name))
        .map(c => el('option', { value: c.id }, `${c.name} · KR ${B.krText(c.kr)}`)));

    const types = el('datalist', { id: 'mk-types' }, ...(D.types || []).map(x => el('option', { value: x })));
    const roles = el('datalist', { id: 'mk-roles' }, ...(D.roles || []).map(x => el('option', { value: x })));

    const attackRow = (a, i) => el('div', { class: 'mk-row' },
      el('div', { class: 'mk-rowh' },
        inp(a, 'name', { placeholder: 'Name (Bite, Claws…)', 'aria-label': `Attack ${i + 1} name`, class: 'mk-in mk-name' }),
        inp(a, 'limit', { placeholder: 'Limit (×2, once a day…)', 'aria-label': `Attack ${i + 1} limit`, class: 'mk-in mk-lim' }),
        el('label', { class: 'mk-n small' }, el('span', { class: 'k' }, 'Recharge'), inp(a, 'recharge', { inputmode: 'numeric', class: 'mk-in num', 'aria-label': `Attack ${i + 1} recharge in turns` })),
        el('label', { class: 'toggle mk-multi' }, el('input', { type: 'checkbox', checked: a.multi, onchange: e => { a.multi = e.target.checked; refresh(); } }), ' Multiattack'),
        el('button', { type: 'button', class: 'mini', 'aria-label': `Remove attack ${i + 1}`, onclick: () => { f.attacks.splice(i, 1); saveDraft(); render(); } }, '×')),
      area(a, 'text', { placeholder: 'What it does, with its damage dice: melee, 2d6+3 piercing and +1d2 bleed.', 'aria-label': `Attack ${i + 1} text` }));
    const traitRow = (x, i) => el('div', { class: 'mk-row' },
      el('div', { class: 'mk-rowh' },
        inp(x, 'name', { placeholder: 'Trait name (Pack Tactics, Tempo…)', 'aria-label': `Trait ${i + 1} name`, class: 'mk-in mk-name' }),
        el('button', { type: 'button', class: 'mini', 'aria-label': `Remove trait ${i + 1}`, onclick: () => { f.traits.splice(i, 1); saveDraft(); render(); } }, '×')),
      area(x, 'text', { placeholder: 'What the trait does.', 'aria-label': `Trait ${i + 1} text` }));

    const form = el('div', { class: 'mk-form' },
      el('div', { class: 'mk-start' }, startSel, el('span', { class: 'hint' }, 'Copies its numbers and attacks for you to change.')),
      el('section', { class: 'mk-sec' }, el('h2', {}, 'The creature'),
        el('div', { class: 'mk-grid' },
          field('Name', inp(f, 'name', { maxlength: 80 })),
          field('Type', inp(f, 'type', { list: 'mk-types', placeholder: 'Beast, Undead…' })),
          field('Role', inp(f, 'role', { list: 'mk-roles', placeholder: 'Brute, Skirmisher…' })),
          field('Tags', inp(f, 'tags', { placeholder: 'Pack, Swarm…' }), 'Separated by commas'),
          field('Speed', inp(f, 'speed'))),
        field('Description', area(f, 'description', { rows: '3' })), types, roles),
      el('section', { class: 'mk-sec' }, el('h2', {}, 'Numbers'),
        el('div', { class: 'mk-nums' }, numIn(f, 'kr', 'KR'), numIn(f, 'hp', 'HP'), numIn(f, 'defence', 'Defence'), numIn(f, 'minHit', 'Min hit')),
        el('p', { class: 'mk-sub' }, 'Stats (roll under, lower is better)'),
        el('div', { class: 'mk-nums' }, ...STATS.map(k => numIn(f.stats, k, k.toUpperCase()))),
        el('p', { class: 'mk-sub' }, 'Combat (roll under; leave blank if it doesn’t)'),
        el('div', { class: 'mk-nums' }, ...COMBAT.map(k => numIn(f.combat, k, k[0].toUpperCase() + k.slice(1))))),
      el('section', { class: 'mk-sec' }, el('h2', {}, 'Attacks'),
        ...f.attacks.map(attackRow),
        el('button', { type: 'button', class: 'btn small', onclick: () => { f.attacks.push({ name: '', limit: '', recharge: '', multi: false, text: '' }); saveDraft(); render(); } }, '+ Add an attack'),
        el('p', { class: 'hint' }, 'Write a multiattack as one attack with Multiattack ticked: “Claws ×2, 1d8+2 each; then Bite, 2d6”. A recharge of 3 means it can be used every third turn.')),
      el('section', { class: 'mk-sec' }, el('h2', {}, 'Traits'),
        ...f.traits.map(traitRow),
        el('button', { type: 'button', class: 'btn small', onclick: () => { f.traits.push({ name: '', text: '' }); saveDraft(); render(); } }, '+ Add a trait'),
        el('p', { class: 'hint' }, 'A trait named Tempo (or “Tempo 2”) gives it extra actions, and the KR counts them.')),
      el('section', { class: 'mk-sec' }, el('h2', {}, 'How to play it'),
        field('Wants', inp(f, 'wants')), field('Tactics', area(f, 'tactics')),
        el('div', { class: 'mk-grid two' }, field('Tell', area(f, 'tell')), field('Exploit', area(f, 'exploit'))),
        field('Harvest', area(f, 'harvest', { placeholder: 'What can be taken from it (leave blank for none)' }))));

    krBox = el('div', { class: 'mk-kr', 'aria-live': 'polite' });
    preview = el('div', { class: 'mk-preview' });
    live = el('aside', { class: 'mk-live' }, krBox);

    function paintLive() {
      const c = creatureOf(f, draft.id || 'my-draft');
      const a = analyse(c);
      const kids = [el('h2', {}, 'KR check')];
      if (a.none) kids.push(el('p', { class: 'd-note' }, a.none));
      else {
        const gv = c.kr > 0;
        kids.push(el('div', { class: 'mk-krrow' },
          el('div', { class: 'mk-krbig' }, el('span', { class: 'k' }, 'Plays like'), el('span', { class: 'v' }, `KR ${B.krText(a.near)}`)),
          gv ? el('div', { class: 'mk-krbig' + (Math.abs(Math.log(a.plays / c.kr)) > Math.log(1.35) ? ' off' : ' ok') }, el('span', { class: 'k' }, 'You gave it'), el('span', { class: 'v' }, `KR ${B.krText(c.kr)}`)) : null));
        const pct = gv && a.given ? Math.round((a.given - 1) * 100) : null;
        kids.push(el('p', { class: 'mk-verdict' }, !gv ? 'Give it a KR, or use this one.'
          : Math.abs(Math.log(a.plays / c.kr)) <= Math.log(1.35) ? `About right: it plays within the range of creatures at KR ${B.krText(c.kr)}.`
          : pct != null ? `It plays ${Math.abs(pct)}% ${pct > 0 ? 'stronger' : 'weaker'} than the creatures at KR ${B.krText(c.kr)}.` : `It plays more like KR ${B.krText(a.near)}.`),
          a.near !== c.kr ? el('button', { type: 'button', class: 'btn small', onclick: () => { f.kr = String(a.near); saveDraft(); render(); } }, `Use KR ${B.krText(a.near)}`) : null);
        const row = (label, mine, typ, better, fmt = x => x == null ? '—' : String(r1(x))) => {
          const dir = mine == null || typ == null ? '' : Math.abs(mine - typ) < Math.max(0.5, Math.abs(typ) * 0.1) ? '≈' : (better === 'high' ? mine > typ : mine < typ) ? '▲' : '▼';
          return el('tr', {}, el('th', {}, label), el('td', {}, fmt(mine)), el('td', {}, fmt(typ)), el('td', { class: 'mk-dir ' + (dir === '▲' ? 'up' : dir === '▼' ? 'down' : '') , title: dir === '▲' ? 'Stronger than typical' : dir === '▼' ? 'Weaker than typical' : 'About typical' }, dir));
        };
        kids.push(el('table', { class: 'mk-tab' },
          el('thead', {}, el('tr', {}, el('th', {}, ''), el('th', {}, 'Yours'), el('th', {}, `Typical at KR ${B.krText(a.near)}`), el('th', {}, ''))),
          el('tbody', {},
            row('HP', a.mine.hp, a.T.hp, 'high', x => x == null ? '—' : String(Math.round(x))),
            row('Damage a round', a.mine.dpr, a.T.dpr, 'high'),
            row('To hit', a.mine.hit, a.T.hit, 'low'),
            row('Dodge', a.mine.dodge, a.T.dodge, 'low'),
            row('Defence', a.mine.defence, a.T.defence, 'high'),
            row('Min hit', a.mine.minHit, a.T.minHit, 'high'))),
          el('p', { class: 'bs-fine' }, 'Damage a round is its best repeatable attack plus Tempo, with area attacks counted twice. To hit and Dodge are roll-under, so lower is stronger.'));
        if (a.like.length) kids.push(el('p', { class: 'mk-sub' }, 'Creatures like it'),
          el('ul', { class: 'mk-like' }, ...a.like.map(x => el('li', {}, el('a', { href: '#', onclick: e => { e.preventDefault(); B.open(x); } }, x.name), ` · KR ${B.krText(x.kr)}`))));
      }
      krBox.replaceChildren(...kids.filter(Boolean));
      mini.textContent = a.none ? 'KR check: ' + a.none : `Plays like KR ${B.krText(a.near)}${c.kr > 0 ? ` · you gave it KR ${B.krText(c.kr)}` : ''}`;
      try { preview.replaceChildren(B.card(B.view(c, []), { h: 'h2' })); } catch (e) { preview.replaceChildren(el('p', { class: 'd-note' }, 'The preview fills in as you go.')); }
    }

    const head = el('div', { class: 'mk-head' },
      el('button', { class: 'back', onclick: () => go({ mon: editing ? editing.id : '', rs: '' }, true) }, editing ? '← Back to its stat card' : '← Back to Volume IV'),
      el('h1', { class: 'd-title' }, editing ? `Editing ${editing.name}` : 'Make a monster'),
      el('div', { class: 'mk-tools' },
        el('button', { type: 'button', class: 'btn primary', disabled: busy, onclick: save }, busy ? 'Saving…' : editing ? 'Save changes' : 'Save to Volume IV'),
        el('button', { type: 'button', class: 'btn ghost', onclick: () => { draft = null; saveDraft(); go({ mon: editing ? editing.id : '', rs: '' }, true); } }, editing ? 'Cancel' : 'Throw it away')),
      msg ? el('p', { class: 'notes-msg', role: 'status' }, msg) : null);
    pane.replaceChildren(head, mini, el('div', { class: 'mk-wrap' }, form, live), el('section', { class: 'mk-prevsec' }, el('h2', { class: 'mk-prevh' }, 'Its stat card'), preview));
    paintLive();
    document.title = `${editing ? 'Editing ' + editing.name : 'Make a monster'} · Bestiary`;
  }

  /* ---------------- the Volume IV list and a made creature's tools ---------------- */

  function listTop() {
    return el('div', { class: 'mk-listtop' },
      el('div', { class: 'notes-bar' }, el('button', { class: 'btn small primary', onclick: () => openNew(null) }, '+ Make a monster'),
        loadDraft() && !loadDraft().id ? el('button', { class: 'btn small', onclick: () => go({ tab: 'vol4', mon: 'new', rs: '' }, true) }, 'Carry on with your draft') : null),
      tableMissing ? el('p', { class: 'notes-msg' }, 'Run the latest supabase/setup.sql to switch on Volume IV.') : null);
  }
  function tools(c) {
    return el('div', { class: 'mk-ctools' },
      el('button', { type: 'button', class: 'btn small', onclick: () => openEdit(c) }, 'Edit'),
      el('button', { type: 'button', class: 'btn small', onclick: () => openNew(c) }, 'Make a copy'),
      reskinTool(c),
      confirmDel === c.id
        ? [el('span', { class: 'hint' }, 'Delete it for good? Encounters that use it lose it. '),
          el('button', { type: 'button', class: 'btn small danger', disabled: busy, onclick: () => remove(c) }, 'Delete'),
          el('button', { type: 'button', class: 'btn small ghost', onclick: () => { confirmDel = ''; render(); } }, 'Keep it')]
        : el('button', { type: 'button', class: 'mini danger', onclick: () => { confirmDel = c.id; render(); } }, 'Delete…'),
      msg ? el('p', { class: 'notes-msg', role: 'status' }, msg) : null);
  }
  const setMissing = v => { tableMissing = !!v; };

  /* ---------------- reskin (v81): scale a creature to your party, rename it and save it ----------------
     Pick a target KR (from the party in the encounter builder: alone against them, one of a pair, and so on), and its
     HP and damage dice are scaled together until the KR check says it plays at that KR (or, with too few creatures
     to compare, by the square root of the KR's change). Its new name, type and look go on, and the monster maker
     opens with it ready to change and save to Volume IV. */
  function scaleDice(text, k) {
    return String(text || '').replace(/(\+?)(\d*)d(\d+)(\s*[+-]\s*\d+)?/g, (m, plus, n, sides, bon, at, all) => {
      if (plus && sides === '2') return m;
      const after = all.slice(at + m.length), before = all.slice(0, at);
      if (/^\s*(turns?|rounds?|hours?|minutes?|days?|healing)\b/i.test(after) || /(heals?|regains?|for|by)\s*$/i.test(before)) return m;
      const nn = Math.max(1, Math.round((parseInt(n || '1', 10)) * k));
      let b = bon ? parseInt(bon.replace(/\s+/g, ''), 10) : 0;
      b = Math.round(b * k);
      return `${plus}${nn}d${sides}${b ? (b > 0 ? '+' : '−').replace('−', '-') + Math.abs(b) : ''}`;
    });
  }
  function scaledForm(c, s) {
    const f = formOf(c);
    const k = Math.sqrt(s);   // HP and damage share the change
    const hp = numOr(f.hp); if (hp) f.hp = String(Math.max(1, Math.round(hp * k)));
    f.attacks = f.attacks.map(a => ({ ...a, text: scaleDice(a.text, k) }));
    f.traits = f.traits.map(t => ({ ...t, text: scaleDice(t.text, k) }));
    return f;
  }
  function scaleTo(c, K) {
    const base = Number(c.kr) > 0 ? Number(c.kr) : 1;
    const plays = s => { const a = analyse(creatureOf(scaledForm(c, s))); return a.plays || null; };
    let s = K / base;
    if (plays(1) != null) {
      let lo = Math.log(0.02), hi = Math.log(50);
      for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2, p = plays(Math.exp(mid)); if (p == null) break; if (p < K) lo = mid; else hi = mid; }
      s = Math.exp((lo + hi) / 2);
    }
    const f = scaledForm(c, s);
    const a = analyse(creatureOf(f));
    f.kr = String(a.near || (K >= 1 ? Math.round(K) : Math.round(K * 100) / 100));
    return { f, s, a };
  }
  let rsk = null;   // { id, name, type, look, kr, preset }
  function partyNow() { const E = B.encounter ? B.encounter() : null; const P = E && E.party ? E.party.reduce((a, l) => a + (l === 0 ? 0.5 : l), 0) : 0; return { P, n: E && E.party ? E.party.length : 0, lv: E && E.party && E.party.length ? Math.round(P / E.party.length) : 0 }; }
  const PRESETS = [['alone', 'Alone against the party', 1], ['pair', 'One of a pair', 0.5], ['three', 'One of three', 1 / 3], ['lieut', 'A lieutenant with followers', 0.6], ['pack', 'One of a pack of five', 0.2]];
  function reskinTool(c) {
    if (!c || c.kind === 'tier') return null;
    if (!rsk || rsk.id !== c.id) return el('div', { class: 'mk-ctools rsk-open' }, el('button', { type: 'button', class: 'btn small', onclick: () => {
      const pt = partyNow();
      rsk = { id: c.id, name: '', type: c.type || '', look: '', preset: 'alone', kr: pt.P ? String(Math.max(0.25, Math.round(pt.P * 100) / 100)) : String(c.kr || 1), msg: '' };
      render(); } }, 'Reskin for your party'));
    const pt = partyNow();
    const R = rsk;
    const setPreset = v => { R.preset = v; const p = PRESETS.find(x => x[0] === v); if (p && pt.P) { const k = pt.P * p[2]; R.kr = String(k >= 1 ? Math.round(k) : Math.round(k * 100) / 100); } render(); };
    const go2 = () => {
      const K = numOr(R.kr);
      if (!(K > 0)) { R.msg = 'Give it a KR to aim for.'; render(); return; }
      if (!(c.hp > 0)) { R.msg = 'This creature has no HP to scale.'; render(); return; }
      const { f, a } = scaleTo(c, K);
      f.name = R.name.trim() || `${c.name} (reskinned)`;
      if (R.type.trim()) f.type = R.type.trim();
      f.description = [R.look.trim(), `Reskinned from ${c.name}${c.kr != null ? ` (KR ${B.krText ? B.krText(c.kr) : c.kr})` : ''} for KR ${f.kr}.`].filter(Boolean).join('\n\n');
      draft = { id: null, f }; msg = a.none ? `Scaled by the KR’s change alone (${a.none.replace(/\.$/, '')}). Check the numbers before you save.` : ''; saveDraft();
      rsk = null;
      go({ tab: 'vol4', mon: 'new', rs: '' }, true);
    };
    return el('section', { class: 'rsk framed', 'aria-label': `Reskin ${c.name}` },
      el('h3', { class: 'pl-h' }, `Reskin ${c.name}`),
      el('p', { class: 'bs-fine' }, pt.P ? `Your party in Encounters: ${pt.n} adventurer${pt.n === 1 ? '' : 's'}, levels adding up to ${pt.P}. A fair fight is a KR about that size.` : 'Set your party’s levels in Encounters to aim at them.'),
      el('div', { class: 'mk-grid rsk-grid' },
        field('New name', el('input', { type: 'text', class: 'mk-in', maxlength: '80', value: R.name, placeholder: `${c.name}, reskinned`, oninput: e => { R.name = e.target.value; } })),
        field('Type', el('input', { type: 'text', class: 'mk-in', maxlength: '60', value: R.type, oninput: e => { R.type = e.target.value; } })),
        field('How it fights the party', el('select', { class: 'select', onchange: e => setPreset(e.target.value) }, ...PRESETS.map(([v, t]) => el('option', { value: v, selected: R.preset === v }, t)), el('option', { value: 'own', selected: R.preset === 'own' }, 'My own KR'))),
        field('KR to aim for', el('input', { type: 'text', class: 'mk-in num', inputmode: 'decimal', value: R.kr, oninput: e => { R.kr = e.target.value; R.preset = 'own'; } }), `It’s KR ${B.krText ? B.krText(c.kr) : c.kr} now`),
        el('label', { class: 'mk-f wide' }, el('span', { class: 'k' }, 'How it looks now (optional)'), el('textarea', { class: 'mk-in mk-ta', rows: '2', placeholder: 'A drowned knight, barnacled armour, seaweed for hair…', oninput: e => { R.look = e.target.value; } }, R.look))),
      el('p', { class: 'bs-fine' }, 'Its HP and damage dice are scaled together to play at that KR; everything else stays as it is. It opens in the monster maker to change, then Save puts it in Volume IV for encounters, the tracker and the battle map.'),
      R.msg ? el('p', { class: 'notes-msg', role: 'status' }, R.msg) : null,
      el('div', { class: 'tb-actions' },
        el('button', { type: 'button', class: 'btn small primary', onclick: go2 }, 'Scale it and open in the maker'),
        el('button', { type: 'button', class: 'btn small ghost', onclick: () => { rsk = null; render(); } }, 'Cancel')));
  }

  return { editor, listTop, tools, openNew, openEdit, setMissing, creatureOf, formOf, damageOf, analyse, reskinTool, scaleTo, scaleDice };
};
