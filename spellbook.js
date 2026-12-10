/* The spellbook's extras: rolling a spell's dice from its page, game terms explained on hover or tap, spell types
   for the filters, New and Changed seals on spells (content/spell-changes.json), comparing a school's subclasses side
   by side, and the school's marginalia on its pages. Everything here reads the content files; nothing changes them. */
window.HandbookSpellbook = function (H) {
  'use strict';
  const { el, plain, state, go, DB } = H;
  const sb = () => H.Notes && H.Notes.client && H.Notes.client();
  const user = () => H.Notes && H.Notes.user && H.Notes.user();
  const store = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage blocked: kept for this visit */ } },
  };

  /* ---------------- spell types, for the filters ---------------- */
  const KINDS = [['dmg', 'Damage'], ['heal', 'Healing'], ['ctl', 'Control'], ['util', 'Utility'], ['react', 'Reaction'], ['bonus', 'Bonus action'], ['fresh', 'New & changed']];
  const DMG_WORDS = 'radiant|necrotic|psychic|force|fire|cold|piercing|slashing|bludgeoning|thunder|lightning|acid|poison|damage|dmg';
  const RX = {
    dmgDice: new RegExp(`\\d*d\\d+(?:\\s*[+-]\\s*\\d*d?\\d+)*\\s*(?:${DMG_WORDS})\\b`, 'i'),
    dmgVerb: /\b(?:deal|deals|dealing|take|takes|taking|lose|loses|losing)\s+(?:\d+\s|\d*d\d+)/i,
    dmgMore: /\bor drops? to 0\b|\d*d\d+ (?:HP )?from (?:an |every |each )?enem|\b\d*d\d+ (?:to|on) (?:every|each|a|the|one) (?:enemy|enemies|creature|target)/i,
    heal: /\bheal|\bregenerat|\btemp HP\b|\brevive|\bback to life|\bbring(?:s)? back\b|\bat half HP\b|\bstands? at\b|\bHP to (?:an |your )?all(?:y|ies)\b/i,
    ctl: /\bstun|\bprone\b|\bslowed\b|\bslows? (?:a |the )?(?:target|creature|enemy)|\bact only every other turn\b|\bknock|\bpush(?:es|ed)? (?:a |the |every )?(?:target|creature|enemy|enemies|it|them)\b|\bpushed\b|\bpulled\b|\bpulls? (?:a |the |every )?(?:target|creature|creatures|enemy|enemies|it|them)\b|\b(?:is|are) held\b|\bheld in place\b|\bholds? (?:a |the )?(?:target|creature|enemy|it|them|every)\b|\broot(?:ed|s)?\b|\bblind|\bdazzl|\bconfus|\bcharm|\bobey|\bflee\b|\bcannot (?:move|cast|act|attack|leave|react)|\bcan't (?:move|cast|act)|\bparaly|\basleep\b|\bsilence|\bcounter\b|\bdominat|\bfreez|\bfrozen\b|\bpetrif|\brestrain|\bdisadvantage\b|\bloses? (?:its|their) reaction|\bno reactions?\b|\btrap(?:s|ped)?\b|\bcannot be healed\b|\bstuck fast\b|\blost in\b|\bknocked\b|\bpoisoned\b|\bunconscious\b|[-−]\d+ to (?:all |its |their )?(?:rolls|saves|attacks|defence)|\bturns? to stone\b|\battacks? a creature of your choice\b|\bbecomes? a harmless\b/i,
  };
  const kindCache = new WeakMap();
  function kinds(s) {
    if (kindCache.has(s)) return kindCache.get(s);
    const k = new Set();
    const dice = s.dice || '', raw = s.desc || '';
    // blocking or ending something isn't doing it: "block the next 1d10 damage", "end one fear or charm"
    const desc = raw.replace(/\b(?:block|blocks|stop|stops)\s+(?:the\s+)?next\s+\d*d\d+(?:\s*\+\s*\d*d\d+)?\s+damage/gi, '').replace(/\bend(?:s)? (?:one|every|all|any) [^.;:]*/gi, '');
    const healDice = /\bheal|regen|temp HP/i.test(dice);
    const dh = desc.replace(/\b(?:can|cannot|can't|can not) (?:be )?heal(?:ed)?\b|\bhealing (?:is )?halved\b|\bno healing\b|\bhealing light falls\b/gi, '');
    const healing = healDice || RX.heal.test(dh);
    const diceDmg = /\d*d\d+/.test(dice) && !healDice && !/\d*d\d+\s+turns?\b/i.test(dice);
    if (RX.dmgDice.test(desc) || RX.dmgVerb.test(desc) || RX.dmgMore.test(desc) || (diceDmg && !healing)) k.add('dmg');
    if (healing) k.add('heal');
    if (RX.ctl.test(desc)) k.add('ctl');
    if (!k.size) k.add('util');
    if (/\(Reaction\)/i.test(s.name) || /\bas a reaction\b/i.test(raw)) k.add('react');
    if (/\(Bonus Action\)/i.test(s.name) || /\bbonus action\b/i.test(raw)) k.add('bonus');
    if (fresh(s.id)) k.add('fresh');
    kindCache.set(s, k);
    return k;
  }

  /* ---------------- New and Changed seals ----------------
     content/spell-changes.json lists the spells each update made new or reworded. A device remembers the newest
     update it has seen; when a newer one arrives, the spells from updates since its last visit get a seal, and each
     seal clears once that spell is opened. */
  const SKEY = 'hb-seals';
  let CH = { updates: [] }, active = new Map(), activeLabel = '', seen = store.get(SKEY, { latest: '', from: '', read: [] }), readSet = new Set(seen.read || []);
  function loadChanges(j) {
    CH = j && Array.isArray(j.updates) ? j : { updates: [] };
    const dates = CH.updates.map(u => u.date).filter(Boolean).sort();
    const latest = dates[dates.length - 1] || '';
    if (latest && seen.latest !== latest) {
      const before = dates.filter(d => d < latest);
      seen = { latest, from: seen.latest || before[before.length - 1] || '', read: [] };
      readSet = new Set();
      store.set(SKEY, seen);
    }
    active = new Map();
    const upd = CH.updates.filter(u => u.date > (seen.from || '')).sort((a, b) => (a.date < b.date ? -1 : 1));
    for (const u of upd) {
      for (const id of u.changed || []) active.set(id, { kind: 'changed', label: u.label || u.date });
      for (const id of u.new || []) active.set(id, { kind: 'new', label: u.label || u.date });
    }
    activeLabel = upd.length ? (upd[upd.length - 1].label || upd[upd.length - 1].date) : '';
  }
  const fresh = id => active.has(id);
  const unread = id => active.has(id) && !readSet.has(id);
  function markRead(id) {
    if (!unread(id)) return;
    readSet.add(id);
    seen.read = [...readSet];
    store.set(SKEY, seen);
  }
  function seal(s, big) {
    const a = active.get(s.id);
    if (!a || (!big && readSet.has(s.id))) return null;
    const isNew = a.kind === 'new';
    return el('span', { class: 'wax' + (isNew ? ' new' : '') + (big ? ' big' : '') + (readSet.has(s.id) ? ' read' : ''), title: `${isNew ? 'New' : 'Changed'} in the ${a.label} update` },
      el('span', { class: 'wax-disc', 'aria-hidden': 'true', html: isNew
        ? '<svg viewBox="0 0 16 16"><path d="M8 3.2l1.3 3 3.2.3-2.4 2.1.7 3.2L8 10.2 5.2 11.8l.7-3.2L3.5 6.5l3.2-.3z"/></svg>'
        : '<svg viewBox="0 0 16 16"><path d="M4 11.5c1.5-.2 2.4-1.6 3.2-3.2S9.2 5 11.6 4.6M9.6 4.4l2.2.1-.4 2.2" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>' }),
      el('span', { class: 'wax-t' }, big ? `${isNew ? 'New' : 'Changed'} · ${a.label}` : isNew ? 'New' : 'Changed'));
  }
  const freshCount = school => DB.items.filter(i => i.type === 'spell' && (!school || H.inSchool(i, school)) && unread(i.id)).length;

  /* ---------------- rolling a spell's dice ---------------- */
  const LABEL_WORDS = /^(radiant|necrotic|psychic|force|fire|cold|piercing|slashing|bludgeoning|thunder|lightning|acid|poison|damage|dmg|turns?|targets?|HP|temp|chance|stun|freeze|blind|poison)$/i;
  function rollables(s) {
    const out = [], seenK = new Set();
    const scan = text => {
      for (const m of String(text || '').matchAll(/(\d{0,2}d\d{1,4}(?:\s*[+-]\s*\d{1,4}(?![\d]*\s*d))?)(?:\s+([A-Za-z]+))?/g)) {
        const expr = m[1].replace(/\s+/g, '');
        const before = text.slice(Math.max(0, m.index - 6), m.index);
        let label = m[2] && LABEL_WORDS.test(m[2]) ? m[2].toLowerCase() : '';
        if (/heal\s*$/i.test(before)) label = 'healing';
        if (label === 'temp') label = 'temp HP';
        if (label === 'dmg') label = 'damage';
        const k = expr + '|' + label;
        if (seenK.has(k)) continue;
        seenK.add(k); out.push({ expr, label });
        if (out.length >= 6) return;
      }
    };
    scan(s.dice);
    if (out.length < 6) scan(s.desc);
    return out;
  }
  const rolls = new Map();    // spell id → { busy, last, msg }
  let localN = 0;
  function roller() {
    const C = H.creator && H.creator();
    if (!user() || !C || !C.mine) return null;
    const mine = C.mine();
    if (!mine) return null;
    const inCamp = mine.filter(r => r.campaign_id);
    if (!inCamp.length) return null;
    const last = store.get('hb-last-char', '');
    const r = inCamp.find(x => x.id === last) || inCamp[0];
    return { campaign: r.campaign_id, charId: r.id, name: r.name || 'Your character' };
  }
  function localRoll(expr) {
    const terms = []; let total = 0;
    for (const m of expr.matchAll(/([+-]?)(\d{0,2})d(\d{1,4})|([+-]?)(\d{1,4})/g)) {
      if (m[3]) {
        const sign = m[1] === '-' ? -1 : 1, n = Math.max(1, parseInt(m[2] || '1', 10)), f = parseInt(m[3], 10);
        const buf = new Uint32Array(n); (window.crypto || window.msCrypto).getRandomValues(buf);
        const rs = [...buf].map(x => 1 + (x % f));
        rs.forEach(x => { total += sign * x; });
        terms.push({ dice: `${sign < 0 ? '-' : ''}${n}d${f}`, rolls: rs });
      } else if (m[5]) total += (m[4] === '-' ? -1 : 1) * parseInt(m[5], 10);
    }
    return { id: 'p' + (++localN) + '-' + Date.now(), total, detail: { terms } };
  }
  async function doRoll(s, r) {
    const U = rolls.get(s.id) || {}; rolls.set(s.id, U);
    if (U.busy) return;
    const what = `${s.name}: ${r.expr}${r.label ? ' ' + r.label : ''}`;
    const who = roller();
    U.msg = '';
    if (who && sb()) {
      U.busy = true; H.render();
      let res;
      try { res = await sb().rpc('roll_dice', { c: who.campaign, ch: who.charId, what, dice: r.expr, need: null, mode: 'normal', bonus: 0, exh: 0, halve: false, secret: false }); } catch (e) { res = { error: e }; }
      U.busy = false;
      if (res && !res.error && res.data) { U.last = { ...res.data, where: `In the table’s dice log, as ${who.name}` }; H.render(); return; }
      U.msg = 'The dice log couldn’t be reached, so this roll stayed on your device.';
    }
    const L = localRoll(r.expr);
    U.last = { ...L, what, where: who ? 'Only you can see this roll' : user() ? 'Only you can see this roll. Rolls go to the dice log once one of your characters is in a campaign.' : 'Only you can see this roll. Sign in, with a character in a campaign, to roll into the table’s dice log.' };
    H.render();
  }
  function rollRow(s) {
    const rs = rollables(s);
    if (!rs.length) return null;
    const U = rolls.get(s.id) || {};
    const det = x => ((x.detail || {}).terms || []).map(t => `${t.dice}: ${t.rolls.join(', ')}`).join(' · ');
    return el('section', { class: 'd-section sp-roll' }, el('h2', {}, 'Roll'),
      el('div', { class: 'sp-rollbtns' }, ...rs.map(r => el('button', { type: 'button', class: 'btn small sp-die', disabled: !!U.busy, onclick: () => doRoll(s, r) },
        el('span', { class: 'sp-die-i', 'aria-hidden': 'true', html: '<svg viewBox="0 0 16 16"><path d="M8 1.5l5.6 3.2v6.6L8 14.5l-5.6-3.2V4.7z M8 1.5v6.6M2.4 4.7L8 8.1l5.6-3.4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>' }),
        r.expr + (r.label ? ` ${r.label}` : '')))),
      U.busy ? el('p', { class: 'bs-fine' }, 'Rolling…') : null,
      U.msg ? el('p', { class: 'notes-msg' }, U.msg) : null,
      U.last ? el('div', { class: 'dc-last', role: 'status', 'aria-live': 'polite', 'data-roll': String(U.last.id) },
        el('span', { class: 'n' }, String(U.last.total)),
        el('span', { class: 't' }, el('strong', {}, U.last.what), el('span', { class: 'bs-fine' }, det(U.last)), el('span', { class: 'bs-fine sp-where' }, U.last.where))) : null,
      el('p', { class: 'd-note sp-rollnote' }, 'Statuses on your sheet (Freeze, Exhaustion) aren’t applied here; roll from Play mode when they matter.'));
  }

  /* ---------------- game terms explained ----------------
     Each term quotes the rules where they define it, so the tooltip always says what the handbook says. */
  const ST_FORMS = {
    stun: [/\bstun(?:ned|s)?\b/i], staggered: [/\bstaggered\b/i], paralysis: [/\bparaly(?:sis|sed|ses)\b/i], bleed: [/\bBleed(?:ing)?\b/],
    burn: [/\bBurn(?:ing)?\b/], poisoned: [/\bpoisoned\b/i], confusion: [/\bconfus(?:ed|ion)\b/i], fear: [/\bFear\b(?! Stacks?)/, /\bfrightened\b/i],
    toxic: [/\bToxic\b/], freeze: [/\bfreez(?:e|es)\b/i, /\bfrozen\b/i], charm: [/\bcharm(?:ed|s)?\b/i], exhaustion: [/\bexhaustion\b(?! Stacks?)/i],
    disease: [/\bdisease\b/i], madness: [/\bmadness\b/i], wither: [/\bWither\b/], corrode: [/\bcorrode\b/i], sleep: [/\basleep\b/i, /\bSleep\b/],
    blinded: [/\bblind(?:ed)?\b(?! spot)/i, /\bdazzled\b/i, /\bdeafened\b/i], prone: [/\bprone\b/i], knockback: [/\bknock(?:ed)?[ -]?back\b/i, /\bknockback\b/i],
    restrained: [/\brestrained\b/i, /\bgrabbed\b/i, /\bentangled\b/i],
  };
  // where each term is defined: a rules page, a class, a subclass group's shared benefits, or one subclass.
  // `scope` keeps a term to the pages of those groups or subclasses (and their spells), for words that mean
  // something else elsewhere ("stance" is a Light and Dark mage's Light or Dark, but a Monk has Stances too).
  // `any` finds the defining line anywhere in classes and subclasses.
  const GLOSS = [
    // school and class mechanics
    { t: 'Kindled', re: [/\bKindled\b/, /\bcatches light\b/], at: { any: '**Kindled.**' }, scope: ['Mage (Fire)'] },
    { t: 'Water Barrier', re: [/\bWater Barrier\b/], at: { any: '**Water Barrier.**' }, scope: ['Mage (Water)'] },
    { t: 'Bulwark', re: [/\bBulwark\b/], at: { any: '**Bulwark.**' }, scope: ['Mage (Earth)'] },
    { t: 'Slip Away', re: [/\bSlip Away\b/], at: { any: '**Slip Away.**' }, scope: ['Mage (Air)'] },
    { t: 'Foothold', re: [/\bFoothold\b/], at: { group: 'Mage (Mind)', find: '**Foothold.**' } },
    { t: 'Light and Dark', re: [/\bstances?\b/i, /\b(?:[Ii]n|enter|into|stand in) (?:Light|Dark)\b/], at: { group: 'Mage (Light and Dark)', find: '**Dusk and Dawn.**' }, scope: ['Mage (Light and Dark)'] },
    { t: 'Threads of Life', re: [/\bThreads of Life\b/], at: { group: 'Mage (Natural)', find: '**Threads of Life.**' } },
    { t: 'Essence', re: [/\bEssence\b/], at: { group: 'Mage (Creation and Destruction)', find: 'The Balance Must Hold' } },
    { t: 'Seven Colours', re: [/\bSeven Colours\b/], at: { sub: ['Mage (Light and Dark)', 'Spectrum'], find: 'Feat — Seven Colours', next: true } },
    { t: 'Pressure', re: [/\bPressure\b(?! Points)/], at: { sub: ['Mage (Water)', 'The Deep'], find: 'Feat — Pressure', next: true } },
    { t: 'Strain', re: [/\bStrain\b/], at: { group: 'Enhancer', find: 'takes a Strain' } },
    { t: 'Plenty Stacks', re: [/\bPlenty Stacks?\b/], at: { group: 'Warlock (Celestial)', find: '**Bountiful Cycle.**' } },
    { t: 'Resolve Stacks', re: [/\bResolve Stacks?\b/, /\bUnbroken\b/], at: { group: 'Warlock (Celestial)', find: '**Resolve Engine.**' } },
    { t: 'Fear Stacks', re: [/\bFear Stacks?\b/, /\bBroken\b(?! Chains| Cover)/], at: { group: 'Warlock (Demonic)', find: '**Dread Engine.**' }, scope: ['Warlock (Demonic)'] },
    { t: 'Exhaustion Stacks', re: [/\bExhaustion Stacks?\b/], at: { group: 'Warlock (Demonic)', find: '**Withering Cycle.**' } },
    { t: 'Wretch', re: [/\bWretch(?:es)?\b/], at: { group: 'Warlock (Demonic)', find: '**Grave Surge.**' } },
    { t: 'Soul Shards', re: [/\bSoul Shards?\b/], at: { group: 'Warlock (Demonic)', find: '**Soul Shards.**' } },
    { t: 'Wisp', re: [/\bWisps?\b/], at: { group: 'Warlock (Celestial)', find: '**Lantern Rite.**' }, scope: ['Warlock (Celestial)'] },
    { t: 'Chain Link', re: [/\bChain Links?\b/], at: { group: 'Warlock (Celestial)', find: '**Broken Chains.**' } },
    { t: 'Rung', re: [/\bRungs?\b/], at: { group: 'Warlock (Celestial)', find: 'You hold a Rung' } },
    { t: 'Truce mark', re: [/\bTruce marks?\b/], at: { any: 'applies a Truce mark. You may roll' } },
    { t: 'Foresight', re: [/\bForesight\b/], at: { cls: 'Seer', find: '### Foresight', next: true } },
    { t: 'Seasons', re: [/\bSeasons?\b/], at: { group: 'Druid', find: 'You stand in one of two Seasons' }, scope: ['Druid'] },
    { t: 'Council', re: [/\bCouncil\b/], at: { group: 'Shaman', find: 'You hold a Council' }, scope: ['Shaman'] },
    { t: 'Rites', re: [/\bRites?\b/], at: { cls: 'Hemomancer', find: 'Their Rites cost HP' }, scope: ['Hemomancer'] },
    { t: 'Parry', re: [/\bParry\b/, /\bparr(?:y|ies|ied)\b/], at: { group: 'Wardancer', find: '**Parry.**' }, scope: ['Wardancer'] },
    { t: 'Challenge', re: [/\bchalleng(?:e|ed|es)\b/i], at: { group: 'Duelist', find: '**Challenge.**' }, scope: ['Duelist'] },
    { t: 'Dueling Bonus', re: [/\bDueling Bonus\b/], at: { group: 'Duelist', find: '**Dueling Bonus.**' } },
    { t: 'Channel Divinity', re: [/\bChannel Divinity\b/], at: { group: 'Paladin', find: '**Channel Divinity.**' } },
    { t: 'Stances', re: [/\bStances?\b/], at: { group: 'Monk', find: '**Stances.**' }, scope: ['Monk'] },
    { t: 'Clean Shot', re: [/\bClean Shot\b/], at: { group: 'Ranger', find: '**Clean Shot.**' }, scope: ['Ranger'] },
    { t: 'Clean Shot', re: [/\bClean Shot\b/], at: { group: 'Marksman', find: '**Clean Shot.**' }, scope: ['Marksman'] },
    { t: 'Greater Hail of Arrows', re: [/\bGreater Hail of Arrows\b/], at: { group: 'Ranger', find: '**Greater Hail of Arrows.**' } },
    { t: 'Pin stacks', re: [/\bPin stacks?\b/i, /\bPinned\b/], at: { any: '**Pinned.**' }, scope: ['Deluge'] },
    { t: 'Tells', re: [/\bTells?\b/], at: { any: 'grants a Tell' }, scope: ['Nemesis'] },
    { t: 'Beats', re: [/\bBeats?\b/], at: { any: 'adds a Beat' }, scope: ['Endless Dance'] },
    { t: 'Ledger', re: [/\bLedger\b/], at: { any: 'You carry a Ledger' } },
    { t: 'Unstable', re: [/\bUnstable\b/], at: { any: 'it becomes **Unstable**' } },
    { t: 'Cycle', re: [/\bCycle\b/], at: { any: '**Cycle.** At the start of each of your turns' }, scope: ['Way of the Storm'] },
    { t: 'Confluence', re: [/\bConfluence\b/], at: { any: '**Confluence.**' } },
    { t: 'Held', re: [/\bHeld\b/], at: { any: '**Held.** You may forgo' }, scope: ['Reprisal'] },
    { t: 'Berserk', re: [/\bberserk(?:s|ing|ed)?\b/i], at: { cls: 'Berserker', find: 'Once the berserker is below 50% hp' }, scope: ['Berserker'] },
    { t: 'Inscribe', re: [/\bInscribe[sd]?\b/], at: { group: 'Runesmith', find: '**Inscribe.**' }, scope: ['Runesmith'] },
    // the core rules
    { t: 'Hard control', re: [/\bhard[- ]control/i], at: { statusRules: true } },
    { t: 'Advantage and disadvantage', re: [/\b(?:dis)?advantage\b/i], at: { adv: 'How rolls work', find: '**Advantage** and **disadvantage**' } },
    { t: 'Improving a stat', re: [/\bimprov(?:e|es|ed|ing) (?:\w+ |one |two |a )?stats? by \d\b/i, /\bworsen(?:s|ed)? (?:\w+ |one |two |a )?stats? by \d\b/i], at: { adv: 'How rolls work', find: '**Improve a stat by 1**' } },
    { t: '+X and −X', re: [/[+−-]\d+ (?:to|on) (?:its |their |your |all |the |his |her )?(?:next )?(?:rolls?|attacks?|saves?|dodge|defence|checks?)\b/i], at: { adv: 'How rolls work', find: '**+X to a roll**' } },
    { t: 'Min hit', re: [/\bMin hit\b/i], at: { adv: 'Attacks and armour', find: '**Min hit**' } },
    { t: 'Defence', re: [/\bDefence\b/i], at: { adv: 'Attacks and armour', find: '**Defence** comes' } },
    { t: 'Temp HP', re: [/\btemp(?:orary)? HP\b/i], at: { adv: 'Attacks and armour', find: '**Temp HP:**' } },
    { t: 'Save', re: [/\b(?:STR|DEX|INT|WIS|PER|CHA|strength|dexterity|intelligence|wisdom|perception|charisma) saves?\b/i, /\bsaves?\b(?= against| at | to resist)/i], at: { adv: 'Keywords', find: '**Save:**' } },
    { t: 'Stats', re: [/\b(?:STR|DEX|INT|WIS|PER|CHA)\b/], at: { adv: 'Keywords', find: '**Stats:**' } },
    { t: 'Combat stats', re: [/\b(?:Dodge|Disengage)\b/, /\bCasting (?:rolls?|stat)\b/, /\b(?:to|on|for) dodge\b/i, /\bdodge rolls?\b/i], at: { adv: 'Keywords', find: '**Combat stats:**' } },
    { t: 'Reaction', re: [/\breactions?\b/i], at: { adv: 'Keywords', find: '**Reaction:**' } },
    { t: 'Per rest', re: [/\bper (?:short |long )?rest\b/i, /\bper (?:day|session|arc|combat|fight)\b/i, /\b\d+\/(?:day|rest|long rest)\b/i], at: { adv: 'Keywords', find: '**Per rest:**' } },
    { t: 'Arc', re: [/\b(?:story )?Arcs?\b/], at: { adv: 'Keywords', find: '**Arc:**' } },
    { t: 'I.M.P.', re: [/\bI\.M\.P\.?/], at: { adv: 'Keywords', find: '**I.M.P.' } },
    { t: 'Renown', re: [/\bRenown\b/], at: { adv: 'Renown', find: 'Renown is your standing' } },
  ];
  // class traits ("### Hail of Arrows" in a class) are terms too, wherever they're named
  const TRAIT_SKIP = new Set(['Creation', 'Core Summoner Rules', 'Guide']);
  // anything else listed under the core rules' Keywords becomes a term automatically, so a definition added
  // there ("- **Bonus action:** …") is explained across the site without touching this file
  // other ways the rules write the same Keywords entry
  const CORE_ALIAS = {
    'AoE': [/\barea of effect\b/i], 'Resistance': [/\bresist(?:ance|ances|ant)\b/i], 'Immunity': [/\bimmun(?:e|ity|ities)\b/i],
    'Crit': [/\bcrit(?:s|ical|ically|ted)?\b/i], 'Invisible': [/\binvisib(?:le|ility)\b/i], 'Concentration': [/\bconcentrat(?:e|es|ing|ion)\b/i],
    'Hidden': [/\b(?:is|are|be|being|become|becomes|while|stay|stays|remain|remains|from|as) hidden\b/i, /\bhid(?:es|ing)\b/i, /\bhide\b/i], 'Bonus action': [/\bbonus actions?\b/i],
    'Check': [/\b(?:STR|DEX|INT|WIS|PER|CHA|strength|dexterity|intelligence|wisdom|perception|charisma) checks?\b/i],
    'Action': [/\b(?:attack|dash|disengage|dodge|help|hide) actions?\b/i, /\b(?:as an|uses? (?:your|an|its|their)|takes? (?:an|your|their|its)) action\b/i],
    'Round': [/\b(?:per|each|every|once a|this|next|that) round\b/i],
    'Speed': [/\b(?:your|its|their|half (?:your|its|their)|double (?:your|its|their)) speed\b/i],
    'Feet and metres': [/\b\d+\s?m\b(?![\w'’])/],
    'Down': [/\b(?:drops?|dropped|falls?|fell|reduced|goes|go) to 0 (?:HP|hp|hit points)\b/i, /\bat 0 (?:HP|hp|hit points)\b/i],
    'Stacks': [/\bstacks?\b/i],
    'Damage out': [/\bdamage in\b(?=[ ,.]+(?:is|are|halved|doubled|tripled|quartered)\b|[.,])/i],
    'Auto-pass': [/\bauto[- ]?(?:pass|fail|crit)(?:es|s)?\b/i],
    'Hit die': [/\bhit dice\b/i],
    'Opportunity attack': [/\battacks? of opportunity\b/i],
    'Darksight': [/\bdark ?sight\b/i],
  };
  // entries whose plain name is too common a word on its own: only the forms above count
  const CORE_ONLY_ALIAS = new Set(['Hidden', 'Check', 'Action', 'Round', 'Speed', 'Feet and metres', 'Down', 'Stacks', 'Next to']);
  const CORE_DONE = new Set(['Stats', 'Combat stats', 'Save', 'Reaction', 'Per rest', 'Arc', 'I.M.P. (Innate Magical Potential)']);
  let TERMS = null;
  const cleanQuote = s => plain(s).replace(/^Feat — [^.]+\.\s*/, '').trim();
  function quoteFrom(body, find, next) {
    const lines = String(body || '').split('\n');
    const k = lines.findIndex(l => l.includes(find));
    if (k < 0) return '';
    if (!next) return cleanQuote(lines[k]);
    const out = [];
    for (let j = k + 1; j < lines.length; j++) { if (!lines[j].trim()) { if (out.length) break; continue; } if (/^#/.test(lines[j])) break; out.push(lines[j]); }
    return cleanQuote(out.join(' '));
  }
  function buildTerms() {
    const list = [];
    const groupBy = t => DB.subGroups.find(g => g.title === t);
    for (const g of GLOSS) {
      const a = g.at; let quote = '', from = '', open = null;
      if (a.adv) {
        const it = DB.items.find(i => i.type === 'adv' && i.chapter === 'Core rules' && i.name === a.adv);
        if (it) { quote = quoteFrom(it.body, a.find, a.next); from = `Core rules · ${a.adv}`; open = it.id; }
      } else if (a.group) {
        const gr = groupBy(a.group);
        if (gr) { quote = quoteFrom(gr.intro, a.find, a.next); from = `${gr.title}: shared by every subclass`; open = gr.items[0] && gr.items[0].id; }
        if (!quote && gr) for (const s of gr.items) { quote = quoteFrom(s.body, a.find, a.next); if (quote) { from = `${gr.title} – ${s.name}`; open = s.id; break; } }
      } else if (a.sub) {
        const gr = groupBy(a.sub[0]); const s = gr && gr.items.find(x => x.name === a.sub[1]);
        if (s) { quote = quoteFrom(s.body, a.find, a.next); from = `${gr.title} – ${s.name}`; open = s.id; }
      } else if (a.cls) {
        const c = DB.items.find(i => i.type === 'class' && i.name === a.cls);
        if (c) { quote = quoteFrom(c.body, a.find, a.next); from = `Class: ${c.name}`; open = c.id; }
      } else if (a.any) {
        for (const gr of DB.subGroups) {
          quote = quoteFrom(gr.intro, a.any, a.next);
          if (quote) { from = `${gr.title}: shared by every subclass`; open = gr.items[0] && gr.items[0].id; break; }
          const s = gr.items.find(x => String(x.body || '').includes(a.any));
          if (s) { quote = quoteFrom(s.body, a.any, a.next); from = `${gr.title} – ${s.name}`; open = s.id; break; }
        }
        if (!quote) { const c = DB.items.find(i => i.type === 'class' && String(i.body || '').includes(a.any)); if (c) { quote = quoteFrom(c.body, a.any, a.next); from = `Class: ${c.name}`; open = c.id; } }
      } else if (a.statusRules) {
        const S = H.statuses && H.statuses();
        const m = S && S.rules && S.rules.match(/\*Hard control\*[^.]*\.[^.]*\./);
        if (m) { quote = plain(m[0]); from = 'Core rules · Status effects'; open = 'adv/core-rules/status-effects'; }
      }
      if (quote) list.push({ t: g.t, re: g.re, quote, from, open, scope: g.scope || null });
    }
    const named = new Set(list.map(x => x.t));
    for (const c of DB.items.filter(i => i.type === 'class')) {
      for (const m of String(c.body || '').matchAll(/^### (.+)$/gm)) {
        const name = m[1].trim();
        if (TRAIT_SKIP.has(name) || named.has(name) || /[—:]/.test(name)) continue;
        const quote = quoteFrom(c.body, m[0], true);
        if (!quote) continue;
        named.add(name);
        list.push({ t: name, re: [new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`)], quote, from: `Class: ${c.name} (class trait)`, open: c.id });
      }
    }
    const terms = DB.items.find(i => i.type === 'adv' && i.chapter === 'Core rules' && i.name === 'Keywords');
    for (const m of String((terms && terms.body) || '').matchAll(/^\s*- \*\*([^*]+?):?\*\*:?\s*(.+)$/gm)) {
      const name = m[1].replace(/:$/, '').trim();
      if (CORE_DONE.has(name) || named.has(name)) continue;
      named.add(name);
      const word = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[- ]');
      list.push({ t: name, re: [...(CORE_ONLY_ALIAS.has(name) ? [] : [new RegExp(`\\b${word}(?:s|es)?\\b`, 'i')]), ...(CORE_ALIAS[name] || [])], quote: plain(m[2]), from: 'Core rules · Keywords', open: terms.id });
    }
    const S = H.statuses && H.statuses();
    for (const s of (S && S.statuses) || []) {
      const forms = ST_FORMS[s.id]; if (!forms) continue;
      const bits = [s.effect.replace(/\.$/, '') + '.', s.max && s.max !== 'None' ? `Most: ${s.max}.` : '', s.ends && s.ends !== 'Not set' ? `Ends: ${s.ends.replace(/\.$/, '')}.` : ''];
      list.push({ t: s.name, re: forms, quote: bits.filter(Boolean).join(' '), from: 'Core rules · Status effects', open: 'adv/core-rules/status-effects', status: s.id });
    }
    return list;
  }
  const SKIP = 'a, button, strong, h1, h2, h3, h4, .gl-term, .linkbtn, .card-name, .nm, .sp-die, code, abbr';
  function linkTerms(node, scope) {
    if (!TERMS) TERMS = buildTerms();
    if (!TERMS.length || node.dataset.gl) return;
    const usable = TERMS.filter(T => !T.scope || T.scope.some(x => scope.has(x)));
    node.dataset.gl = '1';
    const used = new Set();
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.nodeValue.trim().length > 2 && !(n.parentElement && n.parentElement.closest(SKIP))) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
    const texts = []; while (walker.nextNode()) texts.push(walker.currentNode);
    for (const tn of texts) {
      let text = tn.nodeValue, frag = null, pos = 0;
      for (;;) {
        let best = null;
        for (const T of usable) {
          if (used.has(T.t)) continue;
          for (const re of T.re) {
            const m = re.exec(text.slice(pos));
            if (m && (!best || m.index < best.i || (m.index === best.i && m[0].length > best.m.length))) best = { i: m.index, m: m[0], T };
          }
        }
        if (!best) break;
        frag = frag || document.createDocumentFragment();
        frag.append(text.slice(pos, pos + best.i));
        frag.append(termEl(best.m, best.T));
        used.add(best.T.t);
        pos += best.i + best.m.length;
      }
      if (frag) { frag.append(text.slice(pos)); tn.replaceWith(frag); }
    }
    linkSpells(node, scope);
  }
  // a spell named as a spell ("can cast Clone", "a Light spell") shows its card; a bare name is often a feat or a god's title too, so it's left alone
  let SPELLS = null;
  function spellIndex() {
    if (SPELLS) return SPELLS;
    const by = new Map();
    for (const i of DB.items) if (i.type === 'spell') { const k = i.name; if (!by.has(k)) by.set(k, []); by.get(k).push(i); }
    const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const alt = [...by.keys()].sort((a, b) => b.length - a.length).map(esc).join('|');
    const re = alt ? new RegExp(`(\\b(?:[Cc]ast(?:s|ing)?|[Ll]earns?|[Kk]nows?)\\s+(?:the\\s+)?(?:spell\\s+)?)(${alt})(?![\\w’'-])|(?<![\\w’'-])(${alt})(?=\\s+(?:spell|cantrip)s?\\b)`, 'g') : null;
    return (SPELLS = { by, re });
  }
  function spellTerm(name, scope) {
    const list = spellIndex().by.get(name) || [];
    const i = list.find(x => x.sources.some(t => { const r = DB.sourceIndex.get(t); return r && r.group && scope.has(r.group.title); })) || list[0];
    if (!i) return null;
    const bits = [i.dice ? `${i.dice}.` : '', i.desc, i.conc ? 'Concentration.' : ''].filter(Boolean).join(' ');
    return { t: i.name, quote: bits, from: `${i.school} · Tier ${i.tier}`, open: i.id };
  }
  function linkSpells(node, scope) {
    const { re } = spellIndex(); if (!re) return;
    const it = state.sel && DB.byId.get(state.sel);
    const own = it && it.type === 'spell' ? it.name : null;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.nodeValue.trim().length > 3 && !(n.parentElement && n.parentElement.closest(SKIP))) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
    const texts = []; while (walker.nextNode()) texts.push(walker.currentNode);
    const used = new Set();
    // the big pattern of every spell name only runs on text that could name a spell
    const maybe = /\b(?:cast(?:s|ing)?|learns?|knows?|spells?|cantrips?)\b/i;
    for (const tn of texts) {
      const text = tn.nodeValue; let frag = null, pos = 0, m;
      if (!maybe.test(text)) continue;
      re.lastIndex = 0;
      while ((m = re.exec(text))) {
        const name = m[2] || m[3], at = m.index + (m[1] ? m[1].length : 0);
        if (name === own || used.has(name)) continue;
        // on a Light and Dark page "a Light spell" means one of its own Light spells, not the spell called Light
        if (!/\s/.test(name) && [...scope].some(x => new RegExp(`\\b${name}\\b`).test(x))) continue;
        const T = spellTerm(name, scope); if (!T) continue;
        frag = frag || document.createDocumentFragment();
        frag.append(text.slice(pos, at), termEl(name, T));
        used.add(name); pos = at + name.length;
      }
      if (frag) { frag.append(text.slice(pos)); tn.replaceWith(frag); }
    }
  }
  function termEl(txt, T) {
    const s = el('span', { class: 'gl-term', tabindex: '0', role: 'button', 'aria-label': `${txt}: what this means`, 'data-st': T.status || null }, txt);
    s._term = T;
    return s;
  }
  // one popover for the whole page: hover or focus shows it, a tap or click pins it, Escape or a tap elsewhere closes it
  let pop = null, popFor = null, pinned = false, hideT = 0, showT = 0;
  function popEl() {
    if (pop) return pop;
    pop = el('div', { class: 'gl-pop', role: 'tooltip', id: 'gl-pop', hidden: true });
    pop.addEventListener('mouseenter', () => clearTimeout(hideT));
    pop.addEventListener('mouseleave', () => { if (!pinned) hideSoon(); });
    document.body.append(pop);
    return pop;
  }
  function show(anchor) {
    const T = anchor._term; if (!T) return;
    const p = popEl();
    clearTimeout(hideT);
    if (popFor && popFor !== anchor) popFor.removeAttribute('aria-describedby');
    popFor = anchor;
    p.replaceChildren(
      el('span', { class: 'gl-k' }, T.t),
      el('span', { class: 'gl-q' }, T.quote),
      T.open && DB.byId.has(T.open) ? el('button', { type: 'button', class: 'gl-from', onclick: e => { e.stopPropagation(); hide(); const it = DB.byId.get(T.open); go({ tab: it.type, sel: it.id, q: '', cmp: '' }, true); } }, `From ${T.from} →`) : el('span', { class: 'gl-from' }, T.from));
    p.hidden = false;
    anchor.setAttribute('aria-describedby', 'gl-pop');
    place();
  }
  // keep the popover beside its term (the page may scroll under it); close it once the term has gone off screen
  function place() {
    const p = pop, anchor = popFor; if (!p || !anchor) return;
    if (!anchor.isConnected) { hide(); return; }
    const r = anchor.getBoundingClientRect(), w = Math.min(340, innerWidth - 24);
    if (r.bottom < 0 || r.top > innerHeight) { hide(); return; }
    p.style.width = w + 'px';
    const left = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2));
    p.style.left = left + 'px';
    const h = p.offsetHeight;
    const below = r.bottom + 8 + h < innerHeight || r.top - 8 - h < 0;
    p.style.top = (below ? r.bottom + 8 : r.top - 8 - h) + 'px';
    p.classList.toggle('above', !below);
  }
  function hide() { clearTimeout(hideT); clearTimeout(showT); pinned = false; if (popFor) popFor.removeAttribute('aria-describedby'); popFor = null; if (pop) pop.hidden = true; }
  const hideSoon = () => { clearTimeout(hideT); hideT = setTimeout(hide, 160); };
  let wired = false, refocus = false;
  function wire() {
    if (wired) return; wired = true;
    const termOf = e => e.target && e.target.closest && e.target.closest('.gl-term');
    document.addEventListener('mouseover', e => { const t = termOf(e); if (!t || pinned) return; clearTimeout(hideT); clearTimeout(showT); showT = setTimeout(() => show(t), 120); });
    document.addEventListener('mouseout', e => { const t = termOf(e); if (t && !pinned) { clearTimeout(showT); hideSoon(); } });
    document.addEventListener('focusin', e => { const t = termOf(e); if (t && !refocus) show(t); });
    document.addEventListener('focusout', e => { const t = termOf(e); if (t && !pinned) hideSoon(); });
    document.addEventListener('click', e => {
      const t = termOf(e);
      if (t) { e.preventDefault(); e.stopPropagation(); if (pinned && popFor === t) { hide(); return; } show(t); pinned = true; return; }
      if (pop && !pop.hidden && !(e.target.closest && e.target.closest('.gl-pop'))) hide();
    }, true);
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && pop && !pop.hidden) { e.stopPropagation(); const f = popFor; hide(); if (f) { refocus = true; f.focus(); refocus = false; } }
      const t = termOf(e); if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); show(t); pinned = true; }
    }, true);
    let raf = 0;
    const follow = () => { if (!pop || pop.hidden || raf) return; raf = requestAnimationFrame(() => { raf = 0; place(); }); };
    document.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
  }
  // the groups and subclasses whose own words this page shows, for scoped terms
  function pageScope() {
    const s = new Set();
    const addTag = tag => { const r = DB.sourceIndex.get(tag); if (r && r.group) s.add(r.group.title); if (r && r.subId) { const x = DB.byId.get(r.subId); if (x) s.add(x.name); } };
    const it = state.sel && DB.byId.get(state.sel);
    if (state.tab === 'spell' && state.cmp && state.school) candidates(state.school).forEach(c => { s.add(c.group.title); s.add(c.name); });
    else if (it && it.type === 'subclass') { s.add(it.group.title); s.add(it.name); }
    else if (it && it.type === 'spell') it.sources.forEach(addTag);
    else if (it && it.type === 'class') DB.subGroups.filter(g => g.className === it.name).forEach(g => { s.add(g.title); g.items.forEach(x => s.add(x.name)); });
    return s;
  }
  function decorate() {
    wire(); watch();
    if (popFor && !popFor.isConnected) hide();
    const scope = pageScope();
    document.querySelectorAll(DECOR).forEach(n => linkTerms(n, scope));
  }
  // rules text anywhere on the site: book pages, character sheets, the Play quick reference and crafting notes
  const DECOR = ['#detail .prose p', '#detail .prose li', '#detail .prose td', '#detail .spell-row .ds', '#detail .shared .prose p',
    '#results .cmp-ds', '#results .cmp-feat-t', '#results .cmp-intro',
    '.cc-item .prose p', '.cc-item .prose li', '.cc-what .prose p', '.cc-what .prose li', '.qr-row', '.cf-notes p', '.cf-hint', '.cf-note'].join(', ');
  // sheets, Play and crafting draw themselves after the page does, so new rules text is picked up as it appears
  let obs = null, obsT = 0;
  function watch() {
    if (obs || typeof MutationObserver === 'undefined') return;
    obs = new MutationObserver(recs => {
      if (!recs.some(r => [...r.addedNodes].some(n => n.nodeType === 1 && !(n.classList && n.classList.contains('gl-term'))))) return;
      clearTimeout(obsT); obsT = setTimeout(decorate, 150);
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  /* ---------------- comparing a school's subclasses ---------------- */
  // the subclasses whose own spells are in this school (not the ones that only share a spell into it)
  function candidates(school) {
    const own = t => { const m = t.match(/\(([^)]+)\)/); return !m || `${m[1]} Magic` === school || !DB.schools.includes(`${m[1]} Magic`); };
    const tags = new Set();
    for (const i of DB.items) if (i.type === 'spell' && H.inSchool(i, school)) for (const t of i.sources) if (own(t)) tags.add(t);
    const out = [];
    for (const t of tags) { const ref = DB.sourceIndex.get(t); if (ref && ref.subId) { const s = DB.byId.get(ref.subId); if (s && !out.includes(s)) out.push(s); } }
    return out.sort((a, b) => a.order - b.order);
  }
  function featOf(s) {
    const m = String(s.body || '').match(/\*\*Feat — ([^*]+?)\.?\*\*\s*\n([\s\S]*?)(?:\n\s*\n|$)/);
    if (m) return { name: m[1].trim(), text: plain(m[2]) };
    const bullets = [...String(s.body || '').matchAll(/^\s*- \*\*([^*]+?)\.?\*\*\s*(.*)$/gm)].slice(0, 3);
    if (bullets.length) return { name: '', list: bullets.map(b => ({ name: b[1], text: plain(b[2]) })) };
    return null;
  }
  const introOf = s => { const p = String(s.body || '').split(/\n\s*\n/).map(x => x.trim()).find(x => x && !/^(\*\*|-|#|\|)/.test(x)); return p ? plain(p) : ''; };
  function compareView(meta) {
    const school = state.school;
    const cands = school ? candidates(school) : [];
    const back = el('button', { type: 'button', class: 'mini cmp-back', onclick: () => go({ cmp: '' }, true) }, '← Back to the spell list');
    if (!school || cands.length < 2) {
      meta.textContent = '';
      return el('div', { class: 'cmp' }, back, el('div', { class: 'empty' }, el('strong', {}, 'Nothing to compare'), school ? `${school} has fewer than two subclasses with their own spells.` : 'Choose a school of magic first.'));
    }
    let ids = state.cmp === '1' ? [] : state.cmp.split(',').filter(id => cands.some(c => c.id === id));
    if (!ids.length) ids = cands.slice(0, 2).map(c => c.id);
    const picked = ids.map(id => cands.find(c => c.id === id));
    const groups = new Set(cands.map(c => c.group.title));
    const nameOf = c => groups.size > 1 ? `${c.name} (${c.group.title.replace(/^.*\(|\)$/g, '')})` : c.name;
    const toggle = id => {
      let next = ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id];
      if (next.length > 3) next = next.slice(next.length - 3);
      go({ cmp: next.join(',') || '1' }, false);
    };
    meta.textContent = `Comparing ${picked.length} ${school} subclasses. Pick up to three; the tier and type filters narrow it.`;
    // the tier and type filters above narrow the comparison too
    const spellsOf = c => DB.items.filter(i => i.type === 'spell' && i.sources.includes(c.spellsTag));
    const shown = c => spellsOf(c).filter(s => (!state.tier || s.tier === state.tier) && (!state.kind || kinds(s).has(state.kind)));
    const tiers = [...new Set(picked.flatMap(c => shown(c).map(s => s.tier)))].sort((a, b) => a - b);
    const cols = picked.length;
    const cell = (kids, cls) => el('div', { class: 'cmp-cell' + (cls ? ' ' + cls : '') }, ...kids);
    const grid = el('div', { class: 'cmp-grid sch', style: `${H.schoolStyle(school)};--cols:${cols}` });
    grid.append(...picked.map(c => cell([
      el('button', { type: 'button', class: 'cmp-name', onclick: () => go({ tab: 'subclass', sel: c.id, cmp: '', q: '' }, true) }, H.sigil(school, 'sm'), el('span', {}, nameOf(c))),
      el('span', { class: 'bs-fine' }, `${spellsOf(c).length} spells`)], 'cmp-head')));
    grid.append(...picked.map(c => {
      const f = featOf(c), intro = introOf(c);
      return cell([
        intro ? el('p', { class: 'cmp-intro' }, intro) : null,
        f && f.name ? el('div', { class: 'cmp-feat' }, el('span', { class: 'cmp-k' }, `Feat — ${f.name}`), el('p', { class: 'cmp-feat-t' }, f.text)) : null,
        f && f.list ? el('div', { class: 'cmp-feat' }, ...f.list.map(b => el('p', { class: 'cmp-feat-t' }, el('strong', {}, b.name + '. '), b.text))) : null,
      ], 'cmp-about');
    }));
    for (const t of tiers) {
      grid.append(el('div', { class: 'cmp-tier' }, el('span', {}, `Tier ${t}`)));
      grid.append(...picked.map(c => {
        const ss = shown(c).filter(s => s.tier === t);
        return cell(ss.length ? ss.map(s => el('div', { class: 'cmp-sp' + (s.tier === 6 ? ' t6' : '') },
          el('button', { type: 'button', class: 'cmp-spn', onclick: () => go({ sel: s.id, cmp: '' }, true) }, s.name),
          s.dice ? el('span', { class: 'dice' }, s.dice) : null, seal(s),
          el('p', { class: 'cmp-ds' }, s.desc))) : [el('p', { class: 'bs-fine' }, '—')]);
      }));
    }
    if (!tiers.length) grid.append(el('p', { class: 'cmp-none' }, 'None of these subclasses has a spell that matches the filters above.'));
    return el('div', { class: 'cmp' },
      el('div', { class: 'cmp-top' }, back, el('h2', { class: 'cmp-h' }, `Compare ${school.replace(/ Magic$/, '')} subclasses`)),
      el('div', { class: 'chip-row cmp-pick', role: 'group', 'aria-label': 'Subclasses to compare' }, ...cands.map(c => el('button', {
        type: 'button', class: 'chip' + (ids.includes(c.id) ? ' on' : ''), 'aria-pressed': String(ids.includes(c.id)), onclick: () => toggle(c.id) }, nameOf(c)))),
      el('div', { class: 'cmp-scroll' }, grid));
  }

  /* ---------------- marginalia: each school's motif down the edges of its pages ---------------- */
  // 24 × 72 tiles, drawn in strokes; they repeat down the page in the school's colour
  const MOTIF = {
    'Air Magic': 'M6 10c4-4 12-4 12 2s-8 6-8 1 6-3 6 0M4 28h10M8 33h12M6 50c4-4 12-4 12 2s-8 6-8 1 6-3 6 0M4 66h10',
    'Angelic Magic': 'M12 6c-6 8-6 18 0 26 6-8 6-18 0-26zM12 8v26M12 15l-3.5-2.5M12 21l3.5-2.5M12 27l-3.5-2.5M10 50a2 2 0 1 0 4 0a2 2 0 1 0-4 0M8 58c2.5 1.5 5.5 1.5 8 0',
    'Augury Magic': 'M3 18s4-6 9-6 9 6 9 6-4 6-9 6-9-6-9-6zM10 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0M12 42l1 3 3 1-3 1-1 3-1-3-3-1 3-1zM6 60l.6 1.4L8 62l-1.4.6L6 64l-.6-1.4L4 62l1.4-.6z',
    'Blood Magic (Rites)': 'M12 0v12M12 32v20M12 12c2.5 4 4 6 4 8.5a4 4 0 0 1-8 0c0-2.5 1.5-4.5 4-8.5zM12 52c2 3 3 4.5 3 6.5a3 3 0 0 1-6 0c0-2 1-3.5 3-6.5zM12 65v7',
    'Creation and Destruction Magic': 'M12 5v4M12 9l-6 19M12 9l6 19M8.5 21h7M10.5 7a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M6 40h12v6H6zM12 46v20',
    'Dawn Magic': 'M3 26h18M6 26a6 6 0 0 1 12 0M12 13v4M5.5 17.5l2 2M18.5 17.5l-2 2M12 49v8M8 53h8M9.2 50.2l5.6 5.6M14.8 50.2l-5.6 5.6',
    'Dusk Magic': 'M14 8a7 7 0 1 0 4.5 12.5A6 6 0 0 1 14 8zM8 44l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8zM16 58l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z',
    'Earth Magic': 'M2 30l6-11 4 6 3-4 6 9zM8 19l2 3M5 50a3 2 0 1 0 6 0a3 2 0 1 0-6 0M12 56a3 2 0 1 0 6 0a3 2 0 1 0-6 0M5 62a3 2 0 1 0 6 0a3 2 0 1 0-6 0',
    'Enhancement Magic': 'M6 16l6-6 6 6M6 24l6-6 6 6M12 30v4M6 52l6-6 6 6M6 60l6-6 6 6',
    'Fire Magic': 'M12 6c1 4 5 6 5 11a5 5 0 0 1-10 0c0-3 2-4 2-7 1 1 2 2 2 4 1-2 1-5 1-8zM12 44c.6 2 3 3 3 6a3 3 0 0 1-6 0c0-1.6 1-2.4 1-4 .6.6 1.2 1.2 1.2 2.4.6-1.2.8-2.8.8-4.4z',
    'Light and Dark Magic': 'M8 16a4 4 0 1 0 8 0a4 4 0 1 0-8 0M12 6v3M12 23v3M2 16h3M19 16h3M5 9l2 2M19 9l-2 2M5 23l2-2M19 23l-2-2M14.5 42a7 7 0 1 0 4.5 12A6 6 0 0 1 14.5 42z',
    'Mind Magic': 'M12 18a1 1 0 0 1 2 0a2 2 0 0 1-4 0a3 3 0 0 1 6 0a4 4 0 0 1-8 0a5 5 0 0 1 10 0M12 54a1 1 0 0 1 2 0a2 2 0 0 1-4 0a3 3 0 0 1 6 0',
    'Natural Magic': 'M12 0C18 12 6 24 12 36C18 48 6 60 12 72M15 9c4-2.5 7-1 7.5 2-3 1.5-6.5.8-7.5-2zM9 27c-4-2.5-7-1-7.5 2 3 1.5 6.5.8 7.5-2zM15 45c4-2.5 7-1 7.5 2-3 1.5-6.5.8-7.5-2zM9 63c-4-2.5-7-1-7.5 2 3 1.5 6.5.8 7.5-2z',
    'Nature Magic': 'M12 6l5 7h-3l4 6H6l4-6H7zM12 19v4M12 42l4 6h-2.5l3 4.5h-9l3-4.5H8zM12 52.5v3',
    'Shaman Magic': 'M12 0v12M12 12c-4 6-4 14 0 20 4-6 4-14 0-20zM12 16v14M10 42a2 2 0 1 0 4 0a2 2 0 1 0-4 0M10 50a2 2 0 1 0 4 0a2 2 0 1 0-4 0M10 58a2 2 0 1 0 4 0a2 2 0 1 0-4 0M12 44v4M12 52v4M12 60v12',
    'Summoning Magic': 'M4 16a8 8 0 1 0 16 0a8 8 0 1 0-16 0M12 9.5l3.9 11.8L5.8 14h12.4L8.1 21.3zM8 52a4 4 0 1 0 8 0a4 4 0 1 0-8 0M12 44v-3M12 60v3',
    'Warlock Magic': 'M9 4v8a3 3 0 0 0 6 0V4a3 3 0 0 0-6 0zM10.5 14.5v3M9 20v8a3 3 0 0 0 6 0v-8a3 3 0 0 0-6 0zM4 52s3.5-4.5 8-4.5 8 4.5 8 4.5-3.5 4.5-8 4.5S4 52 4 52zM10.5 52a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0',
    'Water Magic': 'M2 12c3 0 3-3 6-3s3 3 6 3 3-3 6-3M2 18c3 0 3-3 6-3s3 3 6 3 3-3 6-3M2 46c3 0 3-3 6-3s3 3 6 3 3-3 6-3',
  };
  // a pattern with no size of its own, so the CSS can stretch the strip down the whole page and the motif just repeats
  const svgUrl = (path, colour, flip, alpha) => {
    const g = flip ? `<g transform='translate(24 0) scale(-1 1)'>` : '<g>';
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='100%' height='100%'><defs><pattern id='m' width='24' height='72' patternUnits='userSpaceOnUse'>${g}<path d='${path}' fill='none' stroke='${colour}' stroke-opacity='${alpha}' stroke-width='1.15' stroke-linecap='round' stroke-linejoin='round'/></g></pattern></defs><rect width='100%' height='100%' fill='url(#m)'/></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27')}")`;
  };
  const margins = new Map();
  function marginStyle(school) {
    const p = MOTIF[school]; if (!p) return '';
    if (margins.has(school)) return margins.get(school);
    const L = H.lookOf(school);
    const s = `--mg-ll:${svgUrl(p, L.l, false, 0.5)};--mg-lr:${svgUrl(p, L.l, true, 0.5)};--mg-dl:${svgUrl(p, L.d, false, 0.38)};--mg-dr:${svgUrl(p, L.d, true, 0.38)}`;
    margins.set(school, s);
    return s;
  }

  return { KINDS, kinds, loadChanges, seal, markRead, fresh, unread, freshCount, activeLabel: () => activeLabel, rollRow, decorate, candidates, compareView, marginStyle };
};
