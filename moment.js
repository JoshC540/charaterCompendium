/* Moment of the night. When a session ends (the DM's End session in the new layout, or Open the vote on the Session
   screen in either layout) the players vote for the night's best moment from a short list the site puts together
   (natural 20s, the biggest hit, creatures downed, Marks the DM gave tonight), or write their own. The DM closes the
   vote; the winner goes into the recap the DM posts, onto that session in the timeline (Party → Story), and, when it
   names a character, into their hero's saga (saga.js reads moment_polls itself).
   Tables (supabase/setup.sql): moment_polls, moment_votes; functions moment_open, moment_vote, moment_close. */
window.HandbookMoment = function (H) {
  'use strict';
  const { el, Notes } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const render = () => H.render && H.render();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missingErr = e => /moment_|does not exist|schema cache/i.test(String((e && e.message) || e || ''));
  const SETUP = 'Run the latest supabase/setup.sql in Supabase first: it adds the moment of the night.';
  const uid = () => Math.random().toString(36).slice(2, 10);

  /* ---------- data, per campaign ---------- */
  const C = {};   // campaign → { at, busy, polls, mine: Map(poll → vote), votes: [] (DM, open poll), party: [{id, name}] }
  async function load(camp, force) {
    if (!camp || !sb() || !user()) return;
    const c = C[camp] || (C[camp] = { at: 0, busy: false, polls: null, mine: new Map(), votes: [], party: [] });
    if (c.busy || (c.at && !force && Date.now() - c.at < 30000)) return;
    c.busy = true;
    const r = await sb().from('moment_polls').select('id, status, options, winner, session_id, recapped, opened_at, closed_at').eq('campaign_id', camp).order('opened_at', { ascending: false }).limit(20);
    if (r.error) { c.busy = false; c.at = Date.now(); c.missing = missingErr(r.error); c.polls = []; render(); return; }
    c.missing = false;
    c.polls = r.data || [];
    const open = c.polls.find(p => p.status === 'open');
    const [v, party] = await Promise.all([
      open ? sb().from('moment_votes').select('poll_id, user_id, option_id, written, character_id, at').eq('poll_id', open.id) : null,
      c.party.length ? null : sb().rpc('campaign_characters', { c: camp }),
    ]);
    c.votes = (v && v.data) || [];
    c.mine = new Map(c.votes.filter(x => user() && x.user_id === user().id).map(x => [x.poll_id, x]));
    if (party && party.data) c.party = party.data.map(x => ({ id: x.id, name: x.name }));
    c.busy = false; c.at = Date.now();
    render();
  }
  const openPoll = camp => ((C[camp] && C[camp].polls) || []).find(p => p.status === 'open') || null;
  // the latest closed vote that hasn't gone into a recap yet
  const pendingWinner = camp => ((C[camp] && C[camp].polls) || []).find(p => p.status === 'closed' && !p.recapped && p.winner && p.winner.text) || null;

  let msg = '', msgOk = false, busy = false;
  const say = (t, ok) => { msg = t; msgOk = !!ok; };

  /* ---------- tonight's moments, for the DM to pick from ---------- */
  async function suggest(camp, since, tally) {
    since = since || new Date(Date.now() - 8 * 3600000).toISOString();
    const out = [];
    const [rolls, chars] = await Promise.all([
      sb().from('rolls').select('who, what, total, detail, character_id, created_at, hidden').eq('campaign_id', camp).gte('created_at', since).order('created_at', { ascending: true }).limit(3000),
      sb().from('characters').select('id, name').eq('campaign_id', camp),
    ]);
    const R = ((rolls && rolls.data) || []).filter(x => !x.hidden && x.who !== 'DM');
    for (const x of R.filter(x => x.detail && x.detail.nat === 20).slice(0, 4)) out.push({ id: uid(), kind: 'crit', character_id: x.character_id || null, text: `${x.who} rolled a natural 20 on ${x.what}` });
    const big = R.filter(x => !(x.detail && x.detail.nat != null) && /damage|attack|hit|bite|strike|smite|bolt|blast/i.test(x.what)).sort((a, b) => b.total - a.total)[0];
    if (big) out.push({ id: uid(), kind: 'hit', character_id: big.character_id || null, text: `${big.who}’s ${big.total} on ${big.what}` });
    for (const d of ((tally && tally.downed) || []).slice(-3)) out.push({ id: uid(), kind: 'kill', character_id: null, text: `${d} went down` });
    // Marks the DM gave tonight
    const ids = ((chars && chars.data) || []).map(x => x.id);
    if (ids.length) {
      const g = await sb().from('character_grants').select('character_id, data').in('character_id', ids);
      const nm = new Map(((chars && chars.data) || []).map(x => [x.id, x.name]));
      for (const row of (g && g.data) || []) for (const m of (row.data && row.data.marks) || []) {
        if (m.at && m.at >= since) out.push({ id: uid(), kind: 'mark', character_id: row.character_id, text: `${nm.get(row.character_id) || 'Someone'} earned ${m.name}${m.deed ? ': ' + m.deed : ''}` });
      }
    }
    return out.slice(0, 10);
  }

  /* ---------- the DM: open and close the vote ---------- */
  const PICK = {};   // campaign → { list, ticked: Set, own: '', since }
  async function openVote(camp, opts) {
    busy = true; render();
    const r = await sb().rpc('moment_open', { c: camp, opts: opts.map(o => ({ id: o.id, text: o.text.slice(0, 300), character_id: o.character_id || null, kind: o.kind || '' })) });
    busy = false;
    if (r.error) { say(missingErr(r.error) ? SETUP : friendly(r.error)); render(); return false; }
    say('The vote is open. Players see it on their home page and in Party → Story.', true);
    delete PICK[camp];
    await load(camp, true);
    return true;
  }
  // after the DM ends a session (ux-table.js): open the vote from tonight's suggestions, if there's no vote open
  async function autoOpen(camp) {
    if (!admin() || !camp) return '';
    await load(camp, true);
    const c = C[camp];
    if (!c || c.missing || openPoll(camp)) return '';
    let plan = null;
    try { const r = await sb().from('dm_store').select('data').eq('key', 'session:' + camp).maybeSingle(); plan = r && r.data && r.data.data; } catch (e) { plan = null; }
    const list = await suggest(camp, plan && plan.since, plan && plan.tally);
    if (!list.length) return 'Nothing stood out in the dice tonight, so no vote was opened. Open one from the Session screen with your own moments.';
    const ok = await openVote(camp, list.slice(0, 6));
    return ok ? 'The vote for the moment of the night is open.' : '';
  }
  async function closeVote(camp, p, pick) {
    busy = true; render();
    const r = await sb().rpc('moment_close', { p: p.id, pick: pick || null });
    busy = false;
    if (r.error) { say(friendly(r.error)); render(); return; }
    say(r.data && r.data.text ? `The moment of the night: ${r.data.text}. It goes into the recap.` : 'The vote is closed. Nobody voted.', true);
    await load(camp, true);
  }
  function tallyOf(p, votes) {
    const rows = (p.options || []).map(o => ({ key: 'o:' + o.id, text: o.text, n: votes.filter(v => v.option_id === o.id).length }));
    const w = new Map();
    for (const v of votes.filter(v => v.written)) { const k = 'w:' + v.written.toLowerCase(); const x = w.get(k) || { key: k, text: v.written, n: 0, written: true }; x.n++; w.set(k, x); }
    return [...rows, ...w.values()];
  }
  // the Session screen's card body: { since, tally } from tonight's plan
  function dmCard(camp, plan) {
    if (!admin() || !camp) return null;
    const c = C[camp];
    if (!c || !c.polls) { load(camp); return el('p', { class: 'bs-fine' }, 'Opening…'); }
    load(camp);
    if (c.missing) return el('p', { class: 'bs-fine' }, SETUP);
    const note = msg ? el('p', { class: 'notes-msg' + (msgOk ? ' ok' : ''), role: 'status' }, msg) : null;
    const p = openPoll(camp);
    if (p) {
      const T = tallyOf(p, c.votes || []), total = (c.votes || []).length;
      const top = Math.max(0, ...T.map(x => x.n));
      return el('div', { class: 'mo-dm' },
        el('p', { class: 'd-note' }, `The vote is open: ${total} vote${total === 1 ? '' : 's'} so far. Players see only their own vote until you close it.`),
        el('ul', { class: 'mo-tally' }, ...T.map(x => el('li', { class: x.n && x.n === top ? 'top' : '' },
          el('span', { class: 'n' }, String(x.n)), el('span', { class: 't' }, x.text, x.written ? el('span', { class: 'bs-fine' }, ' (written in)') : null),
          x.n ? el('button', { type: 'button', class: 'mini', disabled: busy, onclick: () => closeVote(camp, p, x.key) }, 'Make this the one') : null))),
        el('div', { class: 'jr-btns' },
          el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => closeVote(camp, p, null) }, 'Close the vote'),
          el('button', { type: 'button', class: 'mini', disabled: busy, onclick: () => load(camp, true) }, '↻ Refresh')),
        el('p', { class: 'bs-fine' }, 'Close takes the most votes (on a tie, the first listed). Or pick one yourself.'), note);
    }
    const w = pendingWinner(camp);
    const P = PICK[camp] || null;
    const won = w ? el('p', { class: 'mo-won' }, el('strong', {}, 'Moment of the night: '), w.winner.text, el('span', { class: 'bs-fine' }, ` (${w.winner.votes} of ${w.winner.of} vote${w.winner.of === 1 ? '' : 's'}). It goes into the next recap you post.`)) : null;
    if (!P) return el('div', { class: 'mo-dm' }, won,
      el('p', { class: 'd-note' }, 'At the end of the night, the players vote for its best moment. In the new layout this opens when you end the session.'),
      el('div', { class: 'jr-btns' }, el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: async () => {
        PICK[camp] = { list: null, ticked: new Set(), own: '' }; render();
        const list = await suggest(camp, plan && plan.since, plan && plan.tally);
        PICK[camp] = { list, ticked: new Set(list.slice(0, 6).map(x => x.id)), own: '' }; render();
      } }, 'Pick tonight’s moments')), note);
    if (!P.list) return el('p', { class: 'bs-fine' }, 'Looking through tonight’s dice…');
    const own = el('input', { type: 'text', maxlength: 300, placeholder: 'Add one of your own: Bob talked the dragon down', 'aria-label': 'Add a moment of your own', value: P.own, oninput: e => { P.own = e.target.value; } });
    const addOwn = () => { const t = P.own.trim(); if (!t) return; const x = { id: uid(), kind: 'dm', character_id: null, text: t.slice(0, 300) }; P.list.push(x); P.ticked.add(x.id); P.own = ''; render(); };
    own.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addOwn(); } });
    return el('div', { class: 'mo-dm' }, won,
      P.list.length ? el('ul', { class: 'mo-pick' }, ...P.list.map(x => el('li', {}, el('label', { class: 'toggle' },
        el('input', { type: 'checkbox', checked: P.ticked.has(x.id), onchange: e => { if (e.target.checked) P.ticked.add(x.id); else P.ticked.delete(x.id); } }), x.text)))) : el('p', { class: 'bs-fine' }, 'Nothing stood out in tonight’s dice. Add your own below.'),
      el('div', { class: 'jr-factform' }, own, el('button', { type: 'button', class: 'btn small', onclick: addOwn }, 'Add')),
      el('div', { class: 'jr-btns' },
        el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => {
          const opts = P.list.filter(x => P.ticked.has(x.id));
          if (!opts.length) { say('Tick at least one moment, or add your own.'); render(); return; }
          openVote(camp, opts.slice(0, 12));
        } }, 'Open the vote'),
        el('button', { type: 'button', class: 'mini', onclick: () => { delete PICK[camp]; render(); } }, 'Not tonight')),
      el('p', { class: 'bs-fine' }, 'Players can also write their own.'), note);
  }

  /* ---------- the players' vote ---------- */
  const W = {};   // poll → { text, cid }
  function voteCard(camp, opts) {
    if (!camp || !user()) return null;
    const c = C[camp];
    if (!c || !c.polls) { load(camp); return null; }
    load(camp);
    const p = openPoll(camp);
    if (!p) return null;
    if (admin() && !(opts && opts.dm)) return null;
    const mine = c.mine.get(p.id);
    const D = W[p.id] || (W[p.id] = { text: mine && mine.written ? mine.written : '', cid: mine && mine.character_id ? mine.character_id : '' });
    const vote = async (opt, written) => {
      busy = true; render();
      const r = await sb().rpc('moment_vote', { p: p.id, opt: opt || null, written: written || null, cid: written && D.cid ? D.cid : null });
      busy = false;
      if (r.error) { say(friendly(r.error)); render(); return; }
      say('Your vote is in. You can change it until the DM closes the vote.', true);
      await load(camp, true);
    };
    return el('section', { class: 'mo-vote framed', 'aria-label': 'Moment of the night' },
      el('h2', { class: 'mo-h' }, 'Moment of the night'),
      el('p', { class: 'bs-fine' }, mine ? 'You’ve voted. Tap another to change your mind.' : 'Vote for the best moment of the last session, or write your own.'),
      el('ul', { class: 'mo-opts' }, ...(p.options || []).map(o => el('li', {},
        el('button', { type: 'button', class: 'mo-opt' + (mine && mine.option_id === o.id ? ' on' : ''), 'aria-pressed': String(!!(mine && mine.option_id === o.id)), disabled: busy, onclick: () => vote(o.id, null) }, o.text)))),
      el('div', { class: 'mo-own' },
        el('input', { type: 'text', maxlength: 300, placeholder: 'Or write your own', 'aria-label': 'Write your own moment', value: D.text, oninput: e => { D.text = e.target.value; } }),
        c.party.length ? el('select', { class: 'select', 'aria-label': 'Who it’s about', onchange: e => { D.cid = e.target.value; } },
          el('option', { value: '' }, 'About…'), ...c.party.map(x => el('option', { value: x.id, selected: D.cid === x.id }, x.name))) : null,
        el('button', { type: 'button', class: 'btn small' + (mine && mine.written ? ' primary' : ''), disabled: busy, onclick: () => { if (D.text.trim()) vote(null, D.text.trim()); } }, mine && mine.written ? 'Update' : 'Vote for this')),
      msg ? el('p', { class: 'notes-msg' + (msgOk ? ' ok' : ''), role: 'status' }, msg) : null);
  }

  /* ---------- the recap, the timeline and the saga ---------- */
  function recapMd(camp) { const w = pendingWinner(camp); return w ? `**Moment of the night:** ${w.winner.text} (${w.winner.votes} of ${w.winner.of} vote${w.winner.of === 1 ? '' : 's'})` : ''; }
  // the recap was posted to session sid: the winner goes with it into the timeline
  async function posted(camp, sid) {
    await load(camp, true);
    const w = pendingWinner(camp);
    if (!w) return null;
    await sb().from('moment_polls').update({ recapped: true, session_id: sid || null }).eq('id', w.id);
    w.recapped = true;
    return { text: w.winner.text, character_id: w.winner.character_id || null, votes: w.winner.votes, of: w.winner.of };
  }
  return { load, dmCard, voteCard, autoOpen, recapMd, posted };
};
