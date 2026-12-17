/* Letters between sessions (Party → Letters). A player writes to someone in the world, as one of their characters:
   a person, faction or place they know from the Atlas, or anyone they name. The letter is dated by the campaign
   calendar. The DM answers in character when they have time, from the same page; the player sees the answer (and a
   line on their home page until they've read it). Only the writer and the DM read a letter. Table letters in
   supabase/setup.sql. */
window.HandbookLetters = function (H) {
  'use strict';
  const { el, Notes, Calendar, Atlas, Creator } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const render = () => H.render && H.render();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missingErr = e => /letters|does not exist|schema cache/i.test(String((e && e.message) || e || ''));
  const SETUP = 'Run the latest supabase/setup.sql in Supabase first: it adds letters.';
  const dateOf = n => n == null ? '' : Calendar && Calendar.dateText ? Calendar.dateText(n) : `Day ${n}`;

  const C = {};   // campaign → { at, busy, rows, people: Map, err }
  async function load(camp, force) {
    if (!camp || !sb() || !user()) return;
    const c = C[camp] || (C[camp] = { at: 0, busy: false, rows: null, people: new Map() });
    if (c.busy || (c.at && !force && Date.now() - c.at < 30000)) return;
    c.busy = true;
    const [r, p] = await Promise.all([
      sb().from('letters').select('*').eq('campaign_id', camp).order('created_at', { ascending: false }).limit(200),
      admin() ? sb().from('profiles').select('id, display_name') : Promise.resolve({ data: [] }),
    ]);
    c.busy = false; c.at = Date.now();
    if (r.error) { c.err = missingErr(r.error) ? SETUP : friendly(r.error); c.rows = []; render(); return; }
    c.err = ''; c.rows = r.data || [];
    c.people = new Map(((p && p.data) || []).map(x => [x.id, x.display_name]));
    render();
  }

  let msg = '', busy = false;
  const D = { char: '', to: '', toName: '', body: '' };   // the letter being written
  const R = {};   // letter id → { from, body } for the DM's answers
  async function send(camp, chars) {
    const ch = chars.find(x => x.id === D.char) || chars[0];
    const A = Atlas && Atlas.api ? Atlas.api.rows() || [] : [];
    const at = D.to && D.to !== 'other' ? A.find(x => x.id === D.to) : null;
    const to = at ? at.name : D.toName.trim();
    if (!to) { msg = 'Who is it to?'; render(); return; }
    if (!D.body.trim()) { msg = 'Write the letter first.'; render(); return; }
    busy = true; render();
    const today = Calendar && Calendar.today ? Calendar.today(camp) : null;
    const r = await sb().from('letters').insert({ campaign_id: camp, character_id: ch ? ch.id : null, char_name: ch ? (ch.name || '').slice(0, 80) : '', to_name: to.slice(0, 120), atlas_id: at ? at.id : null, body: D.body.trim().slice(0, 6000), sent_day: today });
    busy = false;
    if (r.error) { msg = missingErr(r.error) ? SETUP : friendly(r.error); render(); return; }
    msg = `Sent to ${to}. Your DM answers when they can.`; D.body = ''; D.toName = ''; D.to = '';
    await load(camp, true);
  }
  async function answer(camp, x) {
    const A = R[x.id] || {};
    if (!(A.body || '').trim()) { msg = 'Write the answer first.'; render(); return; }
    busy = true; render();
    const today = Calendar && Calendar.today ? Calendar.today(camp) : null;
    const r = await sb().from('letters').update({ reply: A.body.trim().slice(0, 6000), reply_from: (A.from || x.to_name).trim().slice(0, 120), reply_day: today, replied_at: new Date().toISOString(), seen: false }).eq('id', x.id);
    busy = false;
    if (r.error) { msg = friendly(r.error); render(); return; }
    delete R[x.id]; msg = 'Answer sent.';
    await load(camp, true);
  }
  async function seen(camp, x) { await sb().from('letters').update({ seen: true }).eq('id', x.id); x.seen = true; }
  async function del(camp, x) { busy = true; render(); const r = await sb().from('letters').delete().eq('id', x.id); busy = false; msg = r.error ? friendly(r.error) : 'Taken back.'; await load(camp, true); }

  function letterView(camp, x, dm) {
    if (!dm && x.reply && !x.seen) seen(camp, x);
    const A = R[x.id] || (R[x.id] = { from: x.to_name, body: '' });
    return el('li', { class: 'lt' + (x.reply ? ' answered' : '') + (!dm && x.reply && !x.seen ? ' new' : '') },
      el('div', { class: 'lt-head' },
        el('strong', {}, `${x.char_name || (dm ? c0name(camp, x) : 'You')} to ${x.to_name}`),
        el('span', { class: 'bs-fine' }, [x.sent_day != null ? dateOf(x.sent_day) : new Date(x.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), dm ? playerOf(camp, x) : ''].filter(Boolean).join(' · '))),
      el('div', { class: 'lt-body' }, ...String(x.body).split(/\n{2,}/).map(p => el('p', {}, p))),
      x.reply ? el('div', { class: 'lt-reply' },
        el('p', { class: 'lt-from' }, `${x.reply_from || x.to_name} wrote back${x.reply_day != null ? ', ' + dateOf(x.reply_day) : ''}:`),
        ...String(x.reply).split(/\n{2,}/).map(p => el('p', {}, p))) : !dm ? el('p', { class: 'bs-fine' }, 'No answer yet.') : null,
      dm && !x.reply ? el('div', { class: 'tb-form lt-answer' },
        el('label', {}, el('span', { class: 'k' }, 'Signed'), el('input', { type: 'text', maxlength: '120', value: A.from, oninput: e => { A.from = e.target.value; } })),
        el('label', { class: 'wide' }, el('span', { class: 'k' }, 'Their answer'), el('textarea', { rows: '4', maxlength: '6000', oninput: e => { A.body = e.target.value; } }, A.body)),
        el('div', { class: 'tb-actions wide' }, el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => answer(camp, x) }, 'Send the answer'))) : null,
      !x.reply && (dm || x.author_id === (user() || {}).id) ? el('button', { type: 'button', class: 'mini', disabled: busy, onclick: () => del(camp, x) }, dm ? 'Delete' : 'Take it back') : null);
  }
  const c0name = () => 'A character';
  const playerOf = (camp, x) => { const c = C[camp]; return c && c.people.get(x.author_id) ? `from ${c.people.get(x.author_id)}` : ''; };

  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Letters · Player’s Handbook';
    if (!ctx.gate(box, 'Letters', 'Write to the people your character has met between sessions. Sign in to write.')) return;
    const camp = ctx.campId();
    if (!camp) { box.replaceChildren(el('div', { class: 'empty' }, 'Join a campaign to write letters.')); return; }
    const c = C[camp];
    if (!c || !c.rows) { load(camp); box.replaceChildren(el('div', { class: 'empty' }, 'Opening your letters…')); return; }
    if (c.at && Date.now() - c.at > 60000) load(camp);
    const dm = admin();
    const mine = (Creator && Creator.mine ? Creator.mine() || [] : []).filter(r => r.campaign_id === camp);
    const A = Atlas && Atlas.api ? Atlas.api.rows() : null;
    if (A === null && Atlas && Atlas.api) Atlas.api.load();
    const known = (A || []).filter(x => x.revealed && ['person', 'faction', 'place'].includes(x.kind)).sort((a, b) => a.name.localeCompare(b.name));
    const kindLabel = { person: 'People', faction: 'Factions', place: 'Places' };
    const form = !dm ? (mine.length ? el('section', { class: 'lt-write framed', 'aria-label': 'Write a letter' },
      el('h2', { class: 'section-head' }, 'Write a letter'),
      el('div', { class: 'tb-form' },
        mine.length > 1 ? el('label', {}, el('span', { class: 'k' }, 'From'), el('select', { class: 'select', onchange: e => { D.char = e.target.value; } }, ...mine.map(r => el('option', { value: r.id, selected: r.id === D.char }, r.name)))) : el('p', {}, el('span', { class: 'k' }, 'From '), mine[0].name),
        el('label', {}, el('span', { class: 'k' }, 'To'), el('select', { class: 'select', onchange: e => { D.to = e.target.value; render(); } },
          el('option', { value: '' }, 'Choose who'),
          ...['person', 'faction', 'place'].map(k => known.some(x => x.kind === k) ? el('optgroup', { label: kindLabel[k] }, ...known.filter(x => x.kind === k).map(x => el('option', { value: x.id, selected: D.to === x.id }, x.name))) : null).filter(Boolean),
          el('option', { value: 'other', selected: D.to === 'other' }, 'Someone else'))),
        D.to === 'other' || (!known.length && D.to !== '') ? el('label', {}, el('span', { class: 'k' }, 'Their name'), el('input', { type: 'text', maxlength: '120', value: D.toName, placeholder: 'Brother Aldo at the abbey', oninput: e => { D.toName = e.target.value; } })) : null,
        el('label', { class: 'wide' }, el('span', { class: 'k' }, 'The letter'), el('textarea', { rows: '6', maxlength: '6000', placeholder: 'Dear…', oninput: e => { D.body = e.target.value; } }, D.body)),
        el('div', { class: 'tb-actions wide' }, el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => send(camp, mine) }, 'Send it'),
          Calendar && Calendar.today && Calendar.today(camp) != null ? el('span', { class: 'bs-fine' }, `Dated ${dateOf(Calendar.today(camp))}`) : null)))
      : el('p', { class: 'd-note' }, 'Add one of your characters to this campaign (in Party money) to write as them.')) : null;
    const rows = c.rows;
    const waiting = rows.filter(x => !x.reply), answered = rows.filter(x => x.reply);
    box.replaceChildren(el('div', { class: 'tb-list lt-page' },
      el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'Letters'), ctx.campSel()),
      el('p', { class: 'd-note' }, dm ? 'Letters your players have written. Answer in character when you have time; only the writer sees your answer.' : 'Write to the people your character knows. Only you and the DM read your letters.'),
      c.err ? el('p', { class: 'notice' }, c.err) : null,
      msg ? el('p', { class: 'notes-msg' + (/^(Sent|Answer sent|Taken back)/.test(msg) ? ' ok' : ''), role: 'status' }, msg) : null,
      form,
      waiting.length ? el('section', {}, el('h2', { class: 'section-head' }, dm ? `Waiting for an answer (${waiting.length})` : 'Sent'), el('ul', { class: 'lt-list' }, ...waiting.map(x => letterView(camp, x, dm)))) : null,
      answered.length ? el('section', {}, el('h2', { class: 'section-head' }, 'Answered'), el('ul', { class: 'lt-list' }, ...answered.map(x => letterView(camp, x, dm)))) : null,
      !rows.length && !c.err ? el('div', { class: 'empty' }, dm ? 'No letters yet.' : 'You haven’t written any letters yet.') : null));
  }
  // the home page: a line when an answer is waiting (players), or letters to answer (the DM)
  function homeLine(camp) {
    if (!camp || !user()) return null;
    const c = C[camp];
    if (!c || !c.rows) { load(camp); return null; }
    if (Date.now() - c.at > 120000) load(camp);
    if (admin()) {
      const n = c.rows.filter(x => !x.reply).length;
      return n ? el('a', { class: 'yt-line', href: '#tab=letters' }, el('span', { class: 'k' }, 'Letters'), el('span', { class: 'v' }, `${n} letter${n === 1 ? '' : 's'} waiting for your answer →`)) : null;
    }
    const fresh = c.rows.filter(x => x.reply && !x.seen);
    return fresh.length ? el('a', { class: 'yt-line', href: '#tab=letters' }, el('span', { class: 'k' }, 'A letter came back'),
      el('span', { class: 'v' }, `${[...new Set(fresh.map(x => x.reply_from || x.to_name))].join(', ')} wrote back →`)) : null;
  }
  return { page, homeLine, load };
};
