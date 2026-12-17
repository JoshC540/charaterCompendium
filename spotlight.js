/* Spotlight check (DM only, on the Session screen). Each character's share of tonight so far: their rolls in the dice
   log (secret ones too, since only the DM sees this), handouts given to their player alone, and Marks awarded, with
   how long since they last rolled. The quietest player is named, so they can get a moment. "Tonight" starts when the
   last recap was posted (the plan's since), or eight hours ago.
   It also offers the handouts saved for the start of the next session (handouts_release), for tables that don't use
   the new layout's Start session. */
window.HandbookSpotlight = function (H) {
  'use strict';
  const { el, Notes } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const C = {};   // campaign → { at, busy, since, chars, rolls, hos, marks, waiting }

  async function load(camp, since) {
    const c = C[camp] || (C[camp] = { at: 0, busy: false });
    if (c.busy) return;
    c.busy = true;
    const [ch, r, h, m, w] = await Promise.all([
      sb().rpc('campaign_characters', { c: camp }),
      sb().from('rolls').select('character_id, who, created_at').eq('campaign_id', camp).gte('created_at', since).order('created_at', { ascending: true }).limit(3000),
      sb().from('handouts').select('id, to_users, shown_at').eq('campaign_id', camp).eq('shown', true).gte('shown_at', since),
      sb().from('mark_awards').select('character_id, at').eq('campaign_id', camp).gte('at', since),
      sb().from('handouts').select('id, title').eq('campaign_id', camp).eq('shown', false).eq('show_session', true),
    ]);
    c.busy = false; c.at = Date.now(); c.since = since;
    c.chars = ch.error ? [] : (ch.data || []).map(x => ({ id: x.id, name: x.name, owner: x.owner_id }));
    c.rolls = r.error ? [] : r.data || [];
    c.hos = h.error ? [] : h.data || [];
    c.marks = m.error ? [] : m.data || [];
    c.waiting = w.error ? [] : w.data || [];
    H.render();
  }
  const ago = t => { const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`; };

  function body(camp, plan) {
    const since = (plan && plan.since) || new Date(Date.now() - 8 * 3600000).toISOString();
    const c = C[camp];
    if (!c || c.since !== since || Date.now() - c.at > 60000) load(camp, since);
    if (!c || !c.chars) return el('p', { class: 'bs-fine' }, 'Counting…');
    if (!c.chars.length) return el('p', { class: 'bs-fine' }, 'No characters in this campaign yet.');
    const total = c.rolls.length || 0;
    const rows = c.chars.map(x => {
      const mine = c.rolls.filter(r => r.character_id === x.id);
      return { ...x, rolls: mine.length, last: mine.length ? mine[mine.length - 1].created_at : null,
        hos: c.hos.filter(h => Array.isArray(h.to_users) && h.to_users.includes(x.owner)).length,
        marks: c.marks.filter(m => m.character_id === x.id).length };
    });
    const score = x => x.rolls + 3 * x.hos + 5 * x.marks;
    const quiet = rows.length > 1 && total >= 6 ? rows.slice().sort((a, b) => score(a) - score(b) || (Date.parse(a.last || 0) - Date.parse(b.last || 0)))[0] : null;
    const max = Math.max(1, ...rows.map(x => x.rolls));
    const release = async () => {
      const r = await sb().rpc('handouts_release', { c: camp });
      c.at = 0; H.render();
      if (r.error) alertLine = Notes && Notes.friendly ? Notes.friendly(r.error) : String(r.error.message || r.error);
    };
    return el('div', { class: 'spl' },
      el('p', { class: 'bs-fine' }, `Since ${new Date(since).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}: ${total} roll${total === 1 ? '' : 's'} in all.`),
      el('ul', { class: 'spl-list' }, ...rows.map(x => el('li', { class: quiet && quiet.id === x.id ? 'quiet' : '' },
        el('span', { class: 'nm' }, x.name),
        el('span', { class: 'spl-bar', 'aria-hidden': 'true' }, el('span', { style: `width:${Math.round(100 * x.rolls / max)}%` })),
        el('span', { class: 'spl-n' }, [`${x.rolls} roll${x.rolls === 1 ? '' : 's'}${total ? ` (${Math.round(100 * x.rolls / total)}%)` : ''}`,
          x.hos ? `${x.hos} handout${x.hos === 1 ? '' : 's'} for them` : '', x.marks ? `${x.marks} Mark${x.marks === 1 ? '' : 's'}` : '',
          x.last ? `last rolled ${ago(x.last)}` : 'no rolls yet'].filter(Boolean).join(' · '))))),
      quiet ? el('p', { class: 'spl-quiet', role: 'note' }, el('strong', {}, `Quiet tonight: ${quiet.name}. `), 'A question, a scene or a handout for them might bring them in.') : null,
      c.waiting && c.waiting.length ? el('div', { class: 'spl-wait' },
        el('span', {}, `${c.waiting.length} handout${c.waiting.length === 1 ? '' : 's'} saved for the start of the next session (${c.waiting.map(h => h.title).slice(0, 3).join(', ')}${c.waiting.length > 3 ? '…' : ''}).`),
        el('button', { type: 'button', class: 'mini', onclick: release }, 'Show them now')) : null,
      alertLine ? el('p', { class: 'notes-msg', role: 'status' }, alertLine) : null,
      el('button', { type: 'button', class: 'mini', onclick: () => { c.at = 0; H.render(); } }, 'Count again'));
  }
  let alertLine = '';
  return { body, load };
};
