/* Marks at the table. When the DM awards a Mark to a character in a campaign (the sheet's "Award a Mark"), a line
   goes into mark_awards: who, which Mark, and the deed. The table screen shows it for three minutes with a gold
   flourish and the line of why (unless the DM unticks "Show it on the table screen"), and the Session screen's recap
   draft lists the night's Marks. The Mark itself stays with the character (character_grants). */
window.HandbookMarks = function (H) {
  'use strict';
  const { el, Notes } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const SHOW_MS = 3 * 60000;
  const C = {};   // campaign → { at, busy, rows }

  async function awarded(row) {
    if (!sb() || !row || !row.campaign_id) return;
    try { await sb().from('mark_awards').insert(row); } catch (e) { /* the Mark is given either way */ }
    if (C[row.campaign_id]) C[row.campaign_id].at = 0;
  }
  async function load(camp, since) {
    const c = C[camp] || (C[camp] = { at: 0, busy: false, rows: [] });
    if (c.busy) return false;
    c.busy = true;
    const r = await sb().from('mark_awards').select('id, character_id, char_name, name, deed, on_screen, at').eq('campaign_id', camp)
      .gte('at', since || new Date(Date.now() - 12 * 3600000).toISOString()).order('at', { ascending: false }).limit(40);
    c.busy = false; c.at = Date.now();
    const before = JSON.stringify(c.rows);
    c.rows = r.error ? [] : r.data || [];
    return before !== JSON.stringify(c.rows);
  }
  // the table screen's banner: the latest Mark shown in the last three minutes (null otherwise). It checks every few
  // seconds while the table screen is open and redraws when a new one lands.
  function screen(camp) {
    if (!camp || !sb()) return null;
    const c = C[camp];
    if (!c || Date.now() - c.at > 4000) load(camp).then(ch => { if (ch && H.state && H.state.tab === 'screen') H.render(); });
    const x = c && c.rows.find(m => m.on_screen && Date.now() - Date.parse(m.at) < SHOW_MS);
    if (!x) return null;
    return el('section', { class: 'ts-card ts-mark', role: 'status', 'data-mark': x.id },
      el('span', { class: 'tm-orn', 'aria-hidden': 'true' }),
      el('p', { class: 'tm-k' }, 'A Mark is earned'),
      el('h2', { class: 'tm-name' }, x.name),
      el('p', { class: 'tm-who' }, x.char_name || 'One of the party'),
      x.deed ? el('p', { class: 'tm-deed' }, x.deed.replace(/^for\s+/i, '')) : null);
  }
  // the recap's line: **Marks:** Ottar earned the Mark of Flame (for walking out of the burning mill); …
  function recapMd(camp, since) {
    const c = C[camp];
    if (!c || Date.now() - c.at > 30000) { load(camp, since); }
    const xs = ((c && c.rows) || []).filter(m => !since || m.at >= since).slice().reverse();
    if (!xs.length) return '';
    return `**Marks:** ${xs.map(m => `${m.char_name || 'Someone'} earned ${m.name}${m.deed ? ` (for ${m.deed.replace(/^for\s+/i, '')})` : ''}`).join('; ')}`;
  }
  const rows = camp => (C[camp] && C[camp].rows) || [];
  return { awarded, screen, recapMd, load, rows };
};
