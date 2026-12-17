/* Rival parties (Party → Rivals). NPC adventuring parties on the guild board, per campaign. The DM makes them (a
   name, who's in them, a line about them, their Guild tier, how patient they are and how busy off the board). As the
   calendar moves, the database (rivals_tick) lets a rival take a posted contract the party has left past its due day,
   or one that's sat on the board longer than the rival's patience, if it's within the rival's tier. Rivals also do
   work off the board and climb the Guild tiers by the Charter's counts. The party sees the rivals the DM shows, what
   they've taken, and their tier. Table rival_parties in supabase/setup.sql; contracts they take show as "Taken by …"
   on the Contracts board. */
window.HandbookRivals = function (H) {
  'use strict';
  const { el, Notes, Calendar } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const render = () => H.render && H.render();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missingErr = e => /rival|does not exist|schema cache/i.test(String((e && e.message) || e || ''));
  const SETUP = 'Run the latest supabase/setup.sql in Supabase first: it adds rival parties.';
  // the Adventurers' Guild colours by tier (as on the Contracts board)
  const TIER = { 5: ['Green', 'Basic Member'], 4: ['Blue', 'Junior Member'], 3: ['Red', 'Full Member'], 2: ['Black', 'Senior Member'], 1: ['Gold', 'Elite Member'] };
  const NEXT = { 5: [['5', 10, 'Green']], 4: [['4', 20, 'Blue']], 3: [['3', 15, 'Red'], ['2', 1, 'Black']] };
  const dateOf = n => n == null ? '' : Calendar && Calendar.dateText ? Calendar.dateText(n) : `Day ${n}`;

  const C = {};   // campaign → { at, busy, rows, jobs, err }
  async function load(camp, force) {
    if (!camp || !sb() || !user()) return;
    const c = C[camp] || (C[camp] = { at: 0, busy: false, rows: null, jobs: [] });
    if (c.busy || (c.at && !force && Date.now() - c.at < 30000)) return;
    c.busy = true;
    const [r, j] = await Promise.all([
      sb().from('rival_parties').select('*').eq('campaign_id', camp).order('tier', { ascending: true }).order('name', { ascending: true }),
      sb().from('contracts').select('id, title, tier, rival_id, closed_at').eq('campaign_id', camp).eq('status', 'rival').order('closed_at', { ascending: false }).limit(60),
    ]);
    c.busy = false; c.at = Date.now();
    if (r.error) { c.err = missingErr(r.error) ? SETUP : friendly(r.error); c.rows = []; render(); return; }
    c.err = ''; c.rows = r.data || []; c.jobs = j.error ? [] : j.data || [];
    render();
  }
  const nameOf = (camp, id) => { const c = C[camp]; if (!c || !c.rows) { load(camp); return 'a rival party'; } const x = c.rows.find(r => r.id === id); return x ? x.name : 'a rival party'; };

  let msg = '', busy = false, edit = null;
  async function save(camp) {
    const E = edit; if (!E) return;
    if (!E.name.trim()) { msg = 'Give the party a name.'; render(); return; }
    const row = { campaign_id: camp, name: E.name.trim().slice(0, 80), members: E.members.trim().slice(0, 1000), about: E.about.trim().slice(0, 2000),
      tier: Math.max(1, Math.min(5, E.tier | 0)), patience: Math.max(1, Math.min(365, E.patience | 0)), pace: Math.max(0, Math.min(365, E.pace | 0)), shown: !!E.shown, active: !!E.active };
    busy = true; render();
    const r = E.id ? await sb().from('rival_parties').update(row).eq('id', E.id) : await sb().from('rival_parties').insert(row);
    busy = false;
    if (r.error) { msg = missingErr(r.error) ? SETUP : friendly(r.error); render(); return; }
    msg = 'Saved.'; edit = null; await load(camp, true);
  }
  async function del(camp, x) {
    busy = true; render();
    const r = await sb().from('rival_parties').delete().eq('id', x.id);
    busy = false; msg = r.error ? friendly(r.error) : `${x.name} are gone from the board.`; edit = null; await load(camp, true);
  }
  async function tick(camp) {
    busy = true; render();
    const r = await sb().rpc('rivals_tick', { c: camp });
    busy = false; msg = r.error ? (missingErr(r.error) ? SETUP : friendly(r.error)) : r.data ? `Rivals took ${r.data} contract${r.data === 1 ? '' : 's'}.` : 'Nothing on the board has waited long enough for them.';
    await load(camp, true);
  }

  function rivalCard(camp, x, dm) {
    const c = C[camp];
    const took = (c.jobs || []).filter(k => k.rival_id === x.id);
    const counts = x.counts || {};
    const [colour, rank] = TIER[x.tier] || ['', ''];
    const next = (NEXT[x.tier] || []).map(([k, need, col]) => `${Math.min(need, counts[k] | 0)} of ${need} ${col}`).join(', ');
    const log = (x.log || []).slice(-4).reverse();
    return el('li', { class: 'rv' + (x.shown ? '' : ' hidden') + (x.active ? '' : ' off') },
      el('div', { class: 'rv-head' },
        el('span', { class: `rv-tier t${x.tier}`, title: `Tier ${x.tier}` }, colour),
        el('strong', { class: 'rv-name' }, x.name),
        el('span', { class: 'bs-fine' }, ` · Tier ${x.tier}, ${rank}`),
        dm && !x.shown ? el('span', { class: 'tb-badge off' }, 'Hidden from the players') : null,
        dm && !x.active ? el('span', { class: 'tb-badge off' }, 'Resting') : null),
      x.members ? el('p', { class: 'rv-members' }, x.members) : null,
      x.about ? el('p', {}, x.about) : null,
      next ? el('p', { class: 'bs-fine' }, `Towards their next tier: ${next}.`) : null,
      took.length ? el('p', { class: 'rv-took' }, el('span', { class: 'k' }, 'Took from the board: '), took.slice(0, 6).map(k => k.title).join(', '), took.length > 6 ? ` and ${took.length - 6} more` : '') : null,
      log.length ? el('ul', { class: 'rv-log' }, ...log.map(l => el('li', {}, el('span', { class: 'bs-fine' }, dateOf(l.day) + ': '), l.text))) : null,
      dm ? el('button', { type: 'button', class: 'mini', onclick: () => { edit = { id: x.id, name: x.name, members: x.members || '', about: x.about || '', tier: x.tier, patience: x.patience, pace: x.pace, shown: x.shown, active: x.active }; render(); } }, 'Change') : null);
  }

  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Rivals · Player’s Handbook';
    if (!ctx.gate(box, 'Rivals', 'The other adventuring parties on the guild board. Sign in to see them.')) return;
    const camp = ctx.campId();
    if (!camp) { box.replaceChildren(el('div', { class: 'empty' }, 'Join a campaign to see its rivals.')); return; }
    const c = C[camp];
    if (!c || !c.rows) { load(camp); box.replaceChildren(el('div', { class: 'empty' }, 'Checking the guild board…')); return; }
    const dm = admin();
    const E = edit;
    const num = (label, key, min, max, help) => el('label', {}, el('span', { class: 'k' }, label), el('input', { type: 'number', min: String(min), max: String(max), value: String(E[key]), class: 'cc-small', oninput: e => { E[key] = parseInt(e.target.value, 10) || 0; } }), help ? el('span', { class: 'bs-fine' }, help) : null);
    const editor = dm && E ? el('section', { class: 'rv-edit framed', 'aria-label': E.id ? 'Change the rival party' : 'A new rival party' },
      el('h2', { class: 'section-head' }, E.id ? `Change ${E.name}` : 'A new rival party'),
      el('div', { class: 'tb-form' },
        el('label', {}, el('span', { class: 'k' }, 'Name'), el('input', { type: 'text', maxlength: '80', value: E.name, placeholder: 'The Gilded Hounds', oninput: e => { E.name = e.target.value; } })),
        el('label', {}, el('span', { class: 'k' }, 'Guild tier'), el('select', { class: 'select', onchange: e => { E.tier = +e.target.value; } }, ...[5, 4, 3, 2, 1].map(t => el('option', { value: String(t), selected: E.tier === t }, `Tier ${t}: ${TIER[t][0]}`)))),
        el('label', { class: 'wide' }, el('span', { class: 'k' }, 'Who’s in it'), el('input', { type: 'text', maxlength: '1000', value: E.members, placeholder: 'Brannoc (leader, a loud dwarf), Ysolde, the twins', oninput: e => { E.members = e.target.value; } })),
        el('label', { class: 'wide' }, el('span', { class: 'k' }, 'About them'), el('textarea', { rows: '2', maxlength: '2000', oninput: e => { E.about = e.target.value; } }, E.about)),
        num('Patience (days)', 'patience', 1, 365, 'How long a contract sits on the board before they take it'),
        num('Off-board work (days)', 'pace', 0, 365, 'One job at their own colour this often; 0 for none'),
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: E.shown, onchange: e => { E.shown = e.target.checked; } }), 'The players can see them'),
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: E.active, onchange: e => { E.active = e.target.checked; } }), 'Active (taking work)'),
        el('div', { class: 'tb-actions wide' },
          el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => save(camp) }, 'Save'),
          el('button', { type: 'button', class: 'btn small', onclick: () => { edit = null; render(); } }, 'Cancel'),
          E.id ? (E.ask ? el('span', {}, 'Remove them for good? ', el('button', { type: 'button', class: 'mini danger', onclick: () => del(camp, E) }, 'Yes, remove'), el('button', { type: 'button', class: 'mini', onclick: () => { E.ask = false; render(); } }, 'Keep them'))
            : el('button', { type: 'button', class: 'mini danger', onclick: () => { E.ask = true; render(); } }, 'Remove…')) : null))) : null;
    const rows = c.rows;
    box.replaceChildren(el('div', { class: 'tb-list rv-page' },
      el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'Rivals'), ctx.campSel(),
        dm ? el('button', { type: 'button', class: 'btn small primary', onclick: () => { edit = { id: null, name: '', members: '', about: '', tier: 5, patience: 10, pace: 7, shown: true, active: true }; render(); } }, '+ A rival party') : null),
      el('p', { class: 'd-note' }, dm ? 'Other parties on the guild board. As the calendar moves they take contracts the party leaves too long (past the due day, or longer than their patience) if the job is within their tier, and they climb the Guild tiers by the Charter’s counts.'
        : 'Other adventurers on the guild board. Leave a contract too long and they may take it.'),
      c.err ? el('p', { class: 'notice' }, c.err) : null,
      msg ? el('p', { class: 'notes-msg' + (/^(Saved|Rivals took|Nothing)/.test(msg) ? ' ok' : ''), role: 'status' }, msg) : null,
      editor,
      dm && rows.length ? el('div', { class: 'cc-row' }, el('button', { type: 'button', class: 'mini', disabled: busy, onclick: () => tick(camp) }, 'Check the board now')) : null,
      rows.length ? el('ul', { class: 'rv-list' }, ...rows.map(x => rivalCard(camp, x, dm))) : !c.err ? el('div', { class: 'empty' }, dm ? 'No rivals yet. Add a party to compete with yours.' : 'No rivals on the board yet.') : null));
  }
  return { page, load, nameOf };
};
