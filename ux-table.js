/* The new layout, part two: the game itself (ux.js is part one: getting around, the search box, the rules drawer).
   Everything here runs only while <html data-layout="new">; app.js makes it only then.
   - The session: the DM starts one on their home page and ends it there, or it ends by itself after 12 hours
     (supabase/setup.sql: session_start, session_end, session_now). Starting a new one gives back the party's
     per-session uses on the server.
   - While a session runs, the home page becomes Tonight at the table: for a player their character's HP with Damage and
     Heal, conditions explained, uses left, the fight, the latest rolls, party money, news from the DM and notes for
     tonight; for the DM the whole party with live HP, the fight, the dice log and tonight's tools.
   - While a session runs, the table bar sits in the layout's one strip (ux.js setStrip) on every page: HP (tap for
     damage, healing and temp HP), conditions, concentration and whose turn it is. On a phone the character page's own
     bar (To do and Save) takes the strip instead: never two strips.
   - The Play sheet in four tabs: On your turn, Health, Abilities, Rest and notes. On laptops Health keeps its own
     column. Play.sheet({ deck: true }) hands over its parts and creator.js calls window.HandbookUXDeck. */
(function () {
  'use strict';
  const root = document.documentElement;
  const isNew = () => root.dataset.layout === 'new';

  window.HandbookUXTable = function (H, UX) {
    const { el, state, go, Play, Dice, Notes } = H;
    const sb = () => Notes && Notes.client && Notes.client();
    const user = () => Notes && Notes.user && Notes.user();
    const isDM = () => !!(H.isAdmin && H.isAdmin());
    const STL = () => ((H.statuses && H.statuses()) || { statuses: [] }).statuses || [];
    const stOf = id => STL().find(s => s.id === id);
    const plural = (n, one, many) => n + ' ' + (n === 1 ? one : (many || one + 's'));
    const clock = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const fmtCoin = cp => {
      const n = Math.abs(Number(cp) || 0);
      const out = [[Math.floor(n / 1000000), 'pp'], [Math.floor(n % 1000000 / 10000), 'gp'], [Math.floor(n % 10000 / 100), 'sp'], [n % 100, 'cp']]
        .filter(x => x[0]).map(x => x[0].toLocaleString('en-GB') + ' ' + x[1]);
      return (Number(cp) < 0 ? '−' : '') + (out.join(' ') || '0 cp');
    };
    const ICON = {
      look: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
      play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 20.5 8v8L12 21 3.5 16V8z"/><path d="M12 8.5 15.5 14.5h-7z"/></svg>',
      sword: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 4H20v5.5L9 20.5 3.5 15z"/><path d="M6 13.5 10.5 18M4 20l2.5-2.5"/></svg>',
      home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5V20h5v-5.5h3V20h5V9.5"/></svg>',
      close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
      next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l8 7-8 7z"/><path d="M17 5v14"/></svg>',
      heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>',
    };
    const ico = k => el('span', { class: 'ux-ico', 'aria-hidden': 'true', html: ICON[k] });
    const lookUp = () => UX.openPalette && UX.openPalette();
    const showStatus = (id, from) => UX.showStatus && UX.showStatus(id, from);

    /* ================= the session ================= */
    // campaign → { at, busy, data: { active, started_at, ends_at } | null, missing }
    const sess = new Map();
    function fetchSession(c) {
      const S = sess.get(c) || { at: 0, busy: false, data: null };
      sess.set(c, S);
      if (S.busy || !sb() || !user()) return;
      S.busy = true;
      const was = !!(S.data && S.data.active && S.data.ends_at && Date.parse(S.data.ends_at) > Date.now());
      sb().rpc('session_now', { c }).then(r => {
        S.busy = false; S.at = Date.now();
        if (r.error) { S.missing = /session_now|function|schema cache/i.test(String(r.error.message || '')); S.data = { active: false }; }
        else { S.missing = false; S.data = r.data || { active: false }; }
        // only the home page changes with the session (Tonight); elsewhere the strip is enough, so a half-typed field is safe
        if (running(c) !== was && state.tab === 'all' && !state.q) H.render(); else paint();
      }, () => { S.busy = false; S.at = Date.now(); });
    }
    // is a session running in campaign c? (false while it isn't known yet; asks again every 45 seconds)
    function running(c) {
      if (!c) return false;
      const S = sess.get(c);
      if (!S || (!S.busy && Date.now() - S.at > 45000)) fetchSession(c);
      const d = S && S.data;
      return !!(d && d.active && d.ends_at && Date.parse(d.ends_at) > Date.now());
    }
    const sessionData = c => (sess.get(c) || {}).data || null;
    let sessBusy = false, sessMsg = '', endAsk = false;
    async function startSession(c) {
      if (sessBusy) return;
      sessBusy = true; sessMsg = ''; H.render();
      const r = await sb().rpc('session_start', { c });
      sessBusy = false;
      if (r.error) {
        sessMsg = /session_start|function|schema cache/i.test(String(r.error.message || '')) ? 'The database needs the latest setup.sql before sessions can start.' : (Notes.friendly ? Notes.friendly(r.error) : r.error.message);
        H.render(); return;
      }
      sess.set(c, { at: Date.now(), busy: false, data: r.data });
      UX.toast && UX.toast('Session started. Everyone’s home page is now Tonight at the table, and per-session uses are back.');
      H.render();
      window.scrollTo(0, 0);
    }
    async function endSession(c) {
      if (sessBusy) return;
      sessBusy = true; sessMsg = ''; H.render();
      const r = await sb().rpc('session_end', { c });
      sessBusy = false; endAsk = false;
      if (r.error) { sessMsg = Notes.friendly ? Notes.friendly(r.error) : r.error.message; H.render(); return; }
      sess.set(c, { at: Date.now(), busy: false, data: r.data });
      UX.toast && UX.toast('Session ended. The home page is back to the handbook.');
      H.render();
      // the players vote for the moment of the night (moment.js)
      const M = H.moment && H.moment();
      if (M && M.autoOpen) M.autoOpen(c).then(t => { if (t && UX.toast) UX.toast(t); }, () => {});
    }

    /* ---------- whose character, which campaign ---------- */
    const mine = () => H.Creator && H.Creator.mine ? H.Creator.mine() : null;
    function myChar() {
      const m = mine();
      if (!m || !m.length) return null;
      if (state.tab === 'chars' && state.char) { const here = m.find(r => r.id === state.char); if (here) return here; }
      let last = '';
      try { last = JSON.parse(localStorage.getItem('hb-last-char') || '""'); } catch (e) { last = ''; }
      return m.find(r => r.id === last) || m.find(r => r.campaign_id) || m[0];
    }
    // the table's chosen campaign. Off the home page this never loads the campaign list (that redraws the page and would
    // drop a half-typed field); the home page loads it anyway
    const tableCamp = () => !H.Table ? null : state.tab === 'all' && !state.q && H.Table.campaign ? H.Table.campaign() : H.Table.campaignNow ? H.Table.campaignNow() : null;
    const campOf = r => (r && r.campaign_id) || ((tableCamp() || {}).id) || null;
    // the DM runs the table's chosen campaign; a player plays their character's
    // the DM always gets the DM's side (the session switch, Running the session, the fight in the bar), even with characters of their own
    const dmSide = () => isDM();
    function liveCamp() {
      if (!user() || !isNew()) return null;
      if (dmSide()) { const c = tableCamp(); return c && running(c.id) ? c.id : null; }
      const r = myChar(); const c = campOf(r);
      return r && c && running(c) ? c : null;
    }
    // the character's live numbers, with full HP from the sheet before it has ever been played
    function live(r) {
      let L = (Play && Play.get(r.id)) || null;
      if (!L && Play) Play.load([r.id]);
      L = L || {};
      const max = L.max || (H.Creator && H.Creator.maxHp ? H.Creator.maxHp(r.data) : 0) || 0;
      return { ...L, max, hp: L.hp == null ? max : L.hp, temp: L.temp | 0 };
    }
    const fight = c => (Dice && Dice.fightData ? Dice.fightData(c) : null);
    function turnOf(d, me) {
      if (!d || !d.active || !Array.isArray(d.order) || !d.order.length) return null;
      const i = d.order.findIndex(x => x.now);
      const now = i >= 0 ? d.order[i] : null;
      const nx = i >= 0 ? d.order.slice(i + 1).concat(d.order.slice(0, i)).find(x => x.health !== 'Down') : null;
      const mineRow = me ? d.order.find(x => x.charId === me) : null;
      return { started: !!d.started, round: d.round | 0, now, next: nx, mine: !!(now && me && now.charId === me), nextMine: !!(nx && me && nx.charId === me),
        needInit: !!(mineRow && !d.started && mineRow.init == null), inIt: !!mineRow };
    }
    function turnText(t) {
      if (!t) return '';
      if (!t.started) return t.needInit ? 'A fight is starting: roll initiative' : 'A fight is about to start';
      if (t.mine) return 'Round ' + t.round + ' · Your turn';
      return 'Round ' + t.round + ' · ' + (t.now ? t.now.name + '’s turn' : 'Between turns') + (t.nextMine ? ' · you’re next' : '');
    }
    const playing = () => !!document.querySelector('.ux-deck');
    const openPlay = id => { if (H.Creator && H.Creator.openPlay) H.Creator.openPlay(id); };

    /* ---------- HP in a tap: Tonight, the bar's pop-over and the DM's party list ---------- */
    // the page redraws whenever live numbers arrive: what's half typed in an amount or the notes, and where the cursor was,
    // carry over to the redrawn page (keyed by where the field is and whose it is)
    const drafts = new Map();
    let focusKey = '';
    function keep(n, key) {
      n.setAttribute('data-ux-key', key);
      if (drafts.has(key)) n.value = drafts.get(key);
      n.addEventListener('input', () => drafts.set(key, n.value));
      n.addEventListener('focus', () => { focusKey = key; });
      n.addEventListener('blur', e => { if (e.relatedTarget || document.contains(n)) { if (focusKey === key) focusKey = ''; } });
      return n;
    }
    function refocus() {
      if (!focusKey) return;
      const a = document.activeElement;
      if (a && a !== document.body && a !== document.documentElement) return;
      const n = document.querySelector('[data-ux-key="' + focusKey + '"]');
      if (!n) { focusKey = ''; return; }
      n.focus({ preventScroll: true });
      try { const v = String(n.value || ''); if (n.setSelectionRange && n.type !== 'number') n.setSelectionRange(v.length, v.length); } catch (e) { /* fine */ }
    }
    function hpControl(id, opts) {
      opts = opts || {};
      const amt = el('input', { type: 'number', min: '0', inputmode: 'numeric', placeholder: opts.small ? 'HP' : 'Amount', class: 'ux-amt', 'aria-label': 'Damage or healing for ' + (opts.name || 'this character') });
      if (opts.where) keep(amt, 'hp:' + opts.where + ':' + id);
      const say = opts.say || (() => {});
      const doHp = sign => {
        const n = parseInt(amt.value, 10);
        if (!(n > 0)) { amt.focus(); return; }
        amt.value = ''; drafts.delete(amt.getAttribute('data-ux-key'));
        Play.change(id, sign * n);
        say((sign < 0 ? 'Took ' + n + ' damage' : 'Healed ' + n) + (opts.name ? ' · ' + opts.name : '') + '.');
      };
      amt.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doHp(-1); } });
      const quick = opts.quick ? el('div', { class: 'ux-quick', role: 'group', 'aria-label': 'Quick amounts' },
        ...[1, 2, 5, 10].map(n => el('button', { type: 'button', 'aria-label': 'Add ' + n + ' to the amount', onclick: () => { amt.value = String((parseInt(amt.value, 10) || 0) + n); } }, '+' + n))) : null;
      return el('div', { class: 'ux-hpctl' + (opts.small ? ' small' : '') },
        el('div', { class: 'ux-hprow' }, amt,
          el('button', { type: 'button', class: 'btn small primary ux-dmg', onclick: () => doHp(-1) }, 'Damage'),
          el('button', { type: 'button', class: 'btn small ux-heal', onclick: () => doHp(1) }, 'Heal')),
        quick);
    }

    /* ================= the table bar (in the strip) ================= */
    let bar = null, barIn = null, pop = null, popMsg = '', barSig = '';
    function buildBar() {
      if (bar) return bar;
      barIn = el('div', { class: 'ux-tb-in' });
      pop = el('div', { class: 'ux-tb-pop', hidden: true, id: 'ux-tb-pop', role: 'dialog', 'aria-label': 'Damage, healing and temp HP' });
      bar = el('div', { class: 'ux-tb', role: 'region', 'aria-label': 'Your table: HP, conditions and the fight' }, barIn, pop);
      bar.addEventListener('keydown', e => { if (e.key === 'Escape' && pop && !pop.hidden) { e.stopPropagation(); togglePop(false); } });
      return bar;
    }
    function togglePop(open, id, name) {
      if (!pop) return;
      if (open == null) open = pop.hidden;
      const btn = barIn.querySelector('[data-k="hp"]') || barIn.querySelector('[data-k="fx"]');
      if (open && id === '#dm') { dmPop(); pop.hidden = false; if (btn) btn.setAttribute('aria-expanded', 'true'); const w = pop.querySelector('select'); if (w) w.focus(); return; }
      if (open) {
        const status = el('p', { class: 'ux-tb-msg', role: 'status' }, popMsg);
        const L = Play.get(id) || {};
        const temp = el('input', { type: 'number', min: '0', inputmode: 'numeric', value: String(L.temp | 0), 'aria-label': 'Temporary HP',
          onchange: e => { const v = Math.max(0, parseInt(e.target.value, 10) || 0); Play.change(id, 0, { temp: v }); status.textContent = popMsg = 'Temp HP set to ' + v + '.'; } });
        pop.replaceChildren(
          el('div', { class: 'ux-tb-pop-h' }, el('strong', {}, 'HP · ' + name), el('button', { type: 'button', class: 'ux-tb-x', 'aria-label': 'Close', onclick: () => togglePop(false), html: ICON.close })),
          hpControl(id, { name: '', quick: true, say: t => { popMsg = t; status.textContent = t; } }),
          el('label', { class: 'ux-tb-temp' }, el('span', {}, 'Temp HP'), temp),
          status);
        pop.hidden = false;
        if (btn) btn.setAttribute('aria-expanded', 'true');
        const i = pop.querySelector('.ux-amt'); if (i) i.focus();
      } else {
        pop.hidden = true; popMsg = '';
        if (btn) { btn.setAttribute('aria-expanded', 'false'); btn.focus({ preventScroll: true }); }
      }
    }
    /* ---------- the DM runs the fight from the bar: the tracker's own steps (bestiary.js fight), on this device ---------- */
    const FA = () => (dmSide() && user() && H.Beast && H.Beast.fight ? H.Beast.fight : null);
    const fightNow = () => { const A = FA(); try { return A ? A.state() : null; } catch (e) { return null; } };
    let dmWho = '';
    function fightTurnText(F) {
      if (!F.started) return 'Fight ready · not started';
      return 'Round ' + F.round + ' · ' + (F.cur ? F.cur.name + '’s turn' : 'between turns') + (F.next && (!F.cur || F.next.id !== F.cur.id) ? ' · next: ' + F.next.name : '');
    }
    async function fightNext() {
      const A = FA(); if (!A) return;
      const was = fightNow();
      await A.next();
      const F = fightNow();
      UX.toast && UX.toast(!F ? 'The fight has ended.' : !was || !was.started ? 'The fight has started: ' + (F.cur ? F.cur.name + ' goes first.' : 'round 1.') : 'Round ' + F.round + ': ' + (F.cur ? F.cur.name + '’s turn.' : 'next turn.'));
      barSig = ''; dmWho = ''; paint();
      if (pop && !pop.hidden) dmPop();
    }
    function dmPop() {
      const F = fightNow(), A = FA();
      if (!F || !A) { togglePop(false); return; }
      const who = F.list.find(x => x.id === dmWho) || F.cur || F.list[0];
      dmWho = who ? who.id : '';
      const status = el('p', { class: 'ux-tb-msg', role: 'status' }, popMsg);
      const say = t => { popMsg = t; status.textContent = t; };
      const pick = el('select', { class: 'ux-who', 'aria-label': 'Who' }, ...F.list.map(x => el('option', { value: x.id, selected: x.id === dmWho },
        x.name + (x.now ? ' (their turn)' : '') + (x.max ? ' · ' + x.hp + ' / ' + x.max : '') + (x.down ? ' · down' : ''))));
      pick.addEventListener('change', () => { dmWho = pick.value; popMsg = ''; dmPop(); const p2 = pop.querySelector('.ux-who'); if (p2) p2.focus(); });
      const amt = el('input', { type: 'number', min: '0', inputmode: 'numeric', placeholder: 'Amount', class: 'ux-amt', 'aria-label': 'Damage or healing for ' + (who ? who.name : '') });
      const doHp = sign => {
        const n = parseInt(amt.value, 10);
        if (!(n > 0)) { amt.focus(); return; }
        amt.value = '';
        A.hurt(dmWho, sign * n).then(ok => { if (!ok) say('That one has no HP to change here: open it in the tracker.'); });
        say((sign > 0 ? n + ' damage to ' : 'Healed ' + n + ' on ') + who.name + '.');
        setTimeout(() => { if (pop && !pop.hidden) { const a = document.activeElement; dmPop(); if (a && a.classList && a.classList.contains('ux-dmg')) { const b = pop.querySelector('.ux-dmg'); if (b) b.focus(); } } }, 450);
      };
      amt.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doHp(1); } });
      const sts = who ? Object.entries(who.statuses).filter(x => x[1] > 0) : [];
      const add = el('select', { class: 'select ux-addst', 'aria-label': 'Add a condition to ' + (who ? who.name : '') }, el('option', { value: '' }, 'Add a condition…'),
        ...STL().map(s0 => el('option', { value: s0.id }, s0.name)));
      add.addEventListener('change', () => { if (!add.value) return; const s0 = stOf(add.value); if (A.status(dmWho, add.value, 1)) say((s0 ? s0.name : add.value) + ' on ' + who.name + '.'); setTimeout(() => { if (pop && !pop.hidden) { dmPop(); const a2 = pop.querySelector('.ux-addst'); if (a2) a2.focus(); } }, 450); });
      pop.replaceChildren(
        el('div', { class: 'ux-tb-pop-h' }, el('strong', {}, 'HP and conditions'), el('button', { type: 'button', class: 'ux-tb-x', 'aria-label': 'Close', onclick: () => togglePop(false), html: ICON.close })),
        el('label', { class: 'ux-tb-temp' }, el('span', {}, 'Who'), pick),
        who && who.hurtable ? el('div', { class: 'ux-hpctl' }, el('div', { class: 'ux-hprow' }, amt,
          el('button', { type: 'button', class: 'btn small primary ux-dmg', onclick: () => doHp(1) }, 'Damage'),
          el('button', { type: 'button', class: 'btn small ux-heal', onclick: () => doHp(-1) }, 'Heal'))) : el('p', { class: 'bs-fine' }, 'No HP tracked for this one here.'),
        who && who.statusable ? el('div', { class: 'ux-tb-sts' },
          sts.length ? el('ul', { class: 'ux-tb-stl', 'aria-label': 'Conditions on ' + who.name }, ...sts.map(([id, n]) => { const s0 = stOf(id); return el('li', {}, el('span', {}, (s0 ? s0.name : id) + (n > 1 ? ' ×' + n : '')),
            el('button', { type: 'button', class: 'mini', 'aria-label': 'One less ' + (s0 ? s0.name : id) + ' on ' + who.name, onclick: () => { A.status(dmWho, id, -1); say((n > 1 ? 'One less ' : 'Removed ') + (s0 ? s0.name : id) + '.'); setTimeout(() => { if (pop && !pop.hidden) dmPop(); }, 450); } }, '−')); })) : null,
          add) : null,
        status);
    }
    // the bar's contents, or null when there's no bar to show (no session running and no fight, signed out, the table screen)
    function paintBar() {
      const c = liveCamp();
      const Fd = fightNow();
      if ((!c && !Fd) || state.tab === 'screen') return null;
      const r = dmSide() ? null : c ? myChar() : null;
      const d = fight(c);
      const t = turnOf(d, r ? r.id : null);
      const here = playing() && r && state.char === r.id;
      let sig, kids;
      if (r) {
        const L = live(r);
        const sts = Object.entries(L.statuses || {}).filter(x => x[1] > 0);
        const down = L.max > 0 && L.hp <= 0;
        const pct = L.max ? Math.max(0, Math.min(100, Math.round(L.hp / L.max * 100))) : 0;
        sig = JSON.stringify([r.id, L.hp, L.max, L.temp, sts, L.conc, L.saves, turnText(t), here, state.tab, H.safety && H.safety() ? H.safety().xSent(c) : 0]);
        if (sig === barSig && bar) return bar;
        const saves = L.saves || {};
        kids = [
          el('button', { type: 'button', class: 'ux-tb-hp' + (down ? ' down' : pct <= 33 ? ' low' : ''), 'data-k': 'hp', 'aria-expanded': 'false', 'aria-controls': 'ux-tb-pop',
            'aria-label': r.name + ': ' + L.hp + ' of ' + L.max + ' HP' + (L.temp ? ', ' + L.temp + ' temporary' : '') + '. Damage or heal',
            onclick: () => togglePop(null, r.id, r.name) },
            el('span', { class: 'nm' }, r.name),
            el('span', { class: 'v' }, String(L.hp), el('small', {}, ' / ' + (L.max || '–')), L.temp ? el('span', { class: 'tmp' }, ' +' + L.temp) : null),
            el('span', { class: 'ux-mbar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + pct + '%' }), L.temp && L.max ? el('b', { style: 'width:' + Math.min(100, Math.round(L.temp / L.max * 100)) + '%' }) : null)),
          el('div', { class: 'ux-tb-chips', role: 'list', 'aria-label': 'Conditions' },
            down ? el('span', { role: 'listitem', class: 'ux-chip bad' }, (saves.pass | 0) >= 3 ? 'Stable' : (saves.fail | 0) >= 3 ? 'Dead' : 'Down · saves ' + (saves.pass | 0) + '/' + (saves.fail | 0)) : null,
            ...sts.map(x => { const s0 = stOf(x[0]); return el('span', { role: 'listitem' }, el('button', { type: 'button', class: 'ux-chip', 'data-k': 'st-' + x[0], title: s0 ? s0.effect : '', onclick: e => showStatus(x[0], e.currentTarget) }, (s0 ? s0.name : x[0]) + (x[1] > 1 ? ' ×' + x[1] : ''))); }),
            L.conc && L.conc.name ? el('span', { role: 'listitem', class: 'ux-chip conc' }, 'Concentrating: ' + L.conc.name) : null,
            !down && !sts.length && !(L.conc && L.conc.name) ? el('span', { role: 'listitem', class: 'ux-chip quiet' }, 'No conditions') : null),
          t ? el('button', { type: 'button', class: 'ux-tb-turn' + (t.mine ? ' mine' : t.nextMine || t.needInit ? ' soon' : ''), 'data-k': 'turn', onclick: () => openPlay(r.id) }, turnText(t))
            : el('span', { class: 'ux-tb-turn quiet' }, 'No fight running'),
          el('div', { class: 'ux-tb-acts' },
            el('button', { type: 'button', class: 'ux-tb-btn', 'data-k': 'look', 'aria-label': 'Look up a rule', onclick: lookUp }, ico('look'), el('span', { class: 'lb' }, 'Look up')),
            here ? null : el('button', { type: 'button', class: 'ux-tb-btn primary', 'data-k': 'play', 'aria-label': 'Play sheet', onclick: () => openPlay(r.id) }, ico('play'), el('span', { class: 'lb' }, 'Play sheet')),
            c && H.safety && H.safety() ? H.safety().xButton(c, 'bar') : null),   // the X-card: tells only the DM (safety.js)
        ];
      } else if (dmSide()) {
        const camp = tableCamp();
        const F = Fd;
        sig = JSON.stringify(['dm', !!c, camp && camp.id, camp && camp.name, F ? [fightTurnText(F), F.list.length] : turnText(t), t && t.next && t.next.name, state.tab, state.q]);
        if (sig === barSig && bar) return bar;
        kids = [
          el('span', { class: 'ux-tb-hp dm' }, el('span', { class: 'nm' }, c ? 'Running' : 'Fight'), el('span', { class: 'v' }, c ? (camp && camp.name ? camp.name : 'your table') : 'on this device')),
          F ? el('span', { class: 'ux-tb-turn mine', 'data-k': 'turn' }, fightTurnText(F))
            : t ? el('span', { class: 'ux-tb-turn mine' }, turnText(t) + (t.started && t.next ? ' · next: ' + t.next.name : '')) : el('span', { class: 'ux-tb-turn quiet' }, 'No fight running'),
          el('div', { class: 'ux-tb-acts' },
            F ? el('button', { type: 'button', class: 'ux-tb-btn primary keep', 'data-k': 'next', onclick: fightNext }, ico('next'), el('span', { class: 'lb' }, F.started ? 'Next turn' : 'Start the fight')) : null,
            F ? el('button', { type: 'button', class: 'ux-tb-btn keep', 'data-k': 'fx', 'aria-label': 'HP and conditions', 'aria-expanded': 'false', 'aria-controls': 'ux-tb-pop', onclick: () => togglePop(null, '#dm') }, ico('heart'), el('span', { class: 'lb' }, 'HP and conditions')) : null,
            el('button', { type: 'button', class: 'ux-tb-btn wide-only', 'data-k': 'look', 'aria-label': 'Look up a rule', onclick: lookUp }, ico('look'), el('span', { class: 'lb' }, 'Look up')),
            state.tab === 'fight' ? null : el('button', { type: 'button', class: 'ux-tb-btn', 'data-k': 'fight', 'aria-label': 'Combat tracker', onclick: () => go({ tab: 'fight', q: '', sel: null }, true) }, ico('sword'), el('span', { class: 'lb' }, 'Tracker')),
            !c || (state.tab === 'all' && !state.q) ? null : el('button', { type: 'button', class: 'ux-tb-btn wide-only' + (F ? '' : ' primary'), 'data-k': 'tonight', 'aria-label': 'Tonight', onclick: () => { go({ tab: 'all', q: '', sel: null }, true); window.scrollTo(0, 0); } }, ico('home'), el('span', { class: 'lb' }, 'Tonight'))),
        ];
      } else return null;
      barSig = sig;
      buildBar();
      const fk = document.activeElement && barIn.contains(document.activeElement) ? document.activeElement.getAttribute('data-k') : null;
      barIn.replaceChildren(...kids.filter(Boolean));
      if (fk) { const f = barIn.querySelector('[data-k="' + fk + '"]'); if (f) f.focus({ preventScroll: true }); }
      bar.classList.toggle('turn-mine', !!(t && t.mine));
      return bar;
    }

    /* ---------- the one strip: the character page's own bar on a phone, else the table bar, else nothing ---------- */
    const phoneish = () => matchMedia('(max-width: 900px)').matches;
    let owned = null;   // what this file last put in the strip
    function paint() {
      if (!isNew()) return;
      let node = null;
      // the character page redraws its bar inside the page on every render: the new one moves into the strip, and the
      // one already there stays while that page is still open
      const onCharPage = state.tab === 'chars' && !!state.char && !playing() && !!document.querySelector('#detail .cc-head');
      const fresh = phoneish() && !playing() ? [...document.querySelectorAll('.cc-pbar')].find(n => !n.closest('#ux-strip')) : null;
      if (fresh) node = fresh;
      else if (phoneish() && onCharPage && owned && owned.classList && owned.classList.contains('cc-pbar') && owned.isConnected) node = owned;
      else node = paintBar();
      if (node !== owned || (node && !node.isConnected)) {
        // a strip another part of the site filled stays, unless this file put the current one there
        const cur = window.HandbookUX && window.HandbookUX.strip ? window.HandbookUX.strip() : null;
        if (node || (cur && cur === owned)) {
          if (pop && !pop.hidden && node !== bar) togglePop(false);
          UX.setStrip(node);
          owned = node;
        }
      }
      document.body.classList.toggle('ux-has-tb', !!(node && node === bar));
    }

    /* ================= the Play sheet, in four tabs ================= */
    const deckTab = new Map();
    const TABS = [['turn', 'On your turn', 'Turn'], ['health', 'Health', 'Health'], ['ref', 'Abilities', 'Abilities'], ['rest', 'Rest and notes', 'Rest']];
    const wide = () => matchMedia('(min-width: 1000px)').matches;
    function playDeck(o) {
      const P = o.parts, L = P.live || {};
      const w = wide();
      let tab = deckTab.get(o.id) || (L.down && !w ? 'health' : 'turn');
      if (w && tab === 'health') tab = 'turn';
      let deck = null;
      const setTab = (k, focus) => {
        deckTab.set(o.id, k);
        deck.setAttribute('data-tab', k);
        deck.querySelectorAll('[role=tab]').forEach(b => { const sel = b.getAttribute('data-t') === k; b.setAttribute('aria-selected', String(sel)); b.tabIndex = sel ? 0 : -1; if (sel && focus) b.focus(); });
      };
      const keys = e => {
        const vis = [...deck.querySelectorAll('[role=tab]')].filter(b => b.offsetParent !== null);
        const i = vis.indexOf(e.currentTarget);
        const j = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? vis.length - 1 : null;
        if (j == null) return;
        e.preventDefault();
        const b = vis[(j + vis.length) % vis.length];
        setTab(b.getAttribute('data-t'), true);
      };
      // what's affecting you, explained where you need it: at the top of your turn
      const sts = Object.entries(L.statuses || {}).filter(x => x[1] > 0);
      const affecting = sts.length || (L.conc && L.conc.name) ? el('section', { class: 'pl-sec ux-affect', 'aria-label': 'Affecting you now' },
        el('h2', {}, 'Affecting you now'),
        el('ul', { class: 'ux-affect-list' },
          ...sts.map(x => {
            const s0 = stOf(x[0]);
            const lv = s0 && s0.levels && s0.levels.length ? s0.levels[Math.min(x[1], s0.levels.length) - 1] : '';
            return el('li', {}, el('button', { type: 'button', class: 'ux-tref', onclick: e => showStatus(x[0], e.currentTarget) }, (s0 ? s0.name : x[0]) + (x[1] > 1 ? ' ×' + x[1] : '')),
              s0 ? el('span', {}, ' ' + s0.effect.replace(/\.$/, '') + '.' + (lv ? ' ' + lv.replace(/\.$/, '') + '.' : '') + (s0.ends ? ' Ends: ' + s0.ends.replace(/\.$/, '') + '.' : '')) : null);
          }),
          L.conc && L.conc.name ? el('li', {}, el('strong', {}, 'Concentrating on ' + L.conc.name + '.'), ' A hit calls for a WIS check; failing ends it.') : null)) : null;
      const health = el('div', { class: 'ux-col-health', role: 'tabpanel', id: 'ux-p-health-' + o.id, 'aria-labelledby': 'ux-t-health-' + o.id },
        P.err, P.hp, P.saves,
        o.defence != null ? el('div', { class: 'ux-tmini' },
          el('span', {}, el('small', {}, 'Defence'), ' +' + (o.defence | 0)),
          o.minHit ? el('span', {}, el('small', {}, 'Min hit'), ' ' + o.minHit) : null) : null,
        P.conc, P.statuses);
      const panel = (k, kids) => el('div', { class: 'ux-panel ux-p-' + k, role: 'tabpanel', id: 'ux-p-' + k + '-' + o.id, 'aria-labelledby': 'ux-t-' + k + '-' + o.id }, ...kids);
      deck = el('div', { class: 'ux-deck cc-play', 'data-tab': tab, 'data-char': o.id },
        o.fight ? el('div', { class: 'ux-fight' }, o.fight) : null,
        el('div', { class: 'ux-tabs', role: 'tablist', 'aria-label': 'Play sheet' },
          ...TABS.map(t => el('button', { type: 'button', role: 'tab', class: 'ux-tab ux-tab-' + t[0], id: 'ux-t-' + t[0] + '-' + o.id, 'data-t': t[0], 'aria-selected': String(tab === t[0]), tabindex: tab === t[0] ? '0' : '-1',
            'aria-controls': 'ux-p-' + t[0] + '-' + o.id, onclick: () => setTab(t[0]), onkeydown: keys },
            ...(t[1] === t[2] ? [t[1]] : [el('span', { class: 'lg' }, t[1]), el('span', { class: 'sm' }, t[2])]),
            t[0] === 'health' && (L.down || sts.length) ? el('span', { class: 'ux-dot', role: 'img', 'aria-label': L.down ? '(down)' : '(' + plural(sts.length, 'condition') + ')' }) : null))),
        el('div', { class: 'ux-cols' },
          health,
          el('div', { class: 'ux-col-main' },
            panel('turn', [affecting, P.legend, P.uses, P.spells, P.turnEnd ? el('section', { class: 'pl-sec' }, el('h2', {}, 'End of turn'), P.turnEnd) : null, o.dice,
              !P.legend && !P.uses && !P.spells && !o.dice ? el('p', { class: 'd-note' }, 'Nothing to track on your turn yet. Add a use under Rest and notes.') : null]),
            panel('ref', [o.ref || el('p', { class: 'd-note' }, 'No abilities, feats or spells on this sheet yet.'),
              el('p', { class: 'ux-lookup' }, el('button', { type: 'button', class: 'btn small', onclick: lookUp }, 'Look up any rule'), el('span', { class: 'bs-fine' }, ' Opens beside your sheet.'))]),
            panel('rest', [P.rests ? el('section', { class: 'pl-sec' }, el('h2', {}, 'Rests'), P.rests, P.restMsg) : null, P.addUse, o.comp, P.notes, P.offline, P.foot]))));
      return deck;
    }
    window.HandbookUXDeck = o => { try { return playDeck(o); } catch (e) { console.warn(e); return null; } };

    /* ================= the DM's search box actions (ux.js asks window.HandbookUXActions) =================
       start or end the session · next turn · "damage goblin 7", "heal Ottar 5" · "poisoned Daul" · compare everyone.
       Anything in the fight goes through the tracker (bestiary.js fight); a character who isn't in it, through their live sheet. */
    const nrm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    function targets(name) {
      const q = nrm(name);
      if (!q) return [];
      const out = [];
      const F = fightNow();
      for (const x of F ? F.list : []) if (nrm(x.name).includes(q)) out.push({ fight: true, id: x.id, name: x.name, hurtable: x.hurtable, statusable: x.statusable, statuses: x.statuses });
      const camp = tableCamp();
      for (const r of (camp && partyOf(camp.id)) || []) {
        if (!nrm(r.name).includes(q) || out.some(o => nrm(o.name) === nrm(r.name))) continue;
        const L = (Play && Play.get(r.id)) || null;
        if (!L && Play) Play.load([r.id]);
        out.push({ fight: false, id: r.id, name: r.name, hurtable: true, statusable: true, statuses: { ...((L && L.statuses) || {}) } });
      }
      return out.slice(0, 4);
    }
    function statusFrom(word) {
      const w = nrm(word);
      if (w.length < 3) return null;
      return STL().find(s0 => [s0.name, ...(s0.names || [])].some(n => nrm(n).startsWith(w) || w.startsWith(nrm(n)) && nrm(n).length >= 4)) || null;
    }
    window.HandbookUXActions = q => {
      if (!isNew() || !user() || !dmSide()) return [];
      const out = [];
      const camp = tableCamp();
      if (camp && camp.id) {
        const on = running(camp.id);
        const sq = /^(start|begin|end|stop|finish)( a| the)? sess/.test(nrm(q));
        out.push(on ? { k: 'action', key: 'sess-end', strong: sq, label: 'End the session', sub: 'Everyone’s home page goes back to the handbook', words: 'end session stop finish tonight over', confirm: true, run: () => endSession(camp.id) }
          : { k: 'action', key: 'sess-start', strong: sq, label: 'Start a session', sub: 'Tonight at the table for everyone; per-session uses come back', words: 'start session begin tonight game night', confirm: true, run: () => startSession(camp.id) });
      }
      const F = fightNow();
      if (F) out.push({ k: 'action', key: 'fight-next', label: F.started ? 'Next turn' : 'Start the fight', sub: fightTurnText(F), words: 'next turn round initiative fight combat start tracker', strong: /^(next( turn)?|start( the)? fight)$/.test(nrm(q)), run: fightNext });
      out.push({ k: 'action', key: 'compare', strong: /^compare/.test(nrm(q)), label: 'Compare everyone', sub: 'Every character side by side: HP, defences, stats and what each still has to choose', words: 'compare party everyone side by side characters glance', run: () => go({ tab: 'chars', char: 'party', sel: null, q: '' }, true) });
      const A = FA();
      // damage or healing: "damage goblin 7", "heal Ottar 5", "7 damage to the goblin"
      const m = nrm(q).match(/^(damage|dmg|hurt|hit|heal)\s+(.+?)\s+(\d+)$/) || (() => { const x = nrm(q).match(/^(damage|dmg|hurt|hit|heal)\s+(\d+)\s+(?:to |on )?(.+)$/); return x ? [x[0], x[1], x[3], x[2]] : null; })()
        || (() => { const x = nrm(q).match(/^(\d+)\s+(damage|healing)\s+(?:to |on )?(.+)$/); return x ? [x[0], x[2] === 'healing' ? 'heal' : 'damage', x[3], x[1]] : null; })();
      if (m) {
        const n = parseInt(m[3], 10), heal = m[1] === 'heal';
        for (const t of targets(m[2].replace(/^the /, ''))) {
          if (!t.hurtable || !(n > 0)) continue;
          out.push({ k: 'action', key: 'hp:' + t.id + ':' + n + ':' + heal, strong: true, label: heal ? `Heal ${t.name} ${n}` : `${n} damage to ${t.name}`, sub: t.fight ? 'In the combat tracker' : 'On their live sheet',
            run: () => { if (t.fight && A) A.hurt(t.id, heal ? -n : n); else Play.change(t.id, heal ? n : -n); UX.toast && UX.toast(heal ? `Healed ${n} on ${t.name}.` : `${n} damage to ${t.name}.`); } });
        }
      }
      // a condition: "poisoned Daul", "add bleed to the goblin"
      const c = nrm(q).match(/^(?:add |give )?(\S+)\s+(?:to |on )?(.+)$/);
      const s0 = c ? statusFrom(c[1]) : null;
      if (s0) for (const t of targets(c[2].replace(/^the /, ''))) {
        if (!t.statusable) continue;
        const now = (t.statuses || {})[s0.id] | 0;
        out.push({ k: 'action', key: 'st:' + t.id + ':' + s0.id, strong: true, label: `${s0.name} on ${t.name}`, sub: (now ? `One more stack (now ${now}). ` : '') + (t.fight ? 'In the combat tracker' : 'On their live sheet'),
          run: () => {
            if (t.fight && A) A.status(t.id, s0.id, 1);
            else { const L = (Play && Play.get(t.id)) || {}; const cur = { ...(L.statuses || {}) }; const cap = parseInt(s0.max, 10); cur[s0.id] = Math.min(isNaN(cap) ? 99 : cap, (cur[s0.id] | 0) + 1); Play.change(t.id, 0, { statuses: cur }); }
            UX.toast && UX.toast(`${s0.name} on ${t.name}.`);
          } });
      }
      return out;
    };

    /* ================= the DM's session card (home page, no session running) ================= */
    function startCard() {
      const camp = tableCamp();
      if (!camp) return null;
      const S = sess.get(camp.id);
      if (!S || !S.data) { running(camp.id); return null; }
      return el('section', { class: 'ux-card ux-sess', 'aria-label': 'Session' },
        el('div', { class: 'ux-sess-row' },
          el('div', { class: 'ux-sess-txt' },
            el('h2', {}, 'No session running · ' + camp.name),
            el('p', {}, 'Start one when the table sits down: everyone’s home page becomes Tonight at the table, the table bar shows on every page, and per-session uses come back. It ends when you end it, or after 12 hours.')),
          el('button', { type: 'button', class: 'btn primary ux-sess-go', disabled: sessBusy, onclick: () => startSession(camp.id) }, sessBusy ? 'Starting…' : 'Start session')),
        sessMsg || S.missing ? el('p', { class: 'notes-msg', role: 'alert' }, sessMsg || 'The database needs the latest setup.sql before sessions can start.') : null);
    }
    function endControls(c) {
      const d = sessionData(c) || {};
      const when = d.started_at ? 'Started ' + clock(d.started_at) + (d.ends_at ? ' · ends by itself at ' + clock(d.ends_at) : '') : 'Running';
      return el('div', { class: 'ux-sess-end' },
        el('span', { class: 'ux-sess-when' }, el('span', { class: 'ux-live-dot', 'aria-hidden': 'true' }), when),
        endAsk ? el('span', { class: 'ux-sess-ask', role: 'group', 'aria-label': 'End the session?' },
          el('span', {}, 'End the session for everyone?'),
          el('button', { type: 'button', class: 'btn small primary', disabled: sessBusy, onclick: () => endSession(c) }, sessBusy ? 'Ending…' : 'Yes, end it'),
          el('button', { type: 'button', class: 'btn small', onclick: () => { endAsk = false; H.render(); } }, 'Keep going'))
          : el('button', { type: 'button', class: 'btn small', onclick: () => { endAsk = true; H.render(); const b = document.querySelector('.ux-sess-ask .btn'); if (b) b.focus(); } }, 'End session'),
        sessMsg ? el('p', { class: 'notes-msg', role: 'alert' }, sessMsg) : null);
    }

    /* ================= Tonight (home, while a session runs) ================= */
    const money = new Map();   // campaign → { at, rows, busy }
    function moneyOf(c) {
      const m = money.get(c);
      if (!m || (!m.busy && Date.now() - m.at > 30000)) {
        const x = { at: Date.now(), busy: true, rows: m ? m.rows : null };
        money.set(c, x);
        sb().from('money_tx').select('character_id, amount_cp').eq('campaign_id', c).then(r => {
          x.busy = false; x.at = Date.now(); x.rows = r.error ? [] : r.data || [];
          if (state.tab === 'all' && !state.q) H.render();
        }, () => { x.busy = false; x.rows = []; });
      }
      return (money.get(c) || {}).rows;
    }
    const party = new Map();   // campaign → { at, rows, busy }
    function partyOf(c) {
      const m = party.get(c);
      if (!m || (!m.busy && Date.now() - m.at > 60000)) {
        const x = { at: Date.now(), busy: true, rows: m ? m.rows : null };
        party.set(c, x);
        sb().rpc('campaign_characters', { c }).then(r => {
          x.busy = false; x.at = Date.now(); x.rows = r.error ? [] : r.data || [];
          if (state.tab === 'all' && !state.q) H.render();
        }, () => { x.busy = false; x.rows = []; });
      }
      return (party.get(c) || {}).rows;
    }
    const card = (title, kids, extra) => el('section', { class: 'ux-card' + (extra && extra.cls ? ' ' + extra.cls : ''), 'aria-label': title },
      el('div', { class: 'ux-card-h' }, el('h2', {}, title), extra && extra.act ? extra.act : null), kids);
    function news() {
      const c = tableCamp();
      const A = H.Atlas && H.Atlas.api ? H.Atlas.api.rows() : null;
      const fresh = (A || []).filter(x => x.revealed && x.revealed_at && Date.now() - Date.parse(x.revealed_at) < 30 * 86400000)
        .sort((a, b) => Date.parse(b.revealed_at) - Date.parse(a.revealed_at)).slice(0, 4);
      return [
        H.whatsnew && H.whatsnew() ? H.whatsnew().card() : null,
        ...(H.Table && H.Table.homeLines ? H.Table.homeLines().filter(x => !x.classList.contains('ns')) : []),
        c && H.Story && H.Story.homeLine ? H.Story.homeLine(c.id) : null,
        c && H.letters && H.letters() ? H.letters().homeLine(c.id) : null,
        c && H.Downtime && H.Downtime.homeLine ? H.Downtime.homeLine(c.id) : null,
        fresh.length ? el('div', { class: 'yt-line yt-atlas' }, el('span', { class: 'k' }, 'New in the atlas'),
          el('span', { class: 'v' }, ...fresh.flatMap((x, i) => [i ? ', ' : '', el('a', { class: 'at-link', href: '#tab=atlas&ent=' + encodeURIComponent(x.id) }, x.name)]))) : null,
      ].filter(Boolean);
    }
    function moneyCard(c, r) {
      const rows = c ? moneyOf(c) : [];
      const sum = ch => (rows || []).filter(t => (t.character_id || null) === ch).reduce((a, t) => a + Number(t.amount_cp), 0);
      return card('Party money', rows == null ? el('p', { class: 'bs-fine' }, 'Counting…') : el('div', { class: 'ux-money' },
        el('div', {}, el('span', { class: 'k' }, 'Party account'), el('span', { class: 'v' }, fmtCoin(sum(null)))),
        r ? el('div', {}, el('span', { class: 'k' }, r.name + ' carries'), el('span', { class: 'v' }, fmtCoin(sum(r.id)))) : null),
        { act: el('a', { class: 'mini', href: '#tab=bank' + (c ? '&camp=' + encodeURIComponent(c) : '') }, 'Open') });
    }
    // race, classes and level worked out fresh from the sheet (the saved summary can be out of date)
    function whoIs(r) {
      const k = H.Creator && H.Creator.cardOf ? H.Creator.cardOf(r.data) : null;
      if (!k) return r.summary || '';
      const cls = (k.classes || []).map(x => x.c).join(' / ');
      return ([k.race, cls].filter(Boolean).join(' ') || 'No race or class yet') + ' · Level ' + (k.level | 0);
    }
    function headOf(kick, camp, c) {
      return el('div', { class: 'ux-tn-head' },
        el('p', { class: 'kick' }, kick),
        el('h1', {}, camp && camp.name ? camp.name : 'Your table'),
        camp && H.Calendar && H.Calendar.homeDate ? H.Calendar.homeDate(camp.id) : null,
        dmSide() ? endControls(c) : el('span', { class: 'ux-sess-when' }, el('span', { class: 'ux-live-dot', 'aria-hidden': 'true' }), 'Session running'));
    }
    function playerHome(c) {
      const m = mine();
      const r = myChar();
      if (!r) return null;
      const camp = tableCamp();
      // legendary items change Defence, min hit and armour: load them so these numbers match the sheet
      if (H.Legend && H.Legend.need && r.data && Array.isArray(r.data.items) && r.data.items.some(it => it && it.leg)) H.Legend.need(r.id);
      const L = live(r);
      const F = H.Creator.fightStats ? H.Creator.fightStats(r.data) : null;
      const down = L.max > 0 && L.hp <= 0, pct = L.max ? Math.max(0, Math.min(100, Math.round(L.hp / L.max * 100))) : 0;
      const sts = Object.entries(L.statuses || {}).filter(x => x[1] > 0);
      const trk = Array.isArray(L.trackers) ? L.trackers : [];
      const t = turnOf(fight(c), r.id);
      const saves = L.saves || {};
      const you = el('section', { class: 'ux-card ux-you' + (t && t.mine ? ' turn' : ''), 'aria-label': 'Your character' },
        el('div', { class: 'ux-you-top' },
          el('div', { class: 'ux-you-name' }, el('h2', {}, r.name || 'Unnamed'), el('p', {}, whoIs(r))),
          el('div', { class: 'ux-you-acts' },
            el('button', { class: 'btn primary', onclick: () => openPlay(r.id) }, t && (t.mine || t.needInit) ? (t.mine ? 'Your turn: open Play' : 'Roll initiative') : 'Open the Play sheet'),
            el('a', { class: 'btn', href: '#tab=chars&char=' + encodeURIComponent(r.id) }, 'Sheet'))),
        el('div', { class: 'ux-you-grid' },
          el('div', { class: 'ux-vital' + (down ? ' down' : pct <= 33 ? ' low' : '') },
            el('span', { class: 'k' }, 'Hit points'),
            el('span', { class: 'v' }, String(L.hp), el('small', {}, ' / ' + (L.max || '–'))),
            el('span', { class: 'ux-mbar big', 'aria-hidden': 'true' }, el('i', { style: 'width:' + pct + '%' })),
            L.temp ? el('span', { class: 'sub' }, '+' + L.temp + ' temporary') : F && F.thp ? el('span', { class: 'sub' }, 'Armour: ' + F.thp + ' temp HP each long rest') : null,
            down ? el('span', { class: 'ux-chip bad' }, (saves.pass | 0) >= 3 ? 'Stable' : (saves.fail | 0) >= 3 ? 'Dead' : 'Down · death saves ' + (saves.pass | 0) + ' passed, ' + (saves.fail | 0) + ' failed') : null),
          el('div', { class: 'ux-vital-side' },
            F ? el('div', { class: 'ux-stat' }, el('span', { class: 'k' }, 'Defence'), el('span', { class: 'v' }, '+' + (F.defence | 0)), F.minHit ? el('span', { class: 'sub' }, 'Min hit ' + F.minHit) : null) : null,
            F ? el('div', { class: 'ux-stat' }, el('span', { class: 'k' }, 'Level'), el('span', { class: 'v' }, String(F.level | 0))) : null),
          el('div', { class: 'ux-you-hp' }, el('span', { class: 'k' }, 'Took a hit, or healed?'), hpControl(r.id, { name: r.name, quick: false, where: 'tonight' }))),
        el('div', { class: 'ux-you-cond' },
          el('h3', {}, 'Conditions'),
          sts.length || (L.conc && L.conc.name) ? el('ul', { class: 'ux-affect-list' },
            ...sts.map(x => { const s0 = stOf(x[0]); return el('li', {}, el('button', { type: 'button', class: 'ux-tref', onclick: e => showStatus(x[0], e.currentTarget) }, (s0 ? s0.name : x[0]) + (x[1] > 1 ? ' ×' + x[1] : '')), s0 ? ' ' + s0.effect : ''); }),
            L.conc && L.conc.name ? el('li', {}, el('strong', {}, 'Concentrating on ' + L.conc.name)) : null) : el('p', { class: 'bs-fine' }, 'None. Your DM’s statuses show here, explained.')),
        trk.length ? el('div', { class: 'ux-you-uses' }, el('h3', {}, 'Uses left'),
          el('ul', {}, ...trk.map(u => { const left = Math.max(0, (u.max | 0) - (u.used | 0)); return el('li', { class: left ? '' : 'spent' }, el('strong', {}, String(left)), ' of ' + u.max + ' · ' + u.name); }))) : null);
      const fightBox = Dice ? Dice.fight(c, r.id, null) : null;
      const fightCard = card('The fight', fightBox || el('p', { class: 'd-note' }, 'No fight running. When your DM starts one, the turn order shows here, and whose turn it is shows on the bar at the foot of every page.'), { cls: 'ux-fightcard' + (fightBox ? '' : ' quiet') });
      const rolls = Dice ? card('Latest rolls', Dice.log(c, { limit: 5 }), { act: el('button', { class: 'mini', onclick: () => { deckTab.set(r.id, 'turn'); openPlay(r.id); } }, 'Roll dice') }) : null;
      const notes = el('textarea', { class: 'pl-notes', rows: '4', maxlength: '2000', placeholder: 'Owes the ferryman…, the name of the innkeeper, anything to remember tonight', 'aria-label': 'Notes for tonight' }, L.notes || '');
      keep(notes, 'notes:' + r.id);
      notes.addEventListener('change', () => { drafts.delete('notes:' + r.id); Play.change(r.id, 0, { notes: notes.value.slice(0, 2000) }); });
      const others = (m || []).filter(x => x.id !== r.id).slice(0, 5);
      const ns = news();
      return el('section', { class: 'ux-tn' }, headOf('Tonight at the table', camp, c),
        el('div', { class: 'ux-tn-grid' },
          el('div', { class: 'ux-tn-main' }, you, fightCard, rolls),
          el('div', { class: 'ux-tn-side' },
            H.Table && H.Table.nextCard ? H.Table.nextCard(null, true) : null,
            moneyCard(c, r),
            card('From the DM', ns.length ? el('div', { class: 'ux-news' }, ...ns) : el('p', { class: 'bs-fine' }, 'Nothing new since last session.')),
            card('Notes for tonight', [notes, el('p', { class: 'bs-fine' }, 'The same notes as on your Play sheet. Saved when you click away.')]),
            others.length ? card('Your other characters', el('div', { class: 'ux-others' }, ...others.map(x =>
              el('button', { class: 'yt-char', onclick: () => { try { localStorage.setItem('hb-last-char', JSON.stringify(x.id)); } catch (e) { /* fine */ } H.render(); } },
                el('span', { class: 'nm' }, x.name || 'Unnamed'), el('span', { class: 'sub' }, 'Make tonight’s character'))))) : null)));
    }
    function dmHome(c) {
      const camp = tableCamp();
      const rows = partyOf(c);
      if (rows && rows.length && Play) {
        const ids = rows.map(x => x.id);
        if (ids.some(id => !Play.get(id))) Play.load(ids);
        Play.watch(ids);
      }
      const fightBox = Dice ? Dice.fight(c, null, null) : null;
      const link = (tab, label, hint) => el('a', { class: 'ux-tool', href: '#tab=' + tab }, el('span', { class: 'nm' }, label), el('span', { class: 'sub' }, hint));
      const partyRows = rows == null ? el('p', { class: 'bs-fine' }, 'Opening the party…') : !rows.length ? el('p', { class: 'd-note' }, 'No characters in this campaign yet.') :
        el('ul', { class: 'ux-party' }, ...rows.map(x => {
          const L = (Play && Play.get(x.id)) || {};
          const max = L.max | 0, hp = L.hp == null ? max : L.hp | 0, pct = max ? Math.max(0, Math.min(100, Math.round(hp / max * 100))) : 0;
          const down = max > 0 && hp <= 0;
          const sts = Object.entries(L.statuses || {}).filter(s => s[1] > 0);
          return el('li', { class: 'ux-tpc' + (down ? ' down' : '') },
            el('div', { class: 'ux-tpc-who' }, el('a', { class: 'nm', href: '#tab=chars&char=' + encodeURIComponent(x.id) }, x.name),
              el('span', { class: 'v' }, max ? hp + ' / ' + max + ' HP' : 'Not played yet', L.temp ? el('span', { class: 'tmp' }, ' +' + L.temp) : null),
              el('span', { class: 'ux-mbar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + pct + '%' }))),
            el('div', { class: 'ux-tpc-st' },
              down ? el('span', { class: 'ux-chip bad' }, 'Down · saves ' + ((L.saves || {}).pass | 0) + '/' + ((L.saves || {}).fail | 0)) : null,
              ...sts.map(s => { const s0 = stOf(s[0]); return el('button', { type: 'button', class: 'ux-chip', onclick: e => showStatus(s[0], e.currentTarget) }, (s0 ? s0.name : s[0]) + (s[1] > 1 ? ' ×' + s[1] : '')); }),
              L.conc && L.conc.name ? el('span', { class: 'ux-chip conc' }, 'Conc: ' + L.conc.name) : null),
            hpControl(x.id, { name: x.name, small: true, where: 'party' }));
        }));
      const ns = news();
      return el('section', { class: 'ux-tn dm' },
        headOf('Running the session', camp, c),
        el('div', { class: 'ux-tn-grid' },
          el('div', { class: 'ux-tn-main' },
            card('The party', partyRows, { act: el('span', { class: 'ux-card-acts' }, el('a', { class: 'mini', href: '#tab=chars&char=party' }, 'Compare everyone'), el('a', { class: 'mini', href: '#tab=session' }, 'Session screen')) }),
            card('The fight', fightBox || el('p', { class: 'd-note' }, 'No fight running. Start one in the combat tracker and the party follows it on their phones.'),
              { cls: 'ux-fightcard' + (fightBox ? '' : ' quiet'), act: el('a', { class: 'mini', href: '#tab=fight' }, fightBox ? 'Run it' : 'Combat tracker') }),
            Dice ? card('Dice log', Dice.log(c, { limit: 8 })) : null),
          el('div', { class: 'ux-tn-side' },
            card('Tonight’s tools', el('div', { class: 'ux-tools' },
              link('session', 'Session screen', 'Plan, encounters, loot, reveals'),
              link('fight', 'Combat tracker', 'Turns, damage, statuses'),
              link('encounter', 'Encounters', 'Build and balance a fight'),
              link('beast', 'Bestiary', 'Stat cards'),
              link('screen', 'Table screen', 'For the TV at the table'),
              link('notes', 'Session notes', 'The party’s notebook'))),
            moneyCard(c, null),
            card('Since last session', ns.length ? el('div', { class: 'ux-news' }, ...ns) : el('p', { class: 'bs-fine' }, 'Nothing new.')))));
    }
    // app.js's home page asks first: Tonight while a session runs, else null (the usual home page)
    function home() {
      const c = liveCamp();
      if (!c) return null;
      try { return dmSide() ? dmHome(c) : playerHome(c); } catch (e) { console.warn(e); return null; }
    }

    /* ================= after every render ================= */
    let tick = 0;
    function afterRender() {
      document.body.classList.toggle('ux-playing', playing());
      document.body.classList.toggle('ux-party-page', ['party', 'bank', 'shops', 'jobs', 'stand', 'down', 'hold', 'cards', 'story', 'journal', 'zero', 'letters', 'rivals', 'cal', 'atlas'].includes(state.tab));   // the party pages' phone sizing (ux.css 19)
      document.body.classList.toggle('cx-comparing', state.tab === 'chars' && state.char === 'party' && !!document.querySelector('.cx-party'));   // Compare everyone takes the width
      // the DM's Start session card, on the usual home page while no session runs
      if (state.tab === 'all' && !state.q && user() && dmSide()) {
        const box = document.getElementById('results');
        if (box && !box.querySelector('.ux-tn') && !box.querySelector('.ux-sess')) { const s = startCard(); if (s) box.prepend(s); }
      }
      // the dice log scrolls once it's long: keyboard users can reach it and scroll it (new layout only)
      document.querySelectorAll('.dc-list:not([tabindex])').forEach(n => { n.tabIndex = 0; n.setAttribute('aria-label', 'The table’s rolls'); });
      paint();
      refocus();
      // keep the bar's numbers and the session fresh on pages that don't watch them themselves
      if (!tick) tick = setInterval(() => {
        if (document.visibilityState !== 'visible' || !user()) return;
        const c = dmSide() ? (tableCamp() || {}).id : campOf(myChar());
        const was = c ? running(c) : false;
        if (c && was) { const r = myChar(); if (r && Play && !playing() && !dmSide()) Play.load([r.id]); }
        // a session that ran out while the page was open: back to the usual home page
        if (state.tab === 'all' && !state.q && !!document.querySelector('#results > .ux-tn') !== was) H.render();
        else paint();
      }, 5000);
    }
    window.addEventListener('resize', () => { cancelAnimationFrame(paint.r); paint.r = requestAnimationFrame(paint); });
    return { home, afterRender };
  };
})();
