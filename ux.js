/* The new layout (<html data-layout="new">, kept on this device as localStorage 'hb-layout'; the old layout is the default).
   - one search box (Ctrl/Cmd+K, "/", the header search, Find on the phone bar) that finds handbook entries, pages,
     characters, atlas entries and, for the DM, the bestiary, and does the common jobs: roll dice into the campaign's
     dice log, take a short or long rest (through Play.rest, the same code as the Play sheet's buttons), level up, open a
     character, switch theme, look or layout, pin a page;
   - a side menu grouped by task on wide screens (1100px and up) and a bottom bar with a site map on phones;
   - breadcrumbs with a Pin button, pinned and recently viewed entries, list filters that remember themselves;
   - names of races, classes and spells in the text become quiet links: a small card on hover, tap or Enter, and the
     card's Open button opens the entry in the rules drawer, which slides in from the right (beside the page on 1200px
     and up). The site's own dotted tips for statuses and rule words are left as they are;
   - a contents bar with "find on this page" on long entries.
   The layout switch is added in both layouts. Everything else runs only in the new layout: app.js creates HandbookUX
   only then, and every rule in ux.css is scoped to html[data-layout="new"].

   For later parts of the layout: HandbookUX.setStrip(node | null) puts one element in the context strip, the single
   slot directly above the phone bar (at the foot of the screen on wider screens), replacing whatever was there; null
   empties and hides it. It returns true when the node is shown (false in the old layout). HandbookUX.strip() gives the
   element shown there now, or null. Nothing else is ever placed above the phone bar. */
(function () {
  'use strict';
  var root = document.documentElement, KEY = 'hb-layout';
  var isNew = function () { return root.dataset.layout === 'new'; };

  /* ---------- the switch (both layouts): one labelled switch in the footer and in Settings ---------- */
  function switchEl(where) {
    var wrap = document.createElement('span');
    wrap.className = 'ux-switch';
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'ux-switch-b'; b.id = 'ux-switch-' + where;
    b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(isNew()));
    b.title = isNew() ? 'Switch back to the old layout (reloads the page)' : 'Try the new layout (reloads the page)';
    b.innerHTML = '<span class="ux-switch-track" aria-hidden="true"><span class="ux-switch-knob"></span></span><span class="ux-switch-l">New layout</span>';
    b.addEventListener('click', function () {
      try { localStorage.setItem(KEY, isNew() ? 'old' : 'new'); } catch (e) {}
      location.reload();   // the layout changes how the whole page is built, so it starts afresh
    });
    wrap.appendChild(b);
    return wrap;
  }
  function addSwitches() {
    var foot = document.querySelector('#foot .foot-inner');
    if (foot && !foot.querySelector('.ux-switch')) foot.appendChild(switchEl('foot'));
    var page = document.querySelector('.set-page');
    if (page && !page.querySelector('.ux-switch')) {
      var row = document.createElement('fieldset');
      row.className = 'set-row ux-setrow';
      row.innerHTML = '<legend>Layout</legend><span class="help">The new layout has a side menu on wide screens, a bar along the bottom on phones, breadcrumbs, and one search box that finds anything and does things (Ctrl K). Switching reloads the page. Kept on this device.</span>';
      row.appendChild(switchEl('settings'));
      var group = page.querySelector('.set-group');
      if (group) group.insertBefore(row, group.firstChild); else page.appendChild(row);
    }
  }
  function startSwitches() {
    addSwitches();
    var q = false;
    new MutationObserver(function () { if (!q) { q = true; requestAnimationFrame(function () { q = false; addSwitches(); }); } })
      .observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startSwitches); else startSwitches();

  /* ---------- the new layout (app.js calls this only while data-layout="new") ---------- */
  var Factory = function (H) {
    const { el, norm, slug, state, go, DB, TYPE_LABEL, TYPE_ONE, DOC_TYPES } = H;
    const M = () => H.mods();
    const $ = s => document.querySelector(s);
    const store = {
      get(k, d) { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } },
      set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage blocked: kept for this visit */ } },
    };
    const wide = () => matchMedia('(min-width: 1100px)').matches;
    const phone = () => matchMedia('(max-width: 700px)').matches;
    const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches || root.dataset.motion === 'reduce';
    const isDM = () => { const B = M().Beast; return !!(B && B.isAdmin()); };
    const signedIn = () => { const N = M().Notes; return !!(N && N.user && N.user()); };
    const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
    const ICON = {
      search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
      star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6-4.5-4.2 6.1-.7z"/></svg>',
      menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6.5h16M4 12h16M4 17.5h16"/></svg>',
      home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5V20h5v-5.5h3V20h5V9.5"/></svg>',
      char: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7.5" r="3.5"/><path d="M4.5 20.5c1.2-4 4-6 7.5-6s6.3 2 7.5 6"/></svg>',
      book: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5C6.5 4 9.5 4 12 6c2.5-2 5.5-2 8-.5V19c-2.5-1.5-5.5-1.5-8 .5-2.5-2-5.5-2-8-.5z"/><path d="M12 6v13.5"/></svg>',
      chev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
      back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
      close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
      dice: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l8.5 5v9L12 21.5l-8.5-5v-9z"/><path d="M12 8.5l4.5 7.5h-9z"/></svg>',
      bolt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 2.5L5 13.5h6l-1.5 8L19 10.5h-6z"/></svg>',
      page: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg>',
      clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
      side: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9.5 4.5v15"/></svg>',
      open: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6"/><path d="M20 4l-8 8"/><path d="M18 14v5H5V6h5"/></svg>',
    };
    // DOM append() writes null as the text "null", so the optional parts are dropped first
    const add = (n, ...kids) => n.append(...kids.filter(k => k != null && k !== false));
    const ico = (k, cls) => el('span', { class: 'ux-ico' + (cls ? ' ' + cls : ''), 'aria-hidden': 'true', html: ICON[k] });

    // focus that survives a redraw: the app rebuilds its views on every render (the Play sheet every few seconds), so a
    // control is remembered by what it is as well as itself, and found again when it has been replaced
    function focusRef(n) {
      if (!n || !n.tagName || n === document.body || n === document.documentElement) return null;
      let sel = n.tagName.toLowerCase();
      if (n.id) sel = '#' + CSS.escape(n.id);
      else {
        const cls = [...n.classList].slice(0, 3); if (cls.length) sel += '.' + cls.map(c => CSS.escape(c)).join('.');
        const al = n.getAttribute('aria-label'); if (al) sel += `[aria-label="${CSS.escape(al)}"]`;
      }
      return { n, sel, idx: [...document.querySelectorAll(sel)].indexOf(n), text: (n.textContent || '').trim().slice(0, 60) };
    }
    function refocus(r) {
      if (!r) return false;
      let n = r.n && r.n.isConnected ? r.n : null;
      if (!n) { const all = [...document.querySelectorAll(r.sel)]; n = all.filter(x => (x.textContent || '').trim().slice(0, 60) === r.text)[0] || all[r.idx] || null; }
      if (!n) return false;
      n.focus({ preventScroll: true });
      return document.activeElement === n;
    }

    /* ================= the site map: every page, grouped by what people are doing ================= */
    const PAGES = [
      // at the table
      { tab: 'all', g: 'table', label: 'Home', words: 'home start front your table' },
      { tab: 'chars', g: 'table', label: 'Characters', words: 'character sheet builder my characters new character level up' },
      { tab: 'notes', g: 'table', label: 'Session notes', words: 'notes notebook journal session log' },
      { tab: 'screen', g: 'table', label: 'Table screen', words: 'table screen handouts fight order initiative' },
      // look it up
      { tab: 'race', g: 'book', label: 'Races', words: 'race races species ancestry primes' },
      { tab: 'class', g: 'book', label: 'Classes', words: 'class classes melee ranged magic' },
      { tab: 'subclass', g: 'book', label: 'Subclasses', words: 'subclass subclasses paths oaths' },
      { tab: 'spell', g: 'book', label: 'Spells', words: 'spells spell magic schools tiers' },
      { tab: 'adv', g: 'book', label: 'Rules', words: 'rules advancement levelling level up feats soft skills status effects core rules combat' },
      { tab: 'god', g: 'book', label: 'Gods', words: 'gods pantheon faith religion deities courts' },
      { tab: 'craft', g: 'book', label: 'Crafting', words: 'crafting craft materials recipes forge smithing' },
      { tab: 'finals', g: 'book', label: 'Final classes', words: 'final classes finals', finals: true },
      { tab: 'patch', g: 'book', label: 'Patch notes', words: 'patch notes changes updates what is new' },
      // the party, between sessions
      { tab: 'party', g: 'party', label: 'The party', words: 'party members group' },
      { tab: 'bank', g: 'party', label: 'Party money', words: 'money bank coin gold purse funds stash' },
      { tab: 'shops', g: 'party', label: 'Shops', words: 'shops shop buy sell store market merchant' },
      { tab: 'jobs', g: 'party', label: 'Contracts', words: 'contracts jobs quests bounties board' },
      { tab: 'stand', g: 'party', label: 'Standing', words: 'standing reputation renown factions guilds' },
      { tab: 'down', g: 'party', label: 'Downtime', words: 'downtime break training between sessions' },
      { tab: 'cards', g: 'party', label: 'Card games', words: 'card games cards deck draw a card trickster blackjack twenty-one poker hold em embers fates masks tavern gamble play minigame', signed: true },
      { tab: 'hold', g: 'party', label: 'Holdings', words: 'holdings stronghold keep castle ship airship caravan inn tavern tower arena theatre mine quarry vineyard orchard shop temple guildhall base home property' },
      { tab: 'story', g: 'party', label: 'Story', words: 'story quests timeline hall of heroes moment of the night vote' },
      { tab: 'journal', g: 'party', label: 'Monster journal', words: 'monster journal creatures bestiary met weakness weak resist immune notes' },
      { tab: 'letters', g: 'party', label: 'Letters', words: 'letters write letter npc correspondence reply between sessions post' },
      { tab: 'rivals', g: 'party', label: 'Rivals', words: 'rivals rival parties adventurers guild board competition' },
      { tab: 'rumours', g: 'party', label: 'Rumours', words: 'rumours rumors gossip heard town hearsay', signed: true },
      { tab: 'zero', g: 'party', label: 'Session zero', words: 'session zero safety lines veils x-card x card tone expectations consent' },
      { tab: 'cal', g: 'party', label: 'Calendar', words: 'calendar date day season' },
      { tab: 'atlas', g: 'party', label: 'Atlas', words: 'atlas map places locations people lore' },
      // the DM
      { tab: 'session', g: 'run', label: 'Session', words: 'session screen run prep dm', dm: true },
      { tab: 'fight', g: 'run', label: 'Combat tracker', words: 'combat tracker fight initiative turn order', dm: true },
      { tab: 'tables', g: 'run', label: 'Roll tables', words: 'roll tables random tables rumours weather encounters tavern', dm: true },
      { tab: 'players', g: 'run', label: 'Player tracker', words: 'player tracker players hooks rewards spotlight unspent', dm: true },
      { tab: 'clocks', g: 'run', label: 'Clocks', words: 'clocks faction clocks threats progress countdown what moved', dm: true },
      { tab: 'dmscreen', g: 'run', label: 'DM screen', words: 'dm screen rules dcs difficulty odds currency money coins quick tables pinned reference', dm: true },
      { tab: 'beast', g: 'prep', label: 'Bestiary', words: 'bestiary monsters creatures volume', dm: true },
      { tab: 'named', g: 'prep', label: 'Named monsters', words: 'named monsters bosses', dm: true },
      { tab: 'forge', g: 'prep', label: 'Dragons & elementals', words: 'dragons elementals builder', dm: true },
      { tab: 'encounter', g: 'prep', label: 'Encounters', words: 'encounter builder', dm: true },
      { tab: 'dungeon', g: 'prep', label: 'Dungeons', words: 'dungeon generator rooms keyed map traps loot crypt cave ruin sewer tower mine', dm: true },
      { tab: 'villains', g: 'prep', label: 'Villains', words: 'villains villain big bad scheme plot stages moves nemesis antagonist', dm: true },
      { tab: 'lab', g: 'prep', label: 'Balance lab', words: 'balance lab simulate', dm: true },
      { tab: 'brules', g: 'prep', label: 'Monster rules', words: 'monster rules', dm: true },
      { tab: 'mapmaker', g: 'prep', label: 'Map maker', words: 'map maker battle map', dm: true },
      { tab: 'legend', g: 'prep', label: 'Legendary forge', words: 'legendary forge items artefacts', dm: true },
      { tab: 'shelf', g: 'prep', label: 'One-shots', words: 'one-shot one shot shelf packs pregens adventure', dm: true },
      { tab: 'fx', g: 'site', label: 'Effects', words: 'site effects weather snow embers', dm: true },
      { tab: 'edit', g: 'site', label: 'Edit content', words: 'edit content editor', dm: true },
      // everyone, out of the way
      { tab: 'settings', g: 'more', label: 'Settings', words: 'settings preferences theme text size font look layout' },
      { tab: 'book', g: 'more', label: 'Print the handbook', words: 'print pdf book reference card dm screen cheat sheet' },
    ];
    // a line on each page, for its card in the search box
    const PAGE_DESC = {
      all: 'Your table: your character, the campaign date and what has changed since last session.',
      chars: 'Your characters: build them in Edit, read them on the Sheet, run them in Play.',
      notes: 'Your session notes, kept with your account.', screen: 'What the whole table sees: handouts, the fight order and the dice log.',
      race: 'Every race and its prime variant: HP, I.M.P. and feats.', class: 'Melee, ranged and magic classes: HP, hit die and defence.',
      subclass: 'Subclasses by class, with what each one adds.', spell: 'Every spell by school and tier. Your last filters come back with it.',
      adv: 'Core rules, levelling, feats, soft skills and status effects.', god: 'The pantheon: thrones, courts and the old gods.',
      craft: 'Materials, recipes and how crafting works.', finals: 'Final classes, once the DM has opened them.', patch: 'What changed in the handbook, and when.',
      party: 'Who is in the party, at a glance.', bank: 'The party purse: coin in and out, and who holds what.', shops: 'Buy and sell at the shops the DM has opened.',
      jobs: 'Contracts on the board: take one, see its reward.', stand: 'Your standing with factions and guilds.', down: 'Plan crafting, training, work and research between sessions.', hold: 'The keeps, ships, inns, towers and halls your party owns.', cards: 'Card games: draw from the Trickster’s deck, and the tavern games your DM has set out.',
      story: 'The story so far: quests, timeline and the hall of heroes.', journal: 'What the party has learned about the creatures it has met.', zero: 'The table’s tone, lines and veils, and the X-card.', letters: 'Write to the people your character knows between sessions.', rivals: 'The other adventuring parties on the guild board.', tables: 'Your own tables for rumours, weather, encounters and more.', players: 'Each player at a glance: their hooks, what they haven’t spent and their last time in the light.', clocks: 'Progress clocks for factions and threats that tick as the days pass.', rumours: 'What you’ve heard in each town.', dmscreen: 'Rules, how hard, odds, money and your pinned tables.', dungeon: 'Make a keyed dungeon for the battle map.', villains: 'The big bads and their schemes.', shelf: 'Your one-shots, ready to run.', cal: 'The campaign calendar: today, seasons and events.', atlas: 'Places, people and lore the party has found.',
      session: 'Run the night: the party live, table dice, downtime and handouts.', fight: 'Initiative, turns, HP and statuses for every fighter.',
      beast: 'The bestiary volumes.', encounter: 'Build an encounter and check how hard it is.', legend: 'Make and hand out legendary items.',
      settings: 'Theme, text size, look and layout.', book: 'Print the handbook or the reference cards, or save them as PDFs.',
    };
    const GROUP = [
      { g: 'table', label: 'At the table' },
      { g: 'book', label: 'Look it up' },
      { g: 'party', label: 'The party' },
      { g: 'run', label: 'DM: run', dm: true },
      { g: 'prep', label: 'DM: prepare', dm: true },
      { g: 'site', label: 'DM: site', dm: true },
    ];
    const VOLS = ['beast', 'vol2', 'vol3', 'vol4'];
    const pageOf = tab => PAGES.find(p => p.tab === tab) || (VOLS.includes(tab) ? PAGES.find(p => p.tab === 'beast') : null);
    const pageVisible = p => (!p.dm || isDM()) && (!p.finals || isDM() || state.tab === 'finals' || (M().Finals && M().Finals.visible())) && (!p.game || isDM() || state.tab === p.tab || (M().Games && M().Games.visible(p.tab))) && (!p.signed || isDM() || state.tab === p.tab || !!(M().Notes && M().Notes.user && M().Notes.user()));
    const groupOf = tab => { const p = pageOf(tab); return p ? GROUP.find(g => g.g === p.g) : null; };

    /* ---------- filters that remember themselves ---------- */
    const FKEYS = { spell: ['school', 'tier', 'source', 'kind'], subclass: ['subClass', 'showUpcoming'], class: ['classCat', 'classCx'] };
    const FDEF = { school: '', tier: 0, source: '', kind: '', subClass: '', showUpcoming: true, classCat: '', classCx: '' };
    let filt = store.get('hb-ux-filters', {});
    function saveFilters() {
      const ks = FKEYS[state.tab]; if (!ks) return;
      const now = {}; for (const k of ks) now[k] = k === 'kind' && state[k] === 'fresh' ? '' : state[k];
      if (JSON.stringify(now) !== JSON.stringify(filt[state.tab] || {})) { filt[state.tab] = now; store.set('hb-ux-filters', filt); }
    }
    // go to a page as you left it: the filters you last used there come back
    function goTab(tab, extra) {
      const keep = FKEYS[tab] ? { ...Object.fromEntries(FKEYS[tab].map(k => [k, FDEF[k]])), ...(filt[tab] || {}) } : {};
      if (tab === 'beast') tab = store.get('hb-ux-vol', 'beast');
      go({ tab, sel: null, q: '', qin: '', cmp: '', ...keep, ...(extra || {}) }, true);
      window.scrollTo(0, 0);
    }
    const goHome = () => { go({ tab: 'all', q: '', qin: '', sel: null }, true); window.scrollTo(0, 0); };

    /* ---------- pinned and recent ---------- */
    // an entry: { k: 'item' | 'page' | 'char', id, label, sub }
    let pins = store.get('hb-ux-pins', []), recent = store.get('hb-ux-recent', []);
    const same = (a, b) => a.k === b.k && a.id === b.id;
    const isPinned = e => pins.some(p => same(p, e));
    function togglePin(e) {
      if (isPinned(e)) { pins = pins.filter(p => !same(p, e)); toast(`Unpinned ${e.label}`); }
      else { pins = [e, ...pins].slice(0, 24); toast(`Pinned ${e.label}: it’s in the menu and at the top of search`); }
      store.set('hb-ux-pins', pins); refreshUX();
    }
    function remember(e) {
      if (!e || !e.id) return;
      if (recent[0] && same(recent[0], e) && recent[0].label === e.label) return;
      recent = [e, ...recent.filter(r => !same(r, e))].slice(0, 12);
      store.set('hb-ux-recent', recent);
    }
    const itemEntry = i => ({ k: 'item', id: i.id, label: i.name, sub: i.type === 'spell' ? `Spell · ${i.school} · Tier ${i.tier}` : `${TYPE_ONE[i.type]}${i.chapter && i.chapter !== i.name ? ' · ' + i.chapter : ''}` });
    const pageEntry = tab => { const p = pageOf(tab); return { k: 'page', id: VOLS.includes(tab) ? 'beast' : tab, label: p ? p.label : TYPE_LABEL[tab] || tab, sub: p ? (GROUP.find(g => g.g === p.g) || { label: 'Page' }).label : 'Page' }; };
    // a handbook entry from search: in the drawer while you're on a character's Play sheet, as a page anywhere else
    const onPlay = () => state.tab === 'chars' && !!document.querySelector('#detail .cc-play');
    function openEntry(e, mode, from) {
      if (e.k === 'item') {
        const i = DB.byId.get(e.id);
        if (!i) { toast('That entry is no longer in the handbook.'); return; }
        if (onPlay()) { showItem(i.id, from); return; }
        go({ tab: i.type, sel: i.id, q: '', qin: '', cmp: '', school: i.type === 'spell' ? state.school : '' }, true);
      } else if (e.k === 'page') goTab(e.id);
      else if (e.k === 'char') openChar(e.id, mode || e.mode);
    }

    /* ---------- characters: yours (or every character, for the DM) ---------- */
    let chars = null, charsAt = 0;
    function loadChars() {
      const N = M().Notes;
      if (!N || !N.user || !N.user() || Date.now() - charsAt < 30000) return;
      charsAt = Date.now();
      const me = N.user().id;
      N.client().from('characters').select('id, name, owner_id, campaign_id').then(r => {
        if (r.error) return;
        chars = (r.data || []).map(x => ({ id: x.id, name: x.name || 'Unnamed', mine: x.owner_id === me, camp: x.campaign_id }))
          .sort((a, b) => (b.mine - a.mine) || a.name.localeCompare(b.name));
        refreshUX();
      }).catch(() => {});
    }
    const myChars = () => (chars || []).filter(c => c.mine);
    function openChar(id, mode) {
      const C = M().Creator;
      const c = (chars || []).find(x => x.id === id);
      if (c) remember({ k: 'char', id, label: c.name, sub: 'Character' });
      if (mode && C && C.openAs) { C.openAs(id, mode); window.scrollTo(0, 0); return; }
      go({ tab: 'chars', char: id, sel: null, q: '' }, true);
    }
    // a rest from the search box: open the character's Play sheet, wait for it to be drawn, then take the rest through
    // Play.rest, the same code the sheet's own Short rest and Long rest buttons run
    function rest(kind, id) {
      const c = (chars || []).find(x => x.id === id); if (!c) return;
      const C = M().Creator, P = M().Play;
      const label = kind === 'long' ? 'long rest' : 'short rest';
      if (!C || !C.openAs || !P || !P.rest) { toast(`Couldn’t take a ${label} here. Open ${c.name}’s Play sheet and use its Rest buttons.`); return; }
      const t0 = Date.now();
      C.openAs(id, 'play'); window.scrollTo(0, 0);
      // ready: the sheet is drawn with its live numbers, the DM's grants and legendary items, and has stayed so a moment
      let since = 0;
      const ready = () => P.restReady(id) >= t0 && P.get(id) && (!C.playReady || C.playReady(id));
      const wait = () => {
        if (ready() && !since) since = Date.now();
        else if (!ready()) since = 0;
        if (since && Date.now() - since >= 400) {
          P.rest(id, kind).then(msg => {
            toast(msg ? `${c.name}: ${msg}` : `Couldn’t take a ${label} for ${c.name}. Try the Rest buttons on the Play sheet.`);
            setTimeout(() => { const m = $('.pl-restmsg'); if (m) m.scrollIntoView({ block: 'center', behavior: reduce() ? 'auto' : 'smooth' }); }, 300);
          });
          return;
        }
        if (Date.now() - t0 > 8000) { toast(`Couldn’t take a ${label}: ${c.name}’s Play sheet didn’t open. Use its Rest buttons instead.`); return; }
        setTimeout(wait, 150);
      };
      wait();
    }

    /* ---------- dice from the search box ---------- */
    const DICE_RE = /^(?:roll\s+|r\s+)?([+-]?(?:\d{0,2}d\d{1,4}|\d{1,4})(?:\s*[+-]\s*(?:\d{0,2}d\d{1,4}|\d{1,4})){0,5})$/i;
    const diceOf = q => { const m = String(q).trim().match(DICE_RE); return m && /d/i.test(m[1]) ? m[1].replace(/\s/g, '').toLowerCase() : null; };
    function rollTarget() {
      const T = M().Table, camp = T && T.campaign ? T.campaign() : null;
      let cid = null; try { cid = JSON.parse(localStorage.getItem('hb-last-char') || 'null'); } catch (e) { cid = null; }
      const mine = myChars();
      const ch = mine.find(c => c.id === cid) || mine[0] || null;
      return { camp, ch: signedIn() && !isDM() ? ch : null };
    }
    function localRoll(expr) {
      let total = 0; const parts = [];
      for (const m of expr.matchAll(/([+-]?)(\d{0,2})d(\d{1,4})|([+-]?)(\d{1,4})/g)) {
        if (m[3]) {
          const n = Math.max(1, +(m[2] || 1)), s = +m[3], sign = m[1] === '-' ? -1 : 1, rolls = [];
          for (let k = 0; k < n; k++) { const r = 1 + Math.floor(crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296 * s); rolls.push(r); total += sign * r; }
          parts.push(`d${s}: ${rolls.join(', ')}`);
        } else if (m[5]) { const v = (m[4] === '-' ? -1 : 1) * +m[5]; total += v; parts.push((v > 0 ? '+' : '−') + Math.abs(v)); }
      }
      return { total, detail: parts.join(' · ') };
    }
    async function roll(expr) {
      const { camp, ch } = rollTarget();
      const N = M().Notes;
      if (camp && N && N.user && N.user()) {
        try {
          const r = await N.client().rpc('roll_dice', { c: camp.id, ch: ch ? ch.id : null, what: 'Roll from search', dice: expr, need: null, mode: 'normal', bonus: 0, exh: 0, halve: false, secret: false });
          if (!r.error && r.data) {
            const d = r.data.detail || {};
            return { total: r.data.total, detail: (d.terms || []).map(t => `${t.dice}: ${t.rolls.join(', ')}`).concat(d.flat ? [`${d.flat > 0 ? '+' : '−'}${Math.abs(d.flat)}`] : []).join(' · '), where: `In the ${camp.name} dice log${ch ? ' as ' + ch.name : ''}` };
          }
          if (r.error) return { ...localRoll(expr), where: 'Only on this device: ' + (r.error.message || 'the dice log is unavailable') };
        } catch (e) { /* falls back below */ }
      }
      return { ...localRoll(expr), where: 'Only on this device (sign in and join a campaign to roll into the dice log)' };
    }

    /* ================= previews: an entry's card, without leaving the page ================= */
    const STAT = () => { const j = H.statuses(); return j && j.statuses ? j.statuses : []; };
    function sources(i) { return i.sources && i.sources.length ? i.sources.join(', ') : `Every ${i.school} caster`; }
    function preview(ref, opts = {}) {
      const box = el('div', { class: 'ux-prev' });
      if (ref.k === 'status') {
        const s = ref.s;
        add(box, el('div', { class: 'ux-prev-k' }, el('span', { class: 'badge adv' }, 'Status')),
          el('h3', { class: 'ux-prev-t' }, s.name),
          el('p', { class: 'ux-prev-d' }, s.effect),
          el('dl', { class: 'ux-prev-kv' }, el('dt', {}, 'Max'), el('dd', {}, s.max || '—'), el('dt', {}, 'Ends'), el('dd', {}, s.ends || '—')));
        return box;
      }
      if (ref.k === 'page') {
        const p = pageOf(ref.id);
        add(box, el('div', { class: 'ux-prev-k' }, el('span', { class: 'badge' }, 'Page')), el('h3', { class: 'ux-prev-t' }, ref.label),
          PAGE_DESC[ref.id] ? el('p', { class: 'ux-prev-d' }, PAGE_DESC[ref.id]) : null,
          el('p', { class: 'ux-prev-d ux-prev-m' }, p ? `${GROUP.find(g => g.g === p.g) ? 'In the menu under “' + GROUP.find(g => g.g === p.g).label + '”.' : 'At the foot of the menu.'}${FKEYS[ref.id] && filt[ref.id] ? ' Opens with the filters you last used.' : ''}` : ''));
        return box;
      }
      if (ref.k === 'char') {
        add(box, el('div', { class: 'ux-prev-k' }, el('span', { class: 'badge' }, 'Character')), el('h3', { class: 'ux-prev-t' }, ref.label),
          el('p', { class: 'ux-prev-d' }, ref.mine ? 'Your character. Enter opens Play; the buttons open the Sheet or Edit.' : 'Enter opens the sheet.'));
        return box;
      }
      if (ref.k === 'action' || ref.k === 'roll') {
        add(box, el('div', { class: 'ux-prev-k' }, el('span', { class: 'badge' }, ref.k === 'roll' ? 'Dice' : 'Action')), el('h3', { class: 'ux-prev-t' }, ref.label), ref.sub ? el('p', { class: 'ux-prev-d' }, ref.sub) : null,
          ref.result ? el('div', { class: 'ux-roll', role: 'status' }, el('span', { class: 'n' }, String(ref.result.total)), el('span', { class: 't' }, ref.result.detail, el('br'), el('small', {}, ref.result.where))) : null);
        return box;
      }
      const i = ref.item || DB.byId.get(ref.id);
      if (!i) return box;
      const kick = el('div', { class: 'ux-prev-k' }, el('span', { class: 'badge ' + i.type }, TYPE_ONE[i.type]), H.cardSub(i) ? el('span', {}, H.cardSub(i)) : null);
      if (i.type === 'spell') {
        box.classList.add('sch'); box.setAttribute('style', H.schoolStyle(i.school));
        add(box, kick, el('h3', { class: 'ux-prev-t' }, H.sigil(i.school, 'sm'), i.name),
          el('div', { class: 'ux-prev-chips' }, el('span', {}, `Tier ${i.tier}`), i.dice ? el('span', {}, i.dice) : null, i.conc ? el('span', {}, 'Concentration') : null),
          el('p', { class: 'ux-prev-d' }, i.desc),
          el('dl', { class: 'ux-prev-kv' }, el('dt', {}, 'Available to'), el('dd', {}, sources(i))));
      } else {
        const body = i.type === 'subclass' && i.upcoming ? 'Announced; details not released yet.' : (i.body || '');
        const stats = i.type === 'race' && !i.prime ? [['HP', i.meta.hp], ['I.M.P.', i.meta.imp]] : i.type === 'class' ? [['HP', i.meta.hp], ['Hit die', i.meta['hit die']], ['Defence', i.meta.defence]] : [];
        add(box, kick, el('h3', { class: 'ux-prev-t' }, i.name),
          stats.some(s => s[1]) ? el('div', { class: 'ux-prev-chips' }, ...stats.filter(s => s[1]).map(([k, v]) => el('span', {}, `${k} ${v}`))) : null,
          el('div', { class: 'ux-prev-body prose', html: H.md(body.length > 2600 ? body.slice(0, 2600).replace(/\n[^\n]*$/, '') : body) }));
        // the card is a preview: its headings are not the page's own, and must not clash with the page's ids
        box.querySelectorAll('.ux-prev-body [id]').forEach(n => n.removeAttribute('id'));
      }
      if (opts.actions !== false) {
        const e = itemEntry(i);
        add(box, el('div', { class: 'ux-prev-acts' },
          el('button', { type: 'button', class: 'btn small primary', onclick: () => { const from = peekFor; closePeek(true); closePalette(); showItem(i.id, from); } }, ico('open'), 'Open'),
          el('button', { type: 'button', class: 'btn small ux-pinbtn', 'aria-pressed': String(isPinned(e)), onclick: ev => { togglePin(e); ev.currentTarget.setAttribute('aria-pressed', String(isPinned(e))); ev.currentTarget.lastChild.textContent = isPinned(e) ? 'Pinned' : 'Pin'; } }, ico('star'), isPinned(e) ? 'Pinned' : 'Pin')));
      }
      return box;
    }
    // a status from search: in the drawer on the Play sheet, otherwise its row in the status effects rules
    function openStatus(s, from) {
      if (onPlay()) { showStatus(s.id, from); return; }
      const it = DB.items.find(x => x.type === 'adv' && x.heads && x.heads.some(h => /status effects/i.test(h)))
        || DB.items.find(x => x.type === 'adv' && /status effects/i.test(x.body || ''));
      if (!it) return;
      go({ tab: 'adv', sel: it.id, q: '' }, true);
      const t0 = Date.now();
      const find = () => {
        const n = [...document.querySelectorAll('#detail td strong')].find(x => x.textContent.trim() === s.name);
        if (n) { n.scrollIntoView({ block: 'center' }); const tr = n.closest('tr'); if (tr) { tr.classList.remove('ux-flash'); void tr.offsetWidth; tr.classList.add('ux-flash'); } return; }
        if (Date.now() - t0 < 4000) setTimeout(find, 150);
      };
      find();
    }

    /* ---------- names in the text become quiet links ---------- */
    let NAMES = null;
    function nameIndex() {
      if (NAMES && NAMES.n === DB.items.length) return NAMES;
      const map = new Map();   // the text as written → refs
      const put = (text, ref) => { if (!map.has(text)) map.set(text, []); map.get(text).push(ref); };
      for (const i of DB.items) {
        // one-word spell names (Pressure, Release, Weakness…) and phrases (Not today) are too often plain words
        if (i.type === 'spell') { if ((i.name.match(/\b[A-Z]/g) || []).length >= 2 && i.name.length >= 6) put(i.name, { k: 'item', item: i }); }
        else if ((i.type === 'race' || i.type === 'class') && i.name.length >= 4 && !/[()]/.test(i.name)) put(i.name, { k: 'item', item: i });
      }
      const words = [...map.keys()].sort((a, b) => b.length - a.length).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      NAMES = { n: DB.items.length, map, re: words.length ? new RegExp(`(?<![\\w’'])(${words.join('|')})(?![\\w’'])`, 'g') : null };
      return NAMES;
    }
    let refSeq = 0; const REFS = new Map();
    // seen: names already linked on this page (or that the page defines itself, as a heading or a bold feat name).
    // Statuses and rule words are left alone: the site's own dotted tips (spellbook.js) explain those.
    function linkNames(container, seen) {
      const X = nameIndex();
      if (!X.re) return;
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('a, button, h1, h2, h3, h4, h5, strong, b, code, .ux-ref, .ux-toc, .gl-term, .gl-pop, .bs-tip, input, textarea, select, label, .badge, .dice, .card, .linkbtn, [role="button"]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
      const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
      for (const t of nodes) {
        const s = t.nodeValue; if (s.length < 4) continue;
        const hits = [];
        X.re.lastIndex = 0; let m;
        while ((m = X.re.exec(s))) {
          // part of a longer name ("The Lost Feather", "Mage-Errant") is not the race or class itself
          const after = s.slice(m.index + m[1].length, m.index + m[1].length + 3), before = s.slice(Math.max(0, m.index - 5), m.index);
          if (/^-|^\s+[A-Z]/.test(after) || /-$|\bThe\s$/.test(before)) continue;
          // and a one-word name opening a sentence ("Lost entirely…") is usually the plain word
          if (!/\s/.test(m[1]) && /(^|[.!?:]\s+)$/.test(s.slice(0, m.index))) continue;
          hits.push({ at: m.index, len: m[1].length, text: m[1], refs: X.map.get(m[1]) });
        }
        if (!hits.length) continue;
        const frag = document.createDocumentFragment(); let pos = 0, any = false;
        for (const h of hits) {
          if (h.at < pos) continue;
          const key = h.text.toLowerCase();
          if (seen.has(key)) continue;   // only the first mention of each on a page
          seen.add(key);
          frag.append(s.slice(pos, h.at));
          const id = 'r' + (++refSeq); REFS.set(id, h.refs);
          frag.append(el('button', { type: 'button', class: 'ux-ref', 'data-ref': id, 'aria-haspopup': 'dialog', 'aria-expanded': 'false', title: 'Preview ' + h.text }, h.text));
          pos = h.at + h.len; any = true;
        }
        if (!any) continue;
        frag.append(s.slice(pos));
        t.replaceWith(frag);
      }
      if (REFS.size > 4000) { const keys = [...REFS.keys()]; for (const k of keys.slice(0, keys.length - 2000)) REFS.delete(k); }
    }
    const seenIn = box => new Set([...box.querySelectorAll('.d-title, h1, h2, h3, h4, strong')].map(n => n.textContent.trim().toLowerCase()));

    /* the card: hover (with a pointer) or tap/Enter; on phones it rises from the bottom as a sheet */
    let peekEl = null, peekFor = null, hoverT = 0, leaveT = 0, peekPinned = false;
    function showPeek(btn, pinned) {
      const refs = REFS.get(btn.dataset.ref); if (!refs) return;
      closePeek(true);
      peekFor = btn; peekPinned = !!pinned;
      btn.setAttribute('aria-expanded', 'true');
      const sheet = phone();
      peekEl = el('div', { class: 'ux-peek' + (sheet ? ' sheet' : ''), role: 'dialog', 'aria-label': 'Preview of ' + btn.textContent, tabindex: '-1',
        onmouseenter: () => clearTimeout(leaveT), onmouseleave: () => { if (!peekPinned) leaveT = setTimeout(() => closePeek(), 250); },
        onkeydown: e => { if (e.key === 'Escape') { e.stopPropagation(); closePeek(); } } },
        el('button', { type: 'button', class: 'ux-peek-x', 'aria-label': 'Close the preview', onclick: () => closePeek(), html: ICON.close }),
        ...refs.slice(0, 3).map(r => preview(r)));
      if (sheet) peekEl.prepend(el('span', { class: 'ux-grab', 'aria-hidden': 'true' }));
      document.body.append(peekEl);
      if (!sheet) {
        const r = btn.getBoundingClientRect(), pw = Math.min(420, innerWidth - 24);
        peekEl.style.width = pw + 'px';
        const ph = peekEl.offsetHeight;
        let top = r.bottom + 8; if (top + ph > innerHeight - 12) top = Math.max(12, r.top - ph - 8);
        peekEl.style.left = Math.max(12, Math.min(innerWidth - pw - 12, r.left)) + 'px';
        peekEl.style.top = top + 'px';
      } else document.body.classList.add('ux-peek-open');
      if (pinned) peekEl.focus();
    }
    function closePeek(quiet) {
      clearTimeout(hoverT); clearTimeout(leaveT);
      if (peekEl) { peekEl.remove(); peekEl = null; }
      document.body.classList.remove('ux-peek-open');
      if (peekFor) { peekFor.setAttribute('aria-expanded', 'false'); if (peekPinned && !quiet && peekFor.isConnected) peekFor.focus({ preventScroll: true }); }
      peekFor = null; peekPinned = false;
    }
    document.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('.ux-ref');
      if (b) { e.preventDefault(); e.stopPropagation(); if (peekFor === b && peekPinned) closePeek(); else showPeek(b, true); return; }
      if (peekEl && !peekEl.contains(e.target)) closePeek(true);
    }, true);
    document.addEventListener('mouseover', e => {
      if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
      const b = e.target.closest && e.target.closest('.ux-ref');
      if (b && b !== peekFor) { clearTimeout(hoverT); clearTimeout(leaveT); hoverT = setTimeout(() => { if (b.matches(':hover')) showPeek(b, false); }, 350); }
      else if (!b && peekEl && !peekPinned && !peekEl.contains(e.target)) { clearTimeout(hoverT); clearTimeout(leaveT); leaveT = setTimeout(() => closePeek(), 300); }
    });
    window.addEventListener('scroll', e => { if (peekEl && !peekPinned && !(e.target && e.target.nodeType === 1 && peekEl.contains(e.target))) closePeek(true); }, { passive: true, capture: true });

    /* ================= the rules drawer: an entry beside the page ================= */
    // Slides in from the right; on 1200px and up the page moves over so both stay in view; on phones it fills the screen
    // above the bottom bar. Esc or Close returns focus to where it was. Links inside it open in the drawer (Back goes
    // to the one before); "Open as a page" leaves for the full page.
    let drawer = null, drawerFrom = null, drawerHash = '', drawerStack = [], inDrawerClick = false;
    function buildDrawer() {
      if (drawer) return drawer;
      drawer = el('aside', { class: 'ux-drawer', id: 'ux-drawer', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'ux-dr-title', hidden: true, tabindex: '-1' });
      drawer.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closeDrawer(); } });
      // a click inside the drawer that opens an entry (app.js's openItem) opens it here instead of leaving the page
      drawer.addEventListener('click', () => { inDrawerClick = true; setTimeout(() => { inDrawerClick = false; }, 0); }, true);
      document.body.append(drawer);
      return drawer;
    }
    const DR_KIND = { race: 'Race', class: 'Class', subclass: 'Subclass', spell: 'Spell', adv: 'Rules', god: 'Gods', patch: 'Patch notes' };
    function paintDrawer() {
      const d = buildDrawer();
      const top = drawerStack[drawerStack.length - 1];
      if (!top) return;
      const body = el('div', { class: 'ux-dr-body' });
      let title = '', full = null, kick = '';
      if (top.k === 'item') {
        const i = DB.byId.get(top.id); if (!i) return;
        title = i.name;
        kick = (DR_KIND[i.type] || '') + (i.type === 'spell' ? ` · ${i.school} · Tier ${i.tier}` : i.chapter && i.chapter !== i.name ? ' · ' + i.chapter : i.type === 'subclass' && i.group ? ' · ' + i.group.title : '');
        full = el('a', { class: 'btn small ux-dr-full', href: '#tab=' + i.type + '&item=' + encodeURIComponent(i.id), onclick: () => closeDrawer(true) }, ico('open'), 'Open as a page');
        let kids = [];
        try { kids = H.detail(i) || []; } catch (e) { kids = [el('div', { class: 'prose', html: H.md(i.body || '') })]; }
        add(body, ...kids.filter(Boolean));
        // the drawer's copy must not take the page's own ids (headings, the jump list), so it keeps none
        body.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
        body.querySelectorAll('.onpage, .race-views, .pager').forEach(n => n.remove());
      } else if (top.k === 'status') {
        const s = STAT().find(x => x.id === top.id); if (!s) return;
        title = s.name; kick = 'Status';
        const rules = DB.items.find(x => x.type === 'adv' && x.heads && x.heads.some(h => /status effects/i.test(h)));
        full = rules ? el('a', { class: 'btn small ux-dr-full', href: '#tab=adv&item=' + encodeURIComponent(rules.id), onclick: () => closeDrawer(true) }, ico('open'), 'All statuses') : null;
        add(body, el('div', { class: 'prose' }, el('p', {}, s.effect),
          s.levels && s.levels.length ? el('ol', { class: 'ux-levels' }, ...s.levels.map((l, k) => el('li', {}, el('strong', {}, `Level ${k + 1}. `), l))) : null,
          s.ends ? el('p', {}, el('strong', {}, 'Ends: '), s.ends) : null,
          s.max ? el('p', { class: 'bs-fine' }, `Stacks up to ${s.max}.`) : null));
      }
      d.replaceChildren(...[
        el('div', { class: 'ux-dr-head' },
          drawerStack.length > 1 ? el('button', { type: 'button', class: 'ux-dr-x ux-dr-back', 'aria-label': 'Back to ' + drawerStack[drawerStack.length - 2].label, title: 'Back', onclick: () => { drawerStack.pop(); paintDrawer(); focusTitle(); }, html: ICON.back }) : null,
          el('div', { class: 'ux-dr-tt' }, el('p', { class: 'ux-dr-kick' }, kick), el('h2', { id: 'ux-dr-title', tabindex: '-1' }, title)),
          el('button', { type: 'button', class: 'ux-dr-x', 'aria-label': 'Close and go back', title: 'Close (Esc)', onclick: () => closeDrawer(), html: ICON.close })),
        full ? el('div', { class: 'ux-dr-acts' }, full) : null,
        body].filter(Boolean));
      // names inside the drawer are links too, and open here
      const seen = seenIn(body); seen.add(title.toLowerCase());
      body.querySelectorAll('.prose, .sp-desc, .kv dd').forEach(p => linkNames(p, seen));
      d.scrollTop = 0;
    }
    const focusTitle = () => { const t = drawer && drawer.querySelector('#ux-dr-title'); if (t) t.focus({ preventScroll: true }); };
    // beside the page on 1200px and up, when the page keeps room for its own wide layout (860px); otherwise over its edge
    function placeDrawer() {
      if (!drawer || drawer.hidden) { document.body.classList.remove('ux-dr-beside'); return; }
      const sideW = side && side.isConnected ? side.offsetWidth : 0;
      document.body.classList.toggle('ux-dr-beside', innerWidth >= 1200 && innerWidth - sideW - drawer.offsetWidth >= 860);
    }
    window.addEventListener('resize', () => { cancelAnimationFrame(placeDrawer.r); placeDrawer.r = requestAnimationFrame(placeDrawer); });
    function openDrawer(ref, from) {
      const label = ref.k === 'item' ? (DB.byId.get(ref.id) || {}).name : (STAT().find(x => x.id === ref.id) || {}).name;
      if (!label) return false;
      const open = drawer && !drawer.hidden;
      if (open) { if (!same(drawerStack[drawerStack.length - 1] || {}, ref)) drawerStack.push({ ...ref, label }); }
      else { drawerStack = [{ ...ref, label }]; drawerFrom = from && from.sel ? from : focusRef(from && from.isConnected ? from : document.activeElement); }
      paintDrawer();
      drawerHash = location.hash;
      if (!open) {
        drawer.hidden = false;
        document.body.classList.add('ux-dr-open');
        placeDrawer();
        if (reduce()) drawer.classList.add('in'); else requestAnimationFrame(() => drawer.classList.add('in'));
      }
      focusTitle();
      if (ref.k === 'item') remember(itemEntry(DB.byId.get(ref.id)));
      return true;
    }
    const showItem = (id, from) => openDrawer({ k: 'item', id }, from);
    const showStatus = (id, from) => openDrawer({ k: 'status', id }, from);
    function closeDrawer(leaving) {
      if (!drawer || drawer.hidden) return;
      drawer.classList.remove('in');
      document.body.classList.remove('ux-dr-open', 'ux-dr-beside');
      const hide = () => { if (!drawer.classList.contains('in')) drawer.hidden = true; };
      if (reduce()) hide(); else setTimeout(hide, 180);
      drawerStack = [];
      if (!leaving && !refocus(drawerFrom)) { const m = $('#main'); if (m) m.focus({ preventScroll: true }); }
      drawerFrom = null;
    }
    // app.js's openItem asks first: an entry opened from inside the drawer stays in the drawer
    function routeItem(id) {
      if (!inDrawerClick || !drawer || drawer.hidden || !DB.byId.has(id)) return false;
      inDrawerClick = false;
      return showItem(id);
    }

    /* ================= the search box (command palette) ================= */
    let pal = null, palIn = null, palList = null, palPrev = null, palScope = 'all', rows = [], act = 0, confirmKey = '', palFrom = null;
    const SCOPES = [['all', 'Everything'], ['book', 'Handbook'], ['char', 'Characters'], ['page', 'Pages'], ['action', 'Actions']];
    function buildPalette() {
      palIn = el('input', { type: 'text', class: 'ux-pal-in', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'ux-pal-list', 'aria-autocomplete': 'list',
        'aria-label': 'Search or type a command', placeholder: 'Search spells, rules, pages, characters… or “roll 2d6”', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'go',
        oninput: () => { confirmKey = ''; act = 0; draw(); }, onkeydown: palKey });
      palList = el('div', { class: 'ux-pal-list', id: 'ux-pal-list', role: 'listbox', 'aria-label': 'Results' });
      palPrev = el('div', { class: 'ux-pal-prev', role: 'region', 'aria-label': 'Preview of the highlighted result', tabindex: '0' });
      const scopes = el('div', { class: 'ux-scopes', role: 'group', 'aria-label': 'Look in' }, ...SCOPES.map(([k, label]) =>
        el('button', { type: 'button', class: 'ux-scope', 'data-s': k, 'aria-pressed': String(palScope === k), onclick: () => { palScope = k; act = 0; draw(); palIn.focus(); } }, label)));
      pal = el('dialog', { class: 'ux-pal', 'aria-label': 'Find anything',
        onclick: e => { if (e.target === pal) closePalette(); }, onclose: () => { document.body.classList.remove('ux-pal-on'); },
        oncancel: e => { e.preventDefault(); closePalette(); } },
        el('div', { class: 'ux-pal-box' },
          el('div', { class: 'ux-pal-head' }, ico('search'), palIn, el('button', { type: 'button', class: 'ux-pal-x', 'aria-label': 'Close search', onclick: () => closePalette(), html: ICON.close })),
          scopes,
          el('div', { class: 'ux-pal-body' }, palList, palPrev),
          el('div', { class: 'ux-pal-foot', 'aria-hidden': 'true' }, el('span', {}, el('kbd', {}, '↑'), el('kbd', {}, '↓'), ' move'), el('span', {}, el('kbd', {}, 'Enter'), ' open'),
            el('span', {}, el('kbd', {}, 'Tab'), ' where to look'), el('span', {}, el('kbd', {}, 'Esc'), ' close'), el('span', { class: 'ux-pal-tip' }, 'Try “roll 2d6+3”, “long rest”, “shops”, “bleed”'))));
      document.body.append(pal);
    }
    function openPalette(seed) {
      if (!pal) buildPalette();
      loadChars();
      closePeek(true);
      if (!pal.open) { palFrom = focusRef(document.activeElement); pal.showModal(); document.body.classList.add('ux-pal-on'); }
      palIn.value = seed != null ? seed : '';
      act = 0; confirmKey = ''; draw(); palIn.focus();
      if (seed) palIn.setSelectionRange(seed.length, seed.length);
    }
    // closing by Esc or ×: back to where you were; closing to go somewhere: the new page takes focus
    function closePalette(going) {
      if (pal && pal.open) pal.close();
      document.body.classList.remove('ux-pal-on');
      if (!going && palFrom && palFrom.sel !== '#q') refocus(palFrom);
      palFrom = null;
    }
    function palKey(e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const sel = rows.filter(r => !r.head); if (!sel.length) return; act = (act + (e.key === 'ArrowDown' ? 1 : -1) + sel.length) % sel.length; paintActive(true); }
      else if (e.key === 'Enter') { e.preventDefault(); const sel = rows.filter(r => !r.head); if (sel[act]) runRow(sel[act]); }
      else if (e.key === 'Tab' && !e.altKey) {
        e.preventDefault(); const k = SCOPES.findIndex(s => s[0] === palScope);
        palScope = SCOPES[(k + (e.shiftKey ? -1 : 1) + SCOPES.length) % SCOPES.length][0]; act = 0; draw();
      } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (confirmKey) { confirmKey = ''; draw(); } else if (palIn.value) { palIn.value = ''; act = 0; draw(); } else closePalette(); }
    }
    // pages, characters and actions: every word of the search in the name or its words
    function wordScore(q, label, words) {
      const toks = norm(q).split(' ').filter(Boolean); if (!toks.length) return 0;
      const ln = norm(label), wn = norm(label + ' ' + (words || ''));
      let s = 0;
      for (const t of toks) {
        const te = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (ln.startsWith(t)) s += 30; else if (new RegExp('\\b' + te).test(ln)) s += 20; else if (new RegExp('\\b' + te).test(wn)) s += 8; else return -1;
      }
      if (ln === norm(q)) s += 100;
      return s;
    }
    function currentEntry() {
      const i = state.sel && DB.byId.get(state.sel);
      if (i && state.tab !== 'chars') return itemEntry(i);
      if (state.tab === 'chars' && state.char === 'party') return null;   // Compare everyone: the search box has it as an action
      if (state.tab === 'chars' && state.char && state.char !== 'new') { const c = (chars || []).find(x => x.id === state.char); return { k: 'char', id: state.char, label: c ? c.name : 'Character', sub: 'Character' }; }
      if (state.tab === 'all') return null;
      return pageEntry(state.tab);
    }
    function actions(q) {
      const out = [];
      const mine = myChars(), first = mine[0];
      const dice = diceOf(q);
      // the DM's table actions (ux-table.js): the session, the fight, damage, healing, conditions, Compare everyone
      if (typeof window.HandbookUXActions === 'function') { try { out.push(...window.HandbookUXActions(q)); } catch (e) { /* none */ } }
      // v81: "roll weather" rolls one of the DM's roll tables (dmscreen.js)
      if (typeof window.HandbookRollActions === 'function') { try { out.push(...window.HandbookRollActions(q)); } catch (e) { /* none */ } }
      if (dice) out.push({ k: 'roll', key: 'roll:' + dice, label: `Roll ${dice}`, sub: (() => { const t = rollTarget(); return t.camp ? `Into the ${t.camp.name} dice log${t.ch ? ' as ' + t.ch.name : ''}` : 'Only on this device'; })(), strong: true, dice });
      for (const c of mine) {
        out.push({ k: 'action', key: 'play:' + c.id, label: `Play ${c.name}`, sub: 'Open the live Play sheet: HP, statuses, dice', words: `play mode live sheet fight combat ${c.name}`, run: () => openChar(c.id, 'play') });
        out.push({ k: 'action', key: 'long:' + c.id, label: `Long rest: ${c.name}`, sub: 'The Play sheet’s Long rest: full HP, armour temp HP, and per rest and per long rest uses back', words: 'long rest sleep night recover', confirm: true, run: () => rest('long', c.id) });
        out.push({ k: 'action', key: 'short:' + c.id, label: `Short rest: ${c.name}`, sub: 'The Play sheet’s Short rest: roll your hit die for HP; per combat and per rest uses back', words: 'short rest breather hit die', confirm: true, run: () => rest('short', c.id) });
        // with the character page (ux-char.js), Sheet and Edit are one page with Level up on it, and Edit all is the old form
        const page = !!window.HandbookCharUX;
        out.push({ k: 'action', key: 'lvl:' + c.id, label: `Level up ${c.name}`, sub: page ? 'Open the character page, where Level up is' : 'Open Edit, where the Level up button is', words: 'level up levelling advance sp skill points edit', run: () => openChar(c.id, page ? 'sheet' : 'edit') });
        out.push({ k: 'action', key: 'sheet:' + c.id, label: page ? `${c.name}’s character page` : `${c.name}’s sheet`, sub: page ? 'Overview, combat, abilities, gear and story' : 'The read-only character sheet', words: 'sheet character read view page', run: () => openChar(c.id, 'sheet') });
        out.push({ k: 'action', key: 'edit:' + c.id, label: page ? `Edit all: ${c.name}` : `Edit ${c.name}`, sub: page ? 'Every section of the builder on one page' : 'The character builder', words: 'edit builder change character all', run: () => openChar(c.id, 'edit') });
      }
      const S = window.HandbookSettings;
      if (S) {
        const dark = root.dataset.resolved === 'dark';
        out.push({ k: 'action', key: 'theme', label: dark ? 'Switch to the light theme' : 'Switch to the dark theme', sub: 'Kept on this device', words: 'theme dark light night mode colours',
          run: () => { S.set({ theme: dark ? 'light' : 'dark' }); toast(dark ? 'Light theme on.' : 'Dark theme on.'); } });
        out.push({ k: 'action', key: 'text', label: 'Larger text', sub: 'Text size one step up', words: 'text size bigger larger font zoom read', run: () => { const o = ['small', 'normal', 'large', 'xl'], k = o.indexOf(S.get().text); S.set({ text: o[Math.min(o.length - 1, k + 1)] }); toast('Text size: ' + ({ small: 'small', normal: 'standard', large: 'large', xl: 'extra large' })[S.get().text]); } });
      }
      if (window.HandbookLook) out.push({ k: 'action', key: 'look', label: window.HandbookLook.get() === 'new' ? 'Use the old look (the tome)' : 'Use the new look (Table Companion)', sub: 'Change the style of the site. Kept on this device.', words: 'look style tome parchment companion', run: () => { const v = window.HandbookLook.get() === 'new' ? 'old' : 'new'; window.HandbookLook.set(v); toast(v === 'new' ? 'Table Companion look on.' : 'Tome look on.'); } });
      const here = currentEntry();
      if (here) out.push({ k: 'action', key: 'pinpage', label: isPinned(here) ? `Unpin ${here.label}` : `Pin ${here.label}`, sub: 'Pinned pages sit in the menu, on Home and at the top of search', words: 'pin this page favourite bookmark star save unpin', run: () => togglePin(here) });
      out.push({ k: 'action', key: 'oldlayout', label: 'Use the old layout', sub: 'Tabs along the top, as before. Reloads the page.', words: 'layout old classic tabs', run: () => { try { localStorage.setItem(KEY, 'old'); } catch (e) {} location.reload(); } });
      if (first) out.push({ k: 'action', key: 'dicelog', label: 'Open the dice roller', sub: `On ${first.name}’s Play sheet`, words: 'dice roller roll log', run: () => openChar(first.id, 'play') });
      return out;
    }
    const pageRows = () => PAGES.filter(pageVisible).map(p => ({ k: 'page', key: 'page:' + p.tab, id: p.tab, label: p.label, sub: (GROUP.find(g => g.g === p.g) || { label: 'More' }).label, words: p.words }));
    let beastT = 0, beastTries = 0;
    function collect(q) {
      const out = [];
      const sec = (label, list) => { if (list.length) out.push({ head: true, label }, ...list); };
      const want = s => palScope === 'all' || palScope === s;
      const qt = q.trim();
      if (!qt) {
        // nothing typed: what you pinned, where you've been, your characters and a suggestion or two
        sec('Pinned', want('book') || palScope === 'all' ? pins.map(entryRow) : []);
        sec('Recently viewed', want('book') || palScope === 'all' ? recent.filter(r => !isPinned(r)).slice(0, 8).map(entryRow) : []);
        if (want('char')) sec('Your characters', myChars().map(c => ({ k: 'char', key: 'char:' + c.id, id: c.id, label: c.name, sub: 'Character', mine: true })));
        if (palScope === 'action') sec('Actions', actions(''));
        else if (palScope === 'all') sec('Try', [{ k: 'action', key: 'hint-roll', label: 'Roll d20', sub: 'Type “roll” and any dice, like 2d6+3', run: () => { palIn.value = 'roll d20'; draw(); }, keep: true }, ...actions('').filter(a => /^long:/.test(a.key)).slice(0, 1)]);
        if (palScope === 'page') sec('Pages', pageRows());
        return out;
      }
      const acts = want('action') ? actions(qt).map(a => ({ ...a, s: a.strong ? 500 : wordScore(qt, a.label, a.words) })).filter(a => a.s >= 0).sort((a, b) => b.s - a.s) : [];
      const strong = acts.filter(a => a.strong || (palScope === 'all' && a.s >= 40 && /rest|roll|play|level/i.test(qt)));
      sec('Do it', strong.slice(0, 4));
      if (want('char')) sec('Characters', (chars || []).map(c => ({ k: 'char', key: 'char:' + c.id, id: c.id, label: c.name, sub: c.mine ? 'Your character' : 'Character', mine: c.mine, s: wordScore(qt, c.name, 'character sheet') })).filter(c => c.s >= 0).sort((a, b) => b.s - a.s).slice(0, 5));
      if (want('page')) sec('Pages', pageRows().map(p => ({ ...p, s: wordScore(qt, p.label, p.words) })).filter(p => p.s >= 0).sort((a, b) => b.s - a.s).slice(0, palScope === 'page' ? 40 : 4));
      if (want('book')) {
        const R = H.search(qt);
        const items = R.items.slice(0, palScope === 'book' ? 60 : 24);
        // a status matched by name: first, with its effect in the row itself (phones have no preview pane)
        const st = STAT().filter(s => (s.names || [s.name]).some(n => norm(n).startsWith(norm(qt)))).slice(0, 2).map(s => ({ k: 'status', key: 'st:' + s.id, label: s.name, sub: `Status effect: ${s.effect}`, s }));
        sec(R.corrected ? `Handbook (for “${R.corrected}”)` : 'Handbook', [...st, ...items.map(i => ({ k: 'item', key: 'item:' + i.id, id: i.id, item: i, label: i.name, sub: H.cardSub(i), type: i.type }))]);
        const A = M().Atlas, B = M().Beast;
        const ah = A && A.siteHits ? A.siteHits(qt) || [] : [];
        sec('Atlas', ah.slice(0, 5).map(r => ({ k: 'atlas', key: 'at:' + r.id, id: r.id, label: r.name, sub: `Atlas${r.region ? ' · ' + r.region : ''}` })));
        const bhRaw = isDM() && B && B.siteHits ? B.siteHits(qt) : null;
        // the bestiary loads on first use: look again shortly, while the search box is still open
        if (bhRaw == null && isDM() && beastTries < 12) { clearTimeout(beastT); beastT = setTimeout(() => { beastTries++; if (pal && pal.open && palIn.value.trim()) draw(); }, 600); }
        const bh = bhRaw || [];
        sec('Bestiary (DM only)', bh.slice(0, 5).map((h, n) => ({ k: 'beast', key: 'bs:' + n + ':' + (h.name || ''), hit: h, label: h.name || (h.m && h.m.name) || 'Monster', sub: 'Bestiary' })));
      }
      sec('Actions', acts.filter(a => !strong.includes(a)).slice(0, palScope === 'action' ? 30 : 3));
      if (want('book')) out.push({ head: true, label: '' }, { k: 'all', key: 'all', label: `See every result for “${qt}”`, sub: 'The full results page, with filters' });
      return out;
    }
    function entryRow(e) { return { k: e.k, key: e.k + ':' + e.id, id: e.id, item: e.k === 'item' ? DB.byId.get(e.id) : null, label: e.label, sub: e.sub, entry: e, mine: e.k === 'char' && myChars().some(c => c.id === e.id) }; }
    const KIND_ICON = { item: 'book', status: 'bolt', page: 'page', char: 'char', action: 'bolt', roll: 'dice', atlas: 'page', beast: 'page', all: 'search' };
    function draw() {
      const q = palIn.value;
      for (const b of pal.querySelectorAll('.ux-scope')) b.setAttribute('aria-pressed', String(b.dataset.s === palScope));
      rows = collect(q);
      const tokens = norm(q).split(' ').filter(Boolean);
      let n = -1;
      palList.replaceChildren(...rows.map(r => {
        if (r.head) return r.label ? el('div', { class: 'ux-pal-h', role: 'presentation' }, r.label) : el('div', { class: 'ux-pal-sep', role: 'presentation' });
        n++;
        const idx = n;
        const badge = r.k === 'item' && r.item ? el('span', { class: 'badge ' + r.item.type }, TYPE_ONE[r.item.type]) : null;
        const extra = r.k === 'char' ? el('span', { class: 'ux-row-acts' },
          ...(r.mine ? [['play', 'Play']] : []).concat([['sheet', 'Sheet'], ['edit', 'Edit']]).map(([m, t]) => el('button', { type: 'button', class: 'ux-mini', tabindex: '-1', 'aria-label': `${t}: ${r.label}`, onclick: e => { e.stopPropagation(); closePalette(true); openChar(r.id, m); } }, t))) : null;
        const confirmNow = confirmKey && confirmKey === r.key;
        const spell = r.k === 'item' && r.item && r.item.type === 'spell';
        return el('div', { class: 'ux-row' + (spell ? ' sch' : '') + (confirmNow ? ' confirm' : ''), role: 'option', id: 'ux-opt-' + idx, 'data-n': idx, 'aria-selected': 'false',
          style: spell ? H.schoolStyle(r.item.school) : null,
          onmousemove: () => { if (act !== idx) { act = idx; paintActive(false); } }, onclick: () => { act = idx; runRow(r); } },
          spell ? H.sigil(r.item.school, 'sm') : ico(KIND_ICON[r.k] || 'page', 'ux-row-i'),
          el('span', { class: 'ux-row-t' }, el('span', { class: 'ux-row-n', html: H.highlight(confirmNow ? `Press Enter again to confirm: ${r.label}` : r.label, confirmNow ? [] : tokens) }), r.sub ? el('span', { class: 'ux-row-s' }, confirmNow ? 'Esc to cancel' : r.sub) : null),
          badge, extra, (r.entry && isPinned(r.entry)) ? ico('star', 'ux-row-pin') : null);
      }));
      if (!rows.some(r => !r.head)) palList.append(el('div', { class: 'ux-pal-empty', role: 'status' }, el('strong', {}, 'Nothing found'), palScope !== 'all' ? el('button', { type: 'button', class: 'linkbtn', onclick: () => { palScope = 'all'; draw(); palIn.focus(); } }, 'Look everywhere instead') : 'Try fewer letters, or a different word.'));
      const total = rows.filter(r => !r.head).length;
      if (act >= total) act = 0;
      paintActive(true);
    }
    function paintActive(scroll) {
      const opts = palList.querySelectorAll('[role=option]');
      opts.forEach((o, k) => o.setAttribute('aria-selected', String(k === act)));
      const cur = opts[act];
      if (cur) palIn.setAttribute('aria-activedescendant', cur.id); else palIn.removeAttribute('aria-activedescendant');
      if (cur && scroll) cur.scrollIntoView({ block: 'nearest' });
      const r = rows.filter(x => !x.head)[act];
      if (!r) { palPrev.replaceChildren(); return; }
      if (['item', 'status', 'page', 'char', 'action', 'roll'].includes(r.k)) {
        const ref = r.k === 'item' ? { k: 'item', item: r.item || DB.byId.get(r.id) } : r.k === 'status' ? { k: 'status', s: r.s } : r;
        if (ref.k === 'item' && !ref.item) { palPrev.replaceChildren(); return; }
        palPrev.replaceChildren(preview(ref, { actions: false }));
      } else palPrev.replaceChildren(el('div', { class: 'ux-prev' }, el('h3', { class: 'ux-prev-t' }, r.label), r.sub ? el('p', { class: 'ux-prev-d' }, r.sub) : null));
    }
    async function runRow(r) {
      if (r.k === 'roll') {
        r.label = `Rolling ${r.dice}…`; paintActive(false);
        const res = await roll(r.dice);
        r.result = res; r.label = `Roll ${r.dice}: ${res.total}`;
        const o = palList.querySelector(`[data-n="${act}"] .ux-row-n`); if (o) o.textContent = r.label;
        paintActive(false); return;   // stays open, so you can roll again
      }
      if (r.keep && r.run) { r.run(); return; }
      if (r.confirm && confirmKey !== r.key) { confirmKey = r.key; draw(); return; }
      confirmKey = '';
      const from = palFrom && palFrom.sel !== '#q' ? palFrom : null;   // where the drawer gives focus back to
      closePalette(true);
      if (r.k === 'item' && r.item) openEntry(itemEntry(r.item), null, from);
      else if (r.k === 'status') openStatus(r.s, from);
      else if (r.k === 'page') openEntry({ k: 'page', id: r.id });
      else if (r.k === 'char') openChar(r.id, r.mine ? 'play' : 'sheet');
      else if (r.entry) openEntry(r.entry, null, from);
      else if (r.k === 'atlas') go({ tab: 'atlas', ent: r.id, q: '', qin: '' }, true);
      else if (r.k === 'beast') { const B = M().Beast; const c = B && B.hitCard ? B.hitCard(r.hit, palIn.value) : null; if (c) c.click(); }
      else if (r.k === 'all') go({ tab: 'all', q: palIn.value.trim(), qin: '', sel: null }, true);
      else if (r.run) r.run();
    }

    /* ---------- keys: Ctrl/Cmd+K or / opens the search box from anywhere ---------- */
    window.addEventListener('keydown', e => {
      const a = document.activeElement || {};
      const typing = /INPUT|SELECT|TEXTAREA/.test(a.tagName || '') || a.isContentEditable;
      if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey) && !e.altKey) { e.preventDefault(); e.stopPropagation(); if (pal && pal.open) closePalette(); else openPalette(); return; }
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && (!typing || a.id === 'q') && !(pal && pal.open)) { e.preventDefault(); e.stopPropagation(); openPalette(); return; }
      if (e.key === 'Escape' && peekEl) { e.stopPropagation(); closePeek(); return; }
      // Esc anywhere closes the drawer first (inside it, its own handler does the same)
      if (e.key === 'Escape' && drawer && !drawer.hidden && !(pal && pal.open) && !(map && map.open) && !document.querySelector('dialog[open]')) { e.stopPropagation(); e.preventDefault(); closeDrawer(); }
    }, true);
    // the header's search box opens the search box, carrying anything typed
    function wireHeader() {
      const q = $('#q'), lab = q && q.closest('.search');
      if (!q || q._ux) return;
      q._ux = true;
      q.setAttribute('placeholder', 'Search or jump to…'); q.setAttribute('readonly', ''); q.setAttribute('aria-haspopup', 'dialog');
      q.setAttribute('aria-label', 'Search the handbook, pages and characters, or do something (' + (MAC ? 'Command' : 'Control') + ' K)');
      const open = e => { if (e) e.preventDefault(); openPalette(state.tab === 'all' ? state.q : ''); };
      q.addEventListener('click', open);
      q.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); e.stopImmediatePropagation(); open(); }
        else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); openPalette(e.key); }
      }, true);
      const kbd = lab && lab.querySelector('kbd'); if (kbd) kbd.textContent = MAC ? '⌘ K' : 'Ctrl K';
      // a button that folds the side menu away (wide screens): the tabs along the top come back
      const inner = $('.top-inner');
      if (inner && !$('#ux-sidebtn')) inner.prepend(el('button', { type: 'button', id: 'ux-sidebtn', class: 'ux-sidebtn', 'aria-label': 'Side menu', 'aria-controls': 'ux-side', title: 'Show or hide the side menu',
        onclick: () => { const off = !document.body.classList.contains('ux-side-off'); document.body.classList.toggle('ux-side-off', off); store.set('hb-ux-side-off', off); syncSideBtn(); sig = ''; drawNav(); placeDrawer(); toast(off ? 'Side menu hidden: the tabs are back along the top.' : 'Side menu shown.'); }, html: ICON.side }));
      if (store.get('hb-ux-side-off', false)) document.body.classList.add('ux-side-off');
      syncSideBtn();
    }
    function syncSideBtn() { const b = $('#ux-sidebtn'); if (b) b.setAttribute('aria-expanded', String(!document.body.classList.contains('ux-side-off'))); }

    /* ================= side menu (wide screens) and the site map sheet (phones) ================= */
    let side = null, sig = '', shut = store.get('hb-ux-shut', {});
    function navLink(p) {
      const on = p.tab === state.tab || (p.tab === 'beast' && VOLS.includes(state.tab)) || (p.tab === 'all' && state.tab === 'all' && !state.q);
      return el('a', { class: 'ux-nav-a', href: '#' + (p.tab === 'all' ? '' : 'tab=' + p.tab), 'aria-current': on ? 'page' : null, 'data-uxk': 'p:' + p.tab,
        onclick: e => { e.preventDefault(); closeMap(); if (p.tab === 'all') goHome(); else goTab(p.tab); } },
        el('span', { class: 'ux-nav-l' }, p.label),
        FKEYS[p.tab] && filt[p.tab] && filterSummary(p.tab) ? el('span', { class: 'ux-nav-f', title: 'Opens with your last filters' }, filterSummary(p.tab)) : null);
    }
    function filterSummary(tab) {
      const f = filt[tab] || {};
      if (tab === 'spell') return [f.school && f.school.replace(/ Magic\b.*/, ''), f.tier ? 'T' + f.tier : ''].filter(Boolean).join(' ') || (f.source || f.kind ? 'filtered' : '');
      if (tab === 'subclass') return f.subClass || '';
      if (tab === 'class') return f.classCat || '';
      return '';
    }
    function entryLink(e, cls) {
      const on = (e.k === 'item' && state.sel === e.id) || (e.k === 'char' && state.tab === 'chars' && state.char === e.id) || (e.k === 'page' && state.tab === e.id);
      const href = e.k === 'item' ? '#tab=' + (DB.byId.get(e.id) || { type: 'all' }).type + '&item=' + encodeURIComponent(e.id) : e.k === 'char' ? '#tab=chars&char=' + encodeURIComponent(e.id) : '#tab=' + e.id;
      return el('a', { class: 'ux-nav-a ' + (cls || ''), href, 'aria-current': on ? 'page' : null, 'data-uxk': e.k + ':' + e.id, title: e.sub || null,
        onclick: ev => { ev.preventDefault(); closeMap(); openEntry(e); } }, el('span', { class: 'ux-nav-l' }, e.label), e.sub ? el('span', { class: 'ux-nav-s' }, e.sub.split(' · ')[0]) : null);
    }
    function group(key, label, kids, open) {
      if (!kids.length) return null;
      const isShut = shut[key] != null ? shut[key] : !open;
      const id = 'ux-g-' + key + '-' + (++groupSeq);
      return el('section', { class: 'ux-nav-g' + (isShut ? ' shut' : '') },
        el('h2', { class: 'ux-nav-h' }, el('button', { type: 'button', 'aria-expanded': String(!isShut), 'aria-controls': id, 'data-uxk': 'g:' + key,
          onclick: () => { shut[key] = !isShut; store.set('hb-ux-shut', shut); sig = ''; drawNav(); } }, el('span', {}, label), ico('chev', 'ux-nav-chev'))),
        el('div', { class: 'ux-nav-items', id, hidden: isShut }, ...kids));
    }
    let groupSeq = 0;
    function siteMap(where) {
      const cur = groupOf(state.tab);
      const charRows = myChars().slice(0, 4).map(c => el('div', { class: 'ux-nav-char' },
        el('a', { class: 'ux-nav-a', href: '#tab=chars&char=' + c.id, 'aria-current': state.tab === 'chars' && state.char === c.id ? 'page' : null, 'data-uxk': 'c:' + c.id, onclick: e => { e.preventDefault(); closeMap(); openChar(c.id); } }, ico('char'), el('span', { class: 'ux-nav-l' }, c.name)),
        el('button', { type: 'button', class: 'ux-mini', 'data-uxk': 'cp:' + c.id, 'aria-label': `Play ${c.name}`, onclick: () => { closeMap(); openChar(c.id, 'play'); } }, 'Play')));
      return [
        pins.length ? group('pins', 'Pinned', pins.map(p => entryLink(p, 'pin')), true) : null,
        charRows.length ? group('chars', 'Your characters', charRows, true) : null,
        ...GROUP.filter(g => !g.dm || isDM()).map(g => group(g.g, g.label, PAGES.filter(p => p.g === g.g && pageVisible(p)).map(navLink), g.g !== 'site' || (cur && cur.g === 'site'))),
        recent.length ? group('recent', 'Recently viewed', recent.filter(r => !isPinned(r)).slice(0, where === 'map' ? 6 : 5).map(r => entryLink(r, 'rec')), where !== 'map') : null,
        el('div', { class: 'ux-nav-foot' },
          el('a', { class: 'ux-nav-a', href: '#tab=settings', 'aria-current': state.tab === 'settings' ? 'page' : null, onclick: e => { e.preventDefault(); closeMap(); H.openSettings(); } }, 'Settings'),
          el('a', { class: 'ux-nav-a', href: '#tab=book', 'aria-current': state.tab === 'book' ? 'page' : null, onclick: e => { e.preventDefault(); closeMap(); goTab('book'); } }, 'Print')),
      ].filter(Boolean);
    }
    function drawNav() {
      // the side menu exists only where it shows: on narrower screens a hidden copy would only get in the way
      if (!wide() || document.body.classList.contains('ux-side-off')) {
        if (side) { side.remove(); side = null; sig = ''; }
        if (map && map.open) map.querySelector('.ux-map-nav').replaceChildren(...siteMap('map'));
        return;
      }
      if (!side) {
        side = el('aside', { id: 'ux-side', class: 'ux-side', 'aria-label': 'Site menu' });
        document.body.prepend(side);
      }
      const s = [state.tab, state.sel, state.char, state.q ? 1 : 0, JSON.stringify(pins), JSON.stringify(recent.slice(0, 6)), (chars || []).length, isDM(), JSON.stringify(filt), JSON.stringify(shut), M().Finals && M().Finals.visible(), M().Notes && M().Notes.user && M().Notes.user() ? 1 : 0].join('|');
      if (s === sig) return;
      sig = s;
      const fa = document.activeElement, fk = fa && side.contains(fa) ? fa.getAttribute('data-uxk') : null;
      const brand = el('a', { class: 'ux-brand', href: '#', onclick: e => { e.preventDefault(); goHome(); } },
        el('span', { class: 'ux-brand-mark', 'aria-hidden': 'true', html: ($('.brand svg') || { outerHTML: '' }).outerHTML }), el('span', {}, 'Player’s Handbook'));
      side.replaceChildren(brand,
        el('button', { type: 'button', class: 'ux-findbtn', 'data-uxk': 'find', onclick: () => openPalette() }, ico('search'), el('span', {}, 'Find anything'), el('kbd', {}, MAC ? '⌘K' : 'Ctrl K')),
        el('nav', { class: 'ux-nav', 'aria-label': 'Sections' }, ...siteMap('side')));
      if (fk) { const n = side.querySelector(`[data-uxk="${CSS.escape(fk)}"]`); if (n) n.focus({ preventScroll: true }); }
      if (map && map.open) map.querySelector('.ux-map-nav').replaceChildren(...siteMap('map'));
    }

    /* phones: the bottom bar (Home, Character, Find, Handbook, Menu) */
    let bar = null, map = null, barSig = '';
    function drawBar() {
      if (!bar) { bar = el('nav', { id: 'ux-bar', class: 'ux-bar', 'aria-label': 'Main' }); document.body.append(bar); }
      const g = groupOf(state.tab);
      const mine = myChars();
      const bookTab = store.get('hb-ux-booktab', 'race');
      const onMenu = !!(map && map.open) || !!(g && g.g !== 'book' && g.g !== 'table') || ['settings', 'book'].includes(state.tab);
      const s = [state.tab, state.q ? 1 : 0, mine.map(c => c.name).join(','), bookTab, onMenu].join('|');
      if (s === barSig && bar.childElementCount) return;
      barSig = s;
      const fk = document.activeElement && bar.contains(document.activeElement) ? document.activeElement.dataset.k : null;
      const b = (key, label, icon, on, fn, cls, aria) => el('button', { type: 'button', class: 'ux-bar-b' + (cls ? ' ' + cls : ''), 'aria-current': on ? 'page' : null, 'aria-label': aria || null, 'data-k': key, onclick: fn }, ico(icon), el('span', {}, label));
      bar.replaceChildren(
        b('home', 'Home', 'home', state.tab === 'all' && !state.q, goHome),
        b('char', mine.length === 1 ? mine[0].name.split(' ')[0] : 'Characters', 'char', state.tab === 'chars', () => { if (mine.length === 1) openChar(mine[0].id); else goTab('chars'); }, '', mine.length === 1 ? `${mine[0].name}: your character` : null),
        b('find', 'Find', 'search', false, () => openPalette(), 'find', 'Find anything'),
        b('book', 'Handbook', 'book', !!(g && g.g === 'book'), () => goTab(bookTab)),
        b('menu', 'Menu', 'menu', onMenu, openMap, '', 'Menu: every page'));
      if (fk) { const n = bar.querySelector(`[data-k="${fk}"]`); if (n) n.focus({ preventScroll: true }); }
    }
    function openMap() {
      if (!map) {
        map = el('dialog', { class: 'ux-map', 'aria-labelledby': 'ux-map-h', onclick: e => { if (e.target === map) closeMap(); }, onclose: () => { map.querySelector('.ux-map-nav').replaceChildren(); barSig = ''; drawBar(); } },
          el('div', { class: 'ux-map-box' },
            el('div', { class: 'ux-map-head' }, el('h2', { id: 'ux-map-h' }, 'Every page'), el('button', { type: 'button', class: 'ux-pal-x', 'aria-label': 'Close the menu', onclick: () => closeMap(), html: ICON.close })),
            el('button', { type: 'button', class: 'ux-findbtn', onclick: () => { closeMap(); openPalette(); } }, ico('search'), el('span', {}, 'Find anything')),
            el('nav', { class: 'ux-nav ux-map-nav', 'aria-label': 'Every page' })));
        document.body.append(map);
      }
      map.querySelector('.ux-map-nav').replaceChildren(...siteMap('map'));
      map.showModal();
    }
    function closeMap() { if (map && map.open) map.close(); }
    // crossing the wide-screen line draws or drops the side menu
    matchMedia('(min-width: 1100px)').addEventListener('change', () => { sig = ''; crumbSig = ''; drawNav(); drawCrumbs(); });

    /* ---------- the context strip: one optional slot directly above the phone bar (see the note at the top) ---------- */
    let strip = null, stripNode = null;
    function setStrip(node) {
      if (!strip) {
        strip = el('div', { id: 'ux-strip', class: 'ux-strip', hidden: true });
        document.body.append(strip);
        if (window.ResizeObserver) new ResizeObserver(() => root.style.setProperty('--ux-strip-h', (strip.hidden ? 0 : strip.offsetHeight) + 'px')).observe(strip);
      }
      stripNode = node && node.nodeType === 1 ? node : null;
      strip.replaceChildren(...(stripNode ? [stripNode] : []));
      strip.hidden = !stripNode;
      document.body.classList.toggle('ux-has-strip', !!stripNode);
      root.style.setProperty('--ux-strip-h', (stripNode ? strip.offsetHeight : 0) + 'px');
      return !!stripNode;
    }

    /* ================= breadcrumbs, with a pin ================= */
    let crumbs = null, crumbSig = '';
    function trail() {
      const T = [];
      const home = { label: 'Home', fn: goHome };
      const i = state.sel && DB.byId.get(state.sel);
      if (state.tab === 'all') { if (!state.q) return []; return [home, { label: `Search: “${state.q}”` }]; }
      const p = pageOf(state.tab), g = groupOf(state.tab);
      T.push(home);
      if (g) T.push({ label: g.label, fn: phone() ? openMap : null, menu: true });
      const pageCrumb = { label: p ? p.label : TYPE_LABEL[state.tab] || state.tab, fn: () => goTab(state.tab, FKEYS[state.tab] ? null : {}) };
      if (state.tab === 'spell') {
        T.push({ ...pageCrumb, fn: () => go({ tab: 'spell', school: '', tier: 0, source: '', kind: '', sel: null, q: '', cmp: '' }, true) });
        const sc = state.school || (i && i.type === 'spell' ? i.school : '');
        if (sc) T.push({ label: sc, fn: () => go({ tab: 'spell', school: sc, tier: 0, sel: null, q: '', cmp: '' }, true) });
        const tier = state.tier || (i && i.type === 'spell' ? i.tier : 0);
        if (sc && tier) T.push({ label: `Tier ${tier}`, fn: () => go({ tab: 'spell', school: sc, tier, sel: null, q: '' }, true) });
        if (state.cmp) T.push({ label: 'Compare subclasses' });
      } else if (state.tab === 'subclass') {
        T.push({ ...pageCrumb, fn: () => go({ tab: 'subclass', subClass: '', sel: null, q: '' }, true) });
        const cn = state.subClass || (i && i.className);
        if (cn) T.push({ label: cn, fn: () => go({ tab: 'subclass', subClass: cn, sel: null, q: '' }, true) });
        if (i && i.group && i.group.title !== cn) T.push({ label: i.group.title });
      } else if (state.tab === 'class') {
        T.push({ ...pageCrumb, fn: () => go({ tab: 'class', classCat: '', sel: null, q: '' }, true) });
        const cat = state.classCat || (i && i.category);
        if (cat) T.push({ label: cat, fn: () => go({ tab: 'class', classCat: cat, sel: null, q: '' }, true) });
      } else if (state.tab === 'race') {
        T.push({ ...pageCrumb, fn: () => go({ tab: 'race', sel: null, q: '' }, true) });
        if (i && i.group) T.push({ label: i.group });
      } else if (DOC_TYPES.includes(state.tab)) {
        T.push({ ...pageCrumb, fn: () => go({ tab: state.tab, sel: null, q: '' }, true) });
        if (i && i.chapter && i.chapter !== i.name) { const ch = DB.byId.get(`${i.type}/${slug(i.chapter)}`); T.push({ label: i.chapter, fn: ch ? () => go({ sel: ch.id }, true) : null }); }
      } else if (state.tab === 'chars') {
        T.push({ ...pageCrumb, fn: () => go({ tab: 'chars', char: '', sel: null }, true) });
        if (state.char === 'new') T.push({ label: 'New character' });
        else if (state.char) {
          const c = (chars || []).find(x => x.id === state.char);
          T.push({ label: c ? c.name : state.char === 'party' ? 'Compare everyone' : 'Character', fn: null });
          const v = document.querySelector('#detail .cc-seg-b[role="tab"][aria-selected="true"]');
          if (v) T.push({ label: v.textContent.trim() });
        }
      } else T.push(pageCrumb);
      if (i && state.tab !== 'chars') T.push({ label: i.name });
      return T;
    }
    function drawCrumbs() {
      if (!crumbs) { crumbs = el('nav', { id: 'ux-crumbs', class: 'ux-crumbs', 'aria-label': 'You are here' }); $('#main').before(crumbs); }
      const T = trail();
      const e = currentEntry();
      const s = T.map(t => t.label + (t.fn ? '+' : '')).join('›') + '|' + (e ? e.k + e.id + isPinned(e) : '') + '|' + phone();
      if (s !== crumbSig) {
        crumbSig = s;
        const fk = document.activeElement && crumbs.contains(document.activeElement) ? (document.activeElement.classList.contains('ux-pin') ? 'pin' : document.activeElement.textContent) : null;
        crumbs.hidden = !T.length;
        if (!T.length) crumbs.replaceChildren();
        else crumbs.replaceChildren(el('ol', {}, ...T.map((t, k) => el('li', {},
          k === T.length - 1 ? el('span', { 'aria-current': 'location' }, t.label)
            : t.fn ? el('a', { href: '#', onclick: ev => { ev.preventDefault(); t.fn(); } }, t.label) : el('span', { class: t.menu ? 'ux-crumb-g' : 'ux-crumb-t' }, t.label)))),
          e ? el('button', { type: 'button', class: 'ux-pin', 'aria-pressed': String(isPinned(e)), title: isPinned(e) ? `Unpin ${e.label}` : `Pin ${e.label} to the menu, Home and search`, onclick: () => togglePin(e) }, ico('star'), el('span', {}, isPinned(e) ? 'Pinned' : 'Pin')) : null);
        if (fk) { const n = fk === 'pin' ? crumbs.querySelector('.ux-pin') : [...crumbs.querySelectorAll('a')].find(a => a.textContent === fk); if (n) n.focus({ preventScroll: true }); }
      }
      // phones: the reading page covers the screen, so it carries a short trail and the pin itself
      const pane = $('#detail');
      if (pane && !pane.classList.contains('placeholder') && pane.querySelector('.d-title') && !pane.querySelector('.ux-pcrumbs') && T.length > 2) {
        const back = pane.querySelector(':scope > .back');
        const pc = el('div', { class: 'ux-pcrumbs' }, el('span', { class: 'ux-pc-t' }, T.slice(1, -1).map(t => t.label).join(' › ')),
          e ? el('button', { type: 'button', class: 'ux-pin', 'aria-pressed': String(isPinned(e)), 'aria-label': isPinned(e) ? `Unpin ${e.label}` : `Pin ${e.label}`, onclick: () => togglePin(e) }, ico('star')) : null);
        if (back) back.after(pc); else pane.prepend(pc);
      }
    }

    /* ================= long entries: a contents bar that follows you, with find on this page ================= */
    function addToc() {
      const pane = $('#detail');
      if (!pane || pane.classList.contains('placeholder') || pane.querySelector('.ux-toc') || state.tab === 'chars') return;   // a character has its own section chips
      const title = pane.querySelector('.d-title');
      if (!title) return;
      const hs = [...pane.querySelectorAll('.prose h3[id], .prose h4[id], .lore-sec > h2')];
      const long = pane.scrollHeight > pane.clientHeight * 1.6 || hs.length >= 3;
      if (!long) return;
      const key = state.tab + '|' + state.sel;
      if (tocKeep.key !== key) tocKeep = { key, q: '', open: false, focus: false, at: 0 };
      const keep = tocKeep;
      const list = el('ol', { class: 'ux-toc-list', id: 'ux-toc-list', hidden: true }, ...hs.map(h => el('li', { class: h.tagName === 'H4' ? 'sub' : '' }, el('button', { type: 'button', onclick: () => { list.hidden = true; tg.setAttribute('aria-expanded', 'false'); jump(h); } }, h.textContent))));
      const cur = el('span', { class: 'ux-toc-cur' }, 'Jump to a section');
      const tg = el('button', { type: 'button', class: 'ux-toc-btn', 'aria-expanded': 'false', 'aria-controls': 'ux-toc-list', hidden: !hs.length, onclick: () => { list.hidden = !list.hidden; keep.open = !list.hidden; tg.setAttribute('aria-expanded', String(!list.hidden)); } },
        el('span', { class: 'k' }, `Contents · ${hs.length}`), cur, ico('chev', 'ux-toc-chev'));
      const info = el('span', { class: 'ux-find-n', 'aria-live': 'polite' });
      let hits = [], hk = -1;
      const find = el('input', { type: 'search', class: 'ux-find', placeholder: 'Find on this page', 'aria-label': 'Find on this page', enterkeyhint: 'next',
        oninput: () => { keep.q = find.value; keep.at = find.selectionStart; hits = mark(pane, find.value); hk = hits.length ? 0 : -1; info.textContent = find.value.trim().length > 1 ? (hits.length ? `1 of ${hits.length}` : 'None') : ''; if (hits[0]) showHit(hits[0]); },
        onfocus: () => { keep.focus = true; }, onblur: () => { if (find.isConnected) keep.focus = false; },
        onkeydown: e => {
          if (e.key === 'Enter' && hits.length) { e.preventDefault(); hk = (hk + (e.shiftKey ? -1 : 1) + hits.length) % hits.length; info.textContent = `${hk + 1} of ${hits.length}`; showHit(hits[hk]); }
          if (e.key === 'Escape' && find.value) { e.stopPropagation(); find.value = ''; keep.q = ''; mark(pane, ''); info.textContent = ''; }
        } });
      const bar = el('div', { class: 'ux-toc', role: 'navigation', 'aria-label': 'On this page' }, el('div', { class: 'ux-toc-row' }, tg, el('label', { class: 'ux-find-w' }, ico('search'), find, info)), list);
      title.after(bar);
      // the page was redrawn while you were using its contents bar: it comes back as you left it
      if (keep.open && hs.length) { list.hidden = false; tg.setAttribute('aria-expanded', 'true'); }
      if (keep.q) {
        find.value = keep.q; hits = mark(pane, keep.q); hk = hits.length ? 0 : -1;
        info.textContent = keep.q.trim().length > 1 ? (hits.length ? `1 of ${hits.length}` : 'None') : '';
      }
      if (keep.focus) { find.focus({ preventScroll: true }); try { find.setSelectionRange(keep.at, keep.at); } catch (e) { /* fine */ } }
      const showHit = r => { const n = r.startContainer.parentElement; if (n) n.scrollIntoView({ block: 'center' }); if (window.CSS && CSS.highlights && window.Highlight) CSS.highlights.set('ux-find-cur', new Highlight(r)); };
      const jump = h => { h.scrollIntoView({ block: 'start', behavior: reduce() ? 'auto' : 'smooth' }); h.classList.remove('flash'); void h.offsetWidth; h.classList.add('flash'); };
      if (hs.length) {
        const spy = () => {
          const top = bar.getBoundingClientRect().bottom + 8;
          let on = null; for (const h of hs) { if (h.getBoundingClientRect().top <= top) on = h; else break; }
          cur.textContent = on ? on.textContent : 'Jump to a section';
          list.querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-current', String(hs[k] === on)));
        };
        const ov = getComputedStyle(pane).overflowY;
        const scroller = ov === 'auto' || ov === 'scroll' ? pane : window;
        const onScroll = () => { if (!bar.isConnected) { scroller.removeEventListener('scroll', onScroll); return; } cancelAnimationFrame(spy.r); spy.r = requestAnimationFrame(spy); };
        scroller.addEventListener('scroll', onScroll, { passive: true });
      }
    }
    let tocKeep = { key: '' };
    function mark(scope, q) {
      if (!(window.CSS && CSS.highlights && window.Highlight)) return [];
      CSS.highlights.delete('ux-find'); CSS.highlights.delete('ux-find-cur');
      const needle = q.trim().toLowerCase(); if (needle.length < 2) return [];
      const ranges = [];
      const w = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('.ux-toc, .back, .ux-pcrumbs') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
      while (w.nextNode()) {
        const t = w.currentNode, s = t.nodeValue.toLowerCase(); let k = s.indexOf(needle);
        while (k >= 0 && ranges.length < 500) { const r = new Range(); r.setStart(t, k); r.setEnd(t, k + needle.length); ranges.push(r); k = s.indexOf(needle, k + needle.length); }
      }
      if (ranges.length) CSS.highlights.set('ux-find', new Highlight(...ranges));
      return ranges;
    }

    /* ================= list pages: a filter box for the list, and the filters you've set, as chips ================= */
    let listFocus = null;
    function listTools() {
      const f = $('#filters'); if (!f) return;
      const LIST = ['race', 'class', 'subclass', 'spell', 'adv', 'god', 'patch'];
      if (!LIST.includes(state.tab) || state.cmp) return;
      const what = { race: 'races', class: 'classes', subclass: 'subclasses', spell: state.school ? state.school.replace(/ Magic\b/, '') + ' spells' : 'spells', adv: 'the rules', god: 'the gods', patch: 'patch notes' }[state.tab];
      let t = 0;
      const inp = el('input', { type: 'search', class: 'ux-listq', value: state.q, placeholder: `Filter ${what}…`, 'aria-label': `Filter ${what}`, autocomplete: 'off', spellcheck: 'false',
        oninput: e => { listFocus = e.target.selectionStart; clearTimeout(t); const v = e.target.value; t = setTimeout(() => go({ q: v }, false), 140); },
        onkeydown: e => { if (e.key === 'Escape' && e.target.value) { e.stopPropagation(); e.target.value = ''; listFocus = 0; go({ q: '' }, false); } if (e.key === 'Enter') { const first = $('#results .card'); if (first) first.click(); } },
        onblur: e => { if (e.target.isConnected) listFocus = null; } });
      f.prepend(el('label', { class: 'ux-listq-w' }, ico('search'), inp));
      if (listFocus != null) { inp.focus({ preventScroll: true }); try { inp.setSelectionRange(listFocus, listFocus); } catch (e) { /* fine */ } }
      // the filters in force, each one a chip that clears it
      const chips = [];
      const chip = (label, patch) => chips.push(el('button', { type: 'button', class: 'ux-fchip', 'aria-label': `Remove the filter ${label}`, onclick: () => go(patch, false) }, el('span', {}, label), ico('close')));
      if (state.tab === 'spell') {
        if (state.school) chip(state.school, { school: '' });
        if (state.tier) chip(`Tier ${state.tier}`, { tier: 0 });
        if (state.source) chip(state.source === '__general' ? 'School spells only' : state.source.replace(/^=/, '') + (state.source.startsWith('=') ? ' starter' : ''), { source: '' });
        if (state.kind) chip(state.kind === 'fresh' ? 'New and changed' : `Type: ${state.kind}`, { kind: '' });
      }
      if (state.tab === 'subclass' && state.subClass) chip(state.subClass, { subClass: '' });
      if (state.tab === 'class' && state.classCat) chip(state.classCat, { classCat: '' });
      if (state.tab === 'class' && state.classCx) chip(`Complexity ${state.classCx}`, { classCx: '' });
      if (state.q) chip(`“${state.q}”`, { q: '' });
      if (chips.length) {
        f.append(el('div', { class: 'ux-fchips', role: 'group', 'aria-label': 'Filters in use' }, el('span', { class: 'k' }, 'Showing'), ...chips,
          chips.length > 1 ? el('button', { type: 'button', class: 'linkbtn ux-fclear', onclick: () => go({ school: '', tier: 0, source: '', kind: '', subClass: '', classCat: '', classCx: '', q: '' }, false) }, 'Clear all') : null,
          FKEYS[state.tab] ? el('span', { class: 'ux-fmem' }, 'Remembered for next time') : null));
      }
    }

    /* ================= home: find, pinned and recent, one tap away ================= */
    function homeQuick() {
      if (state.tab !== 'all' || state.q) return;
      const box = $('#results'); if (!box || box.querySelector('.ux-home')) return;
      const chip = e => el('button', { type: 'button', class: 'ux-hchip' + (e.k === 'item' ? ' it' : ''), onclick: () => openEntry(e) }, e.k === 'item' ? null : ico(e.k === 'char' ? 'char' : 'page'), el('span', {}, e.label));
      const rec = recent.filter(r => !isPinned(r)).slice(0, 6);
      // under Tonight at the table while a session runs (ux-table.js), at the top of the home page otherwise
      const tn = box.querySelector(':scope > .ux-tn');
      (tn ? n => tn.after(n) : n => box.prepend(n))(el('section', { class: 'ux-home', 'aria-label': 'Find, pinned and recent' },
        el('button', { type: 'button', class: 'ux-hfind', onclick: () => openPalette() }, ico('search'), el('span', { class: 'l' }, 'Find a spell, rule, page or character'), el('span', { class: 'h' }, 'or roll dice, rest, open a sheet'), el('kbd', {}, MAC ? '⌘K' : 'Ctrl K')),
        pins.length ? el('div', { class: 'ux-hrow', role: 'group', 'aria-label': 'Pinned' }, el('span', { class: 'k' }, ico('star'), 'Pinned'), ...pins.slice(0, 8).map(chip)) : null,
        rec.length ? el('div', { class: 'ux-hrow', role: 'group', 'aria-label': 'Recently viewed' }, el('span', { class: 'k' }, ico('clock'), 'Recent'), ...rec.map(chip)) : null));
    }

    /* ---------- short messages ---------- */
    let toastEl = null, toastT = 0;
    function toast(msg) {
      if (!toastEl) { toastEl = el('div', { class: 'ux-toast', role: 'status', 'aria-live': 'polite' }); document.body.append(toastEl); }
      toastEl.textContent = msg; toastEl.classList.add('on');
      clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 4000);
    }

    // the layout's own parts again, without redrawing the page (which would lose a half-typed find or a scroll place)
    function refreshUX() {
      sig = ''; barSig = ''; crumbSig = '';
      drawNav(); drawBar(); drawCrumbs();
      const h = $('#results .ux-home'); if (h) { h.remove(); homeQuick(); }
    }

    /* ================= after every render ================= */
    function afterRender() {
      wireHeader();
      loadChars();
      // the page moved on (a new hash): the drawer was about the page you left
      if (drawer && !drawer.hidden && location.hash !== drawerHash) closeDrawer(true);
      // what you looked at, for Recent
      const i = state.sel && DB.byId.get(state.sel);
      if (i && state.tab !== 'chars') remember(itemEntry(i));
      else if (state.tab === 'chars' && state.char && state.char !== 'new') { const c = (chars || []).find(x => x.id === state.char); if (c) remember({ k: 'char', id: c.id, label: c.name, sub: 'Character' }); }
      else if (state.tab !== 'all' && pageOf(state.tab) && state.tab !== 'settings') remember(pageEntry(state.tab));
      if (VOLS.includes(state.tab)) store.set('hb-ux-vol', state.tab);
      if (['race', 'class', 'subclass', 'spell', 'adv', 'god', 'craft'].includes(state.tab)) store.set('hb-ux-booktab', state.tab);
      saveFilters();
      drawNav();
      drawBar();
      listTools();
      homeQuick();
      // the reading page: its contents bar, and its names as quiet links (once the page has its final size)
      cancelAnimationFrame(afterRender.raf);
      afterRender.raf = requestAnimationFrame(() => {
        drawCrumbs();
        const pane = $('#detail');
        if (pane && !pane.classList.contains('placeholder')) {
          const seen = seenIn(pane);
          pane.querySelectorAll('.prose, .sp-desc, .kv dd').forEach(p => { if (!p.dataset.uxl) { p.dataset.uxl = '1'; linkNames(p, seen); } });
          addToc();
        }
        // the sheet's and the Play sheet's quick reference: spells and classes named in their text
        document.querySelectorAll('.qr-row, .cc-sheet .prose').forEach(p => { if (!p.dataset.uxl) { p.dataset.uxl = '1'; linkNames(p, new Set()); } });
        if (peekFor && !peekFor.isConnected) closePeek(true);
      });
    }
    Factory.setStrip = setStrip;
    Factory.strip = () => stripNode;
    // ux-table.js (Tonight, the table bar, the Play sheet's tabs) uses the drawer, the search box, the strip and the short messages
    return { afterRender, openPalette, openItem: routeItem, setStrip, showItem, showStatus, toast };
  };
  // before the new layout is built, and always in the old layout, the strip API is there but does nothing
  Factory.setStrip = function () { return false; };
  Factory.strip = function () { return null; };
  window.HandbookUX = Factory;
})();
