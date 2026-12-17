/* Session zero and table safety (Party → Session zero), and the X-card.
   - The page, per campaign: the tone, what to expect, the lines (never in the game) and veils (can happen, but off
     screen) the table agrees, and the DM's notes. Each player ticks that they agree; a change by the DM asks everyone
     again. Players can ask for a line or a veil privately: only the DM sees it, without their name unless they add it.
   - The X-card: a player taps it (on the table bar in the new layout, on the Play sheet and on this page) and only the
     DM is told, with no name unless the player adds it. The DM's screen shows a quiet notice on any page, whichever
     layout, within about 15 seconds.
   Tables (supabase/setup.sql): campaign_safety, safety_agree, safety_asks, x_cards; functions safety_agree_now,
   safety_ask, x_card. */
window.HandbookSafety = function (H) {
  'use strict';
  const { el, Notes } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const render = () => H.render && H.render();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missingErr = e => /campaign_safety|safety_|x_card|does not exist|schema cache|function/i.test(String((e && e.message) || e || ''));
  const SETUP = 'Run the latest supabase/setup.sql in Supabase first: it adds session zero and the X-card.';
  const linesOf = t => String(t || '').split(/\n+/).map(x => x.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean).slice(0, 60).map(x => x.slice(0, 200));
  const date = t => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
  const clock = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  // common topics to talk through at session zero, offered to the DM as one-tap lines or veils
  const TOPICS = ['Spiders and insects', 'Harm to children', 'Harm to animals', 'Sexual content', 'Sexual violence', 'Torture', 'Self-harm', 'Graphic gore',
    'Body horror', 'Slavery', 'Real-world hate and slurs', 'Drowning and suffocation', 'Fire and burning', 'Being trapped or buried', 'Mind control',
    'Pregnancy and childbirth', 'Addiction', 'Romance between characters', 'Character death', 'Players against each other'];

  /* ---------- data, per campaign ---------- */
  const C = {};
  async function load(camp, force) {
    if (!camp || !sb() || !user()) return;
    const c = C[camp] || (C[camp] = { at: 0, busy: false });
    if (c.busy || (c.at && !force)) return;
    c.busy = true;
    const dm = admin();
    const [s, a, m, p, asks, xs] = await Promise.all([
      sb().from('campaign_safety').select('data, version, updated_at').eq('campaign_id', camp).maybeSingle(),
      sb().from('safety_agree').select('user_id, version, at').eq('campaign_id', camp),
      sb().from('campaign_members').select('user_id').eq('campaign_id', camp),
      sb().from('profiles').select('id, display_name'),
      dm ? sb().from('safety_asks').select('id, user_id, kind, body, done, at').eq('campaign_id', camp).order('at', { ascending: false }).limit(50) : null,
      dm ? sb().from('x_cards').select('id, who, note, seen, at').eq('campaign_id', camp).order('at', { ascending: false }).limit(20) : null,
    ]);
    c.busy = false; c.at = Date.now();
    if (s.error) { c.missing = missingErr(s.error); c.err = c.missing ? '' : friendly(s.error); render(); return; }
    c.missing = false; c.err = '';
    c.row = s.data || null;
    c.agree = (a && a.data) || [];
    c.members = ((m && m.data) || []).map(x => x.user_id);
    c.people = new Map(((p && p.data) || []).map(x => [x.id, x.display_name]));
    c.asks = (asks && asks.data) || [];
    c.xs = (xs && xs.data) || [];
    render();
  }

  let msg = '', msgOk = false, busy = false;
  const say = (t, ok) => { msg = t; msgOk = !!ok; };
  async function run(p, done) {
    busy = true; render();
    let r; try { r = await p; } catch (e) { r = { error: e }; }
    busy = false;
    if (r && r.error) { say(missingErr(r.error) ? SETUP : friendly(r.error)); render(); return null; }
    if (done) say(done, true);
    return r || {};
  }

  /* ---------- the X-card ---------- */
  const xSent = new Map();   // campaign → time last sent from this device
  let xNamed = false;
  async function sendX(camp, named, note) {
    const r = await sb().rpc('x_card', { c: camp, named: !!named, note: note || null });
    if (r.error) return missingErr(r.error) ? SETUP : friendly(r.error);
    xSent.set(camp, Date.now());
    return '';
  }
  // the bar's button (kind 'bar'), or an inline one for the Play sheet and this page
  function xButton(camp, kind) {
    if (!camp || !user()) return null;
    const sent = Date.now() - (xSent.get(camp) || 0) < 8000;
    const b = el('button', { type: 'button', class: kind === 'bar' ? 'ux-tb-btn sf-xbar' + (sent ? ' sent' : '') : 'btn small sf-x' + (sent ? ' sent' : ''), 'data-k': 'xcard',
      'aria-label': sent ? 'X-card sent to your DM only' : 'X-card: tell only the DM that something needs to change', title: 'X-card: tells only your DM, with no name' },
      kind === 'bar' ? el('span', { class: 'ux-ico sf-xico', 'aria-hidden': 'true' }, '✕') : null,
      el('span', { class: kind === 'bar' ? 'lb' : '' }, sent ? 'Sent to the DM' : 'X-card'));
    b.addEventListener('click', async () => {
      if (Date.now() - (xSent.get(camp) || 0) < 8000) return;
      b.disabled = true;
      const err = await sendX(camp, kind === 'page' && xNamed, null);
      b.disabled = false;
      if (err) { say(err); render(); return; }
      if (window.HandbookUX && window.HandbookUX.toast) window.HandbookUX.toast('X-card sent. Only your DM is told, and not who.');
      say('X-card sent. Only your DM is told' + (kind === 'page' && xNamed ? ', with your name.' : ', and not who.'), true);
      render();
      setTimeout(render, 8100);
    });
    return b;
  }

  /* ---------- the DM's quiet notice, on any page ---------- */
  let pollT = 0, shown = new Set(), notice = null, campNames = new Map();
  function init() {
    if (Notes && Notes.onAuth) Notes.onAuth(() => { clearInterval(pollT); pollT = 0; if (admin()) start(); else hide(); });
    setTimeout(() => { if (admin()) start(); }, 2500);
  }
  function start() {
    if (pollT) return;
    poll();
    pollT = setInterval(() => { if (document.visibilityState === 'visible') poll(); }, 15000);
  }
  async function poll() {
    if (!admin() || !sb()) return;
    const r = await sb().from('x_cards').select('id, campaign_id, who, note, at').eq('seen', false).gt('at', new Date(Date.now() - 12 * 3600000).toISOString()).order('at', { ascending: false }).limit(5);
    if (r.error || !r.data) return;
    if (r.data.some(x => !campNames.has(x.campaign_id))) {
      const q = await sb().from('campaigns').select('id, name');
      for (const x of (q && q.data) || []) campNames.set(x.id, x.name);
    }
    const fresh = r.data.filter(x => !shown.has(x.id));
    if (!r.data.length) { hide(); return; }
    if (fresh.length || !notice) show(r.data);
  }
  function hide() { if (notice) { notice.remove(); notice = null; } }
  function show(rows) {
    for (const x of rows) shown.add(x.id);
    hide();
    const x = rows[0];
    notice = el('div', { class: 'sf-notice', role: 'alert' },
      el('strong', {}, 'X-card'),
      el('span', {}, `${campNames.get(x.campaign_id) ? campNames.get(x.campaign_id) + ', ' : ''}${clock(x.at)}: something in the scene needs to change. Move on; no questions asked.`),
      x.who || x.note ? el('span', { class: 'sf-who' }, [x.who ? `From ${x.who}.` : '', x.note ? `“${x.note}”` : ''].filter(Boolean).join(' ')) : null,
      rows.length > 1 ? el('span', { class: 'sf-who' }, `${rows.length} not yet seen.`) : null,
      el('button', { type: 'button', class: 'btn small', onclick: async () => {
        const ids = rows.map(y => y.id);
        hide();
        await sb().from('x_cards').update({ seen: true }).in('id', ids);
        for (const k of Object.keys(C)) if (C[k]) C[k].at = 0;
      } }, 'Got it'));
    document.body.append(notice);
  }

  /* ---------- the page ---------- */
  let editing = false, lastShown = 0;
  const E = { tone: '', expect: '', lines: '', veils: '', notes: '' };
  const ASK = { kind: 'veil', body: '', named: false };
  function startEdit(c) {
    const d = (c.row && c.row.data) || {};
    E.tone = d.tone || ''; E.expect = d.expect || ''; E.lines = (d.lines || []).join('\n'); E.veils = (d.veils || []).join('\n'); E.notes = d.notes || '';
    editing = true;
  }
  async function save(camp) {
    const data = { tone: E.tone.trim().slice(0, 3000), expect: E.expect.trim().slice(0, 6000), lines: linesOf(E.lines), veils: linesOf(E.veils), notes: E.notes.trim().slice(0, 6000) };
    const r = await run(sb().from('campaign_safety').upsert({ campaign_id: camp, data }), 'Saved. Players who agreed before are asked to look again.');
    if (r) { editing = false; await load(camp, true); }
  }
  const field = (label, k, rows, ph) => el('label', { class: 'jr-f' }, el('span', { class: 'k' }, label),
    el('textarea', { rows, maxlength: 6000, placeholder: ph || '', 'data-sf': k, oninput: e => { E[k] = e.target.value; } }, E[k]));
  function addTopic(k, t) {
    const have = new Set([...linesOf(E.lines), ...linesOf(E.veils)].map(x => x.toLowerCase()));
    if (have.has(t.toLowerCase())) return;
    E[k] = (E[k].trim() ? E[k].trim() + '\n' : '') + t;
    render();
  }

  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Session zero · Player’s Handbook';
    if (!ctx.gate(box, 'Session zero', 'Your table’s tone, what to expect, and the lines and veils everyone agrees. Sign in to see it.')) return;
    const camp = ctx.campId();
    const back = Date.now() - lastShown > 3000;
    lastShown = Date.now();
    const c = C[camp];
    if (!c || !c.at) { load(camp); box.replaceChildren(el('div', { class: 'empty' }, 'Opening session zero…')); return; }
    if (back && !editing) load(camp, true);
    const dm = admin();
    const d = (c.row && c.row.data) || null;
    const me = user() && user().id;
    const mineA = (c.agree || []).find(a => a.user_id === me);
    const ver = c.row ? c.row.version : 0;
    const list = (xs, empty) => xs && xs.length ? el('ul', { class: 'sf-list' }, ...xs.map(x => el('li', {}, x))) : el('p', { class: 'bs-fine' }, empty);
    const head = el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'Session zero'), ctx.campSel());
    if (c.missing) { box.replaceChildren(el('div', { class: 'tb-list sf' }, head, el('p', { class: 'notes-msg' }, dm ? SETUP : 'Your DM hasn’t switched this on yet.'))); return; }
    const kids = [head,
      c.err ? el('p', { class: 'notes-msg' }, c.err) : null,
      msg ? el('p', { class: 'notes-msg' + (msgOk ? ' ok' : ''), role: 'status' }, msg) : null,
      el('p', { class: 'd-note' }, 'What kind of game this is, and what stays out of it. Lines never come into the game. Veils can happen, but off screen: the story moves past them. Anyone can tap the X-card at any time, with no reason needed: only the DM is told, and the scene moves on.')];
    if (dm && editing) {
      kids.push(el('section', { class: 'sf-edit framed', 'aria-label': 'Write session zero' },
        field('The tone of the game', 'tone', 3, 'Grim and grounded, with room for laughs. Death is real but rare.'),
        field('What to expect (how we play, how often, what the players can expect from each other and from me)', 'expect', 5, 'We play every other Friday. Phones away during fights. Characters work together.'),
        field('Lines: never in the game (one a line)', 'lines', 5),
        field('Veils: happen off screen (one a line)', 'veils', 5),
        el('div', { class: 'sf-topics' }, el('span', { class: 'k' }, 'Common topics: tap to add as a line or a veil'),
          ...TOPICS.map(t => el('span', { class: 'sf-topic' }, t,
            el('button', { type: 'button', class: 'mini', 'aria-label': `${t} as a line`, onclick: () => addTopic('lines', t) }, 'Line'),
            el('button', { type: 'button', class: 'mini', 'aria-label': `${t} as a veil`, onclick: () => addTopic('veils', t) }, 'Veil')))),
        field('Anything else', 'notes', 3),
        el('div', { class: 'jr-btns' },
          el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => save(camp) }, busy ? 'Saving…' : 'Save'),
          el('button', { type: 'button', class: 'mini', onclick: () => { editing = false; render(); } }, 'Cancel'))));
    } else if (!d) {
      kids.push(el('div', { class: 'empty' }, el('strong', {}, 'Nothing here yet'), dm ? 'Write the tone, what to expect and the lines and veils, ideally together at your first session.' : 'Your DM hasn’t written this yet. You can still ask for a line or veil below, privately.'),
        dm ? el('div', { class: 'jr-add' }, el('button', { type: 'button', class: 'btn small primary', onclick: () => { startEdit(c); render(); } }, 'Write session zero')) : null);
    } else {
      kids.push(el('section', { class: 'sf-page framed' },
        el('h2', { class: 'cc-h3' }, 'The tone'), d.tone ? el('p', { class: 'sf-p' }, d.tone) : el('p', { class: 'bs-fine' }, 'Not written yet.'),
        el('h2', { class: 'cc-h3' }, 'What to expect'), d.expect ? el('div', { class: 'sf-p' }, ...String(d.expect).split(/\n{2,}/).map(t => el('p', {}, t))) : el('p', { class: 'bs-fine' }, 'Not written yet.'),
        el('div', { class: 'sf-lv' },
          el('div', {}, el('h2', { class: 'cc-h3' }, 'Lines'), el('p', { class: 'bs-fine' }, 'Never in the game.'), list(d.lines, 'None yet.')),
          el('div', {}, el('h2', { class: 'cc-h3' }, 'Veils'), el('p', { class: 'bs-fine' }, 'Can happen, off screen.'), list(d.veils, 'None yet.'))),
        d.notes ? [el('h2', { class: 'cc-h3' }, 'Also'), el('p', { class: 'sf-p' }, d.notes)] : null,
        el('p', { class: 'bs-fine' }, `Last changed ${date(c.row.updated_at)}.`),
        dm ? el('div', { class: 'jr-btns' }, el('button', { type: 'button', class: 'btn small', onclick: () => { startEdit(c); render(); } }, 'Change it')) : null));
      // who has agreed
      const people = (c.members || []).filter(u => u !== me || !dm);
      const agreeRow = u => { const a = (c.agree || []).find(x => x.user_id === u); return el('li', { class: a && a.version === ver ? 'ok' : a ? 'old' : '' }, el('span', { class: 'mk', 'aria-hidden': 'true' }, a && a.version === ver ? '✓' : '○'), c.people.get(u) || 'A player', el('span', { class: 'bs-fine' }, a ? (a.version === ver ? ` agreed ${date(a.at)}` : ' agreed to an earlier version') : ' not yet')); };
      kids.push(el('section', { class: 'sf-agree', 'aria-label': 'Who has agreed' },
        !dm ? (mineA && mineA.version === ver
          ? el('p', { class: 'notes-msg ok' }, `You agreed on ${date(mineA.at)}.`)
          : el('div', { class: 'sf-agree-me' }, el('p', {}, mineA ? 'This page has changed since you agreed.' : 'Read it through, then:'),
            el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => run(sb().rpc('safety_agree_now', { c: camp }), 'Thank you. The DM can see you’ve agreed.').then(r => { if (r) load(camp, true); }) }, mineA ? 'I agree to the new version' : 'I agree to these'))) : null,
        people.length ? [el('h2', { class: 'cc-h3' }, 'The table'), el('ul', { class: 'sf-people' }, ...people.map(agreeRow))] : null));
    }
    // players: ask privately, and the X-card
    if (!dm) {
      kids.push(el('section', { class: 'sf-ask framed', 'aria-label': 'Ask privately' },
        el('h2', { class: 'cc-h3' }, 'Ask the DM privately'),
        el('p', { class: 'bs-fine' }, 'Something you’d like as a line or a veil, or anything else. Only the DM sees it, and not who sent it unless you tick the box.'),
        el('div', { class: 'jr-factform' },
          el('select', { class: 'select', 'aria-label': 'What it is', onchange: e => { ASK.kind = e.target.value; } }, ...[['veil', 'A veil'], ['line', 'A line'], ['note', 'Something else']].map(([k, l]) => el('option', { value: k, selected: ASK.kind === k }, l))),
          el('input', { type: 'text', maxlength: 500, placeholder: 'What you’d like', 'aria-label': 'What you’d like', value: ASK.body, oninput: e => { ASK.body = e.target.value; } })),
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: ASK.named, onchange: e => { ASK.named = e.target.checked; } }), 'Put my name to it'),
        el('div', { class: 'jr-btns' }, el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: () => {
          if (!ASK.body.trim()) { say('Write what you’d like first.'); render(); return; }
          run(sb().rpc('safety_ask', { c: camp, k: ASK.kind, body: ASK.body, named: ASK.named }), 'Sent to the DM, privately.').then(r => { if (r) { ASK.body = ''; render(); } });
        } }, 'Send to the DM'))),
      el('section', { class: 'sf-xsec framed', 'aria-label': 'The X-card' },
        el('h2', { class: 'cc-h3' }, 'The X-card'),
        el('p', { class: 'bs-fine' }, 'Tap it whenever something in the game isn’t OK for you. No reason needed, and nobody asks. Only the DM is told, and they move the scene on. It’s also on the table bar during a session and on your Play sheet.'),
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: xNamed, onchange: e => { xNamed = e.target.checked; } }), 'Tell the DM it was me'),
        xButton(camp, 'page')));
    } else {
      const open = (c.asks || []).filter(a => !a.done);
      kids.push(el('section', { class: 'sf-asks framed', 'aria-label': 'Asked privately' },
        el('h2', { class: 'cc-h3' }, 'Asked privately'),
        open.length ? el('ul', { class: 'sf-asklist' }, ...open.map(a => el('li', {},
          el('span', { class: 'sf-kind' }, a.kind === 'line' ? 'Line' : a.kind === 'veil' ? 'Veil' : 'Note'), ' ', a.body,
          el('span', { class: 'bs-fine' }, ` · ${a.user_id ? c.people.get(a.user_id) || 'a player' : 'no name'}, ${date(a.at)}`),
          el('span', { class: 'jr-btns' },
            a.kind !== 'note' ? el('button', { type: 'button', class: 'mini', disabled: busy, onclick: async () => {
              const dd = { ...((c.row && c.row.data) || {}) }; const k = a.kind === 'line' ? 'lines' : 'veils';
              dd[k] = [...(dd[k] || []), a.body.slice(0, 200)];
              const r = await run(sb().from('campaign_safety').upsert({ campaign_id: camp, data: dd }));
              if (r) { await sb().from('safety_asks').update({ done: true }).eq('id', a.id); say(`Added to the ${k}.`, true); load(camp, true); }
            } }, a.kind === 'line' ? 'Add to the lines' : 'Add to the veils') : null,
            el('button', { type: 'button', class: 'mini', disabled: busy, onclick: () => run(sb().from('safety_asks').update({ done: true }).eq('id', a.id), 'Marked done.').then(r => { if (r) load(camp, true); }) }, 'Done'))))) : el('p', { class: 'bs-fine' }, 'Nothing waiting. Players can ask for a line or veil here without anyone else seeing.')),
      el('section', { class: 'sf-xlog framed', 'aria-label': 'X-cards' },
        el('h2', { class: 'cc-h3' }, 'X-cards'),
        el('p', { class: 'bs-fine' }, 'When a player taps the X-card, a notice shows on your screen, on any page. Recent ones:'),
        (c.xs || []).length ? el('ul', { class: 'sf-asklist' }, ...c.xs.map(x => el('li', {}, `${date(x.at)} ${clock(x.at)}`, x.who ? ` · ${x.who}` : ' · no name', x.note ? ` · “${x.note}”` : '', x.seen ? '' : el('span', { class: 'cc-tag' }, 'Not seen')))) : el('p', { class: 'bs-fine' }, 'None yet.')));
    }
    box.replaceChildren(el('div', { class: 'tb-list sf' }, ...kids));
  }

  const xSentNow = camp => Date.now() - (xSent.get(camp) || 0) < 8000;
  return { init, page, xButton, xSent: xSentNow, load };
};
