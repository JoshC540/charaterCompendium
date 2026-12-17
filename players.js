/* Player tracker (DM → Player tracker). Each character in a campaign at a glance, for the DM alone:
   - Hooks: the DM's own list of threads to pull for that player (player_hooks), plus what is waiting on the DM
     anyway: letters to answer and downtime plans to review.
   - Not spent yet: what's left to choose on the sheet (SP, feats, boons, stat improvements, soft skill ranks, hit
     dice, I.M.P.), and a level the DM gave that they haven't taken.
   - Last in the light: their last roll, last Mark, last moment of the night and last handout given to them alone.
   A short version sits on the Session screen. */
window.HandbookPlayers = function (H) {
  'use strict';
  const { el, Notes, Creator, Calendar, go } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const render = () => H.render && H.render();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missingErr = e => /player_hooks|does not exist|schema cache/i.test(String((e && e.message) || e || ''));
  const SETUP = 'Run the latest supabase/setup.sql in Supabase first: it adds the player tracker.';
  const opt = p => p.then(r => (r && r.error ? { data: [] } : r), () => ({ data: [] }));

  const C = {};   // campaign → { at, busy, chars, people, hooks, rolls, marks, moments, hos, letters, plans, err }
  async function load(camp, force) {
    if (!camp || !sb() || !user() || !admin()) return;
    const c = C[camp] || (C[camp] = { at: 0, busy: false, chars: null });
    if (c.busy || (c.at && !force && Date.now() - c.at < 30000)) return;
    c.busy = true;
    const [ch, pr, hk, ro, mk, mo, ho, lt, pl] = await Promise.all([
      sb().from('characters').select('id, name, owner_id, data, updated_at').eq('campaign_id', camp).order('name', { ascending: true }),
      opt(sb().from('profiles').select('id, display_name')),
      sb().from('player_hooks').select('*').eq('campaign_id', camp),
      opt(sb().from('rolls').select('character_id, what, created_at').eq('campaign_id', camp).order('created_at', { ascending: false }).limit(1500)),
      opt(sb().from('mark_awards').select('character_id, name, deed, at').eq('campaign_id', camp).order('at', { ascending: false }).limit(200)),
      opt(sb().from('moment_polls').select('winner, created_at').eq('campaign_id', camp).order('created_at', { ascending: false }).limit(60)),
      opt(sb().from('handouts').select('title, to_users, shown_at').eq('campaign_id', camp).eq('shown', true).order('shown_at', { ascending: false }).limit(300)),
      opt(sb().from('letters').select('character_id, to_name, reply').eq('campaign_id', camp).is('reply', null)),
      opt(sb().from('downtime_plans').select('character_id, kind, status').eq('campaign_id', camp).eq('status', 'pending')),
    ]);
    c.busy = false; c.at = Date.now();
    if (ch.error) { c.err = friendly(ch.error); c.chars = []; render(); return; }
    c.err = hk.error ? (missingErr(hk.error) ? SETUP : friendly(hk.error)) : '';
    c.chars = ch.data || [];
    c.people = new Map((pr.data || []).map(p => [p.id, p.display_name]));
    c.hooks = new Map((hk.data || []).map(h => [h.character_id, h]));
    c.rolls = ro.data || []; c.marks = mk.data || []; c.moments = (mo.data || []).filter(m => m.winner && m.winner.character_id); c.hos = (ho.data || []).filter(h => Array.isArray(h.to_users) && h.to_users.length);
    c.letters = lt.data || []; c.plans = pl.data || [];
    render();
  }

  const ago = t => {
    if (!t) return '';
    const m = Math.round((Date.now() - Date.parse(t)) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60); if (h < 36) return `${h} h ago`;
    const d = Math.round(h / 24); return d < 60 ? `${d} days ago` : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  const PLAN = { craft: 'crafting', train: 'training', work: 'work', research: 'research', faction: 'faction work', carouse: 'carousing', recover: 'recovery' };

  // one character's line of facts
  function factsOf(c, x) {
    const live = (H.Play && H.Play.get && H.Play.get(x.id)) || {};
    const T = Creator && Creator.todosOf ? Creator.todosOf(x.data) : null;
    const owed = (live.levelTo | 0) > ((T && T.level) | 0) ? live.levelTo | 0 : 0;
    const unspent = [...(owed ? [`Level ${owed} to take`] : []), ...((T && T.list) || [])];
    const roll = c.rolls.find(r => r.character_id === x.id);
    const mark = c.marks.find(m => m.character_id === x.id);
    const moment = c.moments.find(m => m.winner && m.winner.character_id === x.id);
    const ho = c.hos.find(h => Array.isArray(h.to_users) && h.to_users.includes(x.owner_id));
    const H0 = c.hooks.get(x.id) || { hooks: [], note: '' };
    const open = (H0.hooks || []).filter(h => !h.done);
    const auto = [
      ...c.letters.filter(l => l.character_id === x.id).map(l => `A letter to ${l.to_name} waits for your answer`),
      ...c.plans.filter(p => p.character_id === x.id).map(p => `A downtime plan (${PLAN[p.kind] || p.kind}) waits for your review`),
    ];
    const last = [roll && roll.created_at, mark && mark.at, moment && moment.created_at, ho && ho.shown_at].filter(Boolean).sort().pop() || null;
    return { live, unspent, roll, mark, moment, ho, H0, open, auto, last, level: (T && T.level) || null };
  }

  let msg = '', busy = false;
  const draft = new Map();   // character → the hook being typed
  async function saveHooks(camp, x, hooks, note) {
    busy = true; msg = ''; render();
    const r = await sb().from('player_hooks').upsert({ character_id: x.id, campaign_id: camp, hooks, note: note == null ? ((C[camp].hooks.get(x.id) || {}).note || '') : note, updated_at: new Date().toISOString() });
    busy = false;
    if (r.error) { msg = missingErr(r.error) ? SETUP : friendly(r.error); render(); return; }
    await load(camp, true);
  }

  function cardFor(camp, c, x) {
    const F = factsOf(c, x);
    const hooks = F.H0.hooks || [];
    const player = c.people.get(x.owner_id) || '';
    const addHook = () => { const t = (draft.get(x.id) || '').trim(); if (!t) return; draft.delete(x.id); saveHooks(camp, x, [...hooks, { t: t.slice(0, 300), at: new Date().toISOString() }].slice(-40)); };
    return el('li', { class: 'ptk-card' },
      el('div', { class: 'ptk-top' },
        el('strong', {}, x.name), F.level ? el('span', { class: 'bs-fine' }, ` · Level ${F.level}`) : null, player ? el('span', { class: 'bs-fine' }, ` · ${player}`) : null,
        el('button', { type: 'button', class: 'linkbtn', onclick: () => go({ tab: 'chars', char: x.id }, true) }, 'Open the sheet')),
      el('div', { class: 'ptk-cols' },
        el('section', { class: 'ptk-sec' }, el('h3', { class: 'cc-h3' }, `Hooks${F.open.length + F.auto.length ? ` (${F.open.length + F.auto.length})` : ''}`),
          hooks.length || F.auto.length ? el('ul', { class: 'ptk-hooks' },
            ...F.auto.map(t => el('li', { class: 'auto' }, t)),
            ...hooks.map((h, i) => el('li', { class: h.done ? 'done' : '' },
              el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: !!h.done, disabled: busy, onchange: e => saveHooks(camp, x, hooks.map((y, j) => j === i ? { ...y, done: e.target.checked } : y)) }), h.t),
              el('button', { type: 'button', class: 'mini', disabled: busy, 'aria-label': `Remove the hook: ${h.t}`, onclick: () => saveHooks(camp, x, hooks.filter((y, j) => j !== i)) }, '×')))) : el('p', { class: 'bs-fine' }, 'No hooks yet.'),
          el('div', { class: 'ptk-add' },
            el('input', { type: 'text', maxlength: '300', 'aria-label': `A hook for ${x.name}`, placeholder: 'Their sister turns up in the city', value: draft.get(x.id) || '', oninput: e => draft.set(x.id, e.target.value), onkeydown: e => { if (e.key === 'Enter') addHook(); } }),
            el('button', { type: 'button', class: 'mini', disabled: busy, onclick: addHook }, 'Add'))),
        el('section', { class: 'ptk-sec' }, el('h3', { class: 'cc-h3' }, 'Not spent yet'),
          F.unspent.length ? el('ul', { class: 'ptk-list' }, ...F.unspent.map(t => el('li', {}, t))) : el('p', { class: 'bs-fine' }, 'Nothing waiting.')),
        el('section', { class: 'ptk-sec' }, el('h3', { class: 'cc-h3' }, 'Last in the light'),
          el('ul', { class: 'ptk-list' },
            el('li', {}, F.roll ? `Rolled ${F.roll.what ? F.roll.what.toLowerCase() + ' ' : ''}${ago(F.roll.created_at)}` : 'No rolls in the log yet'),
            F.mark ? el('li', {}, `Earned ${F.mark.name} ${ago(F.mark.at)}`) : null,
            F.moment ? el('li', {}, `Moment of the night ${ago(F.moment.created_at)}: ${F.moment.winner.text || ''}`) : null,
            F.ho ? el('li', {}, `A handout for them alone (${F.ho.title}) ${ago(F.ho.shown_at)}`) : null))),
      el('label', { class: 'ptk-note' }, el('span', { class: 'k' }, 'Your note'),
        el('textarea', { rows: '2', maxlength: '4000', 'aria-label': `Your note on ${x.name}`, onchange: e => saveHooks(camp, x, hooks, e.target.value.slice(0, 4000)) }, F.H0.note || '')));
  }

  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Player tracker · Player’s Handbook';
    if (!ctx.gate(box, 'Player tracker', 'Each player at a glance. Sign in first.')) return;
    if (!admin()) { box.replaceChildren(el('div', { class: 'empty' }, 'The player tracker is the DM’s.')); return; }
    const camp = ctx.campId();
    if (!camp) { box.replaceChildren(el('div', { class: 'empty' }, 'Make a campaign first.')); return; }
    load(camp);
    const c = C[camp];
    if (!c || !c.chars) { box.replaceChildren(el('div', { class: 'empty' }, 'Opening the party…')); return; }
    if (H.Play && H.Play.watch) H.Play.watch(c.chars.map(x => x.id));
    const order = c.chars.map(x => ({ x, F: factsOf(c, x) })).sort((a, b) => (Date.parse(a.F.last || 0) - Date.parse(b.F.last || 0)));
    box.replaceChildren(el('div', { class: 'tb-list ptk-page' },
      el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'Player tracker'), ctx.campSel(),
        el('button', { type: 'button', class: 'mini', disabled: busy || c.busy, onclick: () => load(camp, true) }, 'Look again')),
      el('p', { class: 'd-note' }, 'Only you see this. Each character’s hooks, what they haven’t spent and when they last had the spotlight; the one longest out of it comes first.'),
      c.err ? el('p', { class: 'notice' }, c.err) : null,
      msg ? el('p', { class: 'notes-msg', role: 'status' }, msg) : null,
      !c.chars.length ? el('div', { class: 'empty' }, 'No characters in this campaign yet.') : el('ul', { class: 'ptk-cards' }, ...order.map(o => cardFor(camp, c, o.x)))));
  }

  // the Session screen's short version
  function sessionBody(camp) {
    if (!admin() || !camp) return null;
    load(camp);
    const c = C[camp];
    if (!c || !c.chars) return el('p', { class: 'bs-fine' }, 'Opening the party…');
    if (!c.chars.length) return el('p', { class: 'bs-fine' }, 'No characters in this campaign yet.');
    return el('div', { class: 'ptk-sess' },
      el('ul', { class: 'ptk-mini' }, ...c.chars.map(x => {
        const F = factsOf(c, x);
        const n = F.open.length + F.auto.length;
        return el('li', {}, el('span', { class: 'nm' }, x.name),
          el('span', { class: 'bs-fine' }, [n ? `${n} hook${n === 1 ? '' : 's'}` : 'no hooks', F.unspent.length ? `${F.unspent.length} to spend` : '', F.last ? `in the light ${ago(F.last)}` : 'not in the light yet'].filter(Boolean).join(' · ')));
      })),
      el('a', { class: 'mini', href: '#tab=players' }, 'Open the tracker'));
  }

  return { page, sessionBody, load };
};
