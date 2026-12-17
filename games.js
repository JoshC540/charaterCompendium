/* Which card games the DM has revealed (Embers, Fates, Masks, Blackjack, Poker). Each game is hidden from a campaign's players until
   the DM shows it there (card_games; the games' own functions refuse players until then). The tab shows for a player
   once any of their campaigns has it; each game's page checks the campaign that's chosen, and gives the DM a switch. */
window.HandbookGames = function (H) {
  'use strict';
  const { el, Notes } = H;
  const render = () => H.render && H.render();
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e || 'Something went wrong'));
  const NAME = { embers: 'Embers', fates: 'Fates', masks: 'Masks', blackjack: 'Blackjack', poker: 'Poker' };
  const GAMES = Object.keys(NAME);
  let rows = null, rowsFor = '', busy = false, err = '', at = 0;
  async function load(force) {
    const u = user();
    if (busy || !sb() || !u) return;
    if (!force && rowsFor === u.id && Date.now() - at < 60000) return;
    busy = true;
    const r = await sb().from('card_games').select('campaign_id, game, revealed');
    busy = false;
    rows = r.error ? [] : (r.data || []); rowsFor = u.id; at = Date.now();
    render();
  }
  if (Notes && Notes.onAuth) Notes.onAuth(() => { rows = null; rowsFor = ''; });
  const fresh = () => { const u = user(); if (!u) return false; if (rowsFor !== u.id || Date.now() - at > 60000) load(); return rowsFor === u.id; };
  // the tab: the DM always; a player once any of their campaigns has the game revealed
  function visible(game) {
    if (!user()) return false;
    if (admin()) return true;
    if (!fresh()) return false;
    return rows.some(r => r.game === game && r.revealed);
  }
  // is it open in this campaign?
  const open = (camp, game) => admin() || (fresh() && rows.some(r => r.campaign_id === camp && r.game === game && r.revealed));
  const shownHere = (camp, game) => { fresh(); return shown(camp, game); };
  const shown = (camp, game) => !!(rows && rows.some(r => r.campaign_id === camp && r.game === game && r.revealed));
  // the DM's switch, at the top of each game's page
  function switchEl(camp, game) {
    if (!admin() || !camp) return null;
    fresh();
    const on = shown(camp, game);
    return el('div', { class: 'gm-switch' + (on ? ' on' : '') },
      el('p', {}, on ? `Players in this campaign can see ${NAME[game]}.` : `${NAME[game]} is hidden from the players in this campaign.`),
      el('button', { class: 'btn' + (on ? '' : ' primary'), disabled: busy || null, onclick: async () => {
        busy = true; err = ''; render();
        const r = await sb().rpc('card_game_reveal', { camp, g: game, show: !on });
        busy = false;
        if (r.error) { err = /does not exist|schema cache|could not find the function/i.test(r.error.message || '') ? 'Run the latest supabase/setup.sql to reveal games.' : friendly(r.error); render(); return; }
        await load(true);
      } }, on ? `Hide ${NAME[game]} from players` : `Reveal ${NAME[game]} to players`),
      err ? el('p', { class: 'en-msg bad' }, err) : null);
  }
  // what a player sees on a game that isn't open in the chosen campaign
  const closed = game => el('div', { class: 'empty' }, `${NAME[game]} isn’t open at this table yet.`);
  const ready = () => admin() || fresh();
  return { load, ready, visible, open, switchEl, closed, shownHere, GAMES, NAME };
};
