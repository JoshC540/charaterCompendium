/* Card games (Party → Card games): one page for every card game at the table. A row of choices picks the game:
   Embers, Fates and Masks (the site's own games), Blackjack and Poker (classic.js), and Draw a card (draw.js, the
   Trickster's deck). Each game but Draw a card is hidden from a campaign's players until the DM reveals it there
   (games.js); a player sees only the games open in the chosen campaign. The choice is kept in the address (pick=). */
window.HandbookCards = function (H) {
  'use strict';
  const { el, state, go, Notes, Games } = H;
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const LIST = [
    { key: 'embers', label: 'Embers', blurb: 'Lanes and suits, best of three' },
    { key: 'fates', label: 'Fates', blurb: 'Push your luck' },
    { key: 'masks', label: 'Masks', blurb: 'Bluff or call a liar' },
    { key: 'blackjack', label: 'Blackjack', blurb: 'Twenty-one against the dealer' },
    { key: 'poker', label: 'Poker', blurb: 'Texas hold ’em' },
    { key: 'draw', label: 'Draw a card', blurb: 'The Trickster’s deck' },
  ];
  const OLD = ['embers', 'fates', 'masks'];   // these had tabs of their own before
  let last = '';
  try { last = localStorage.getItem('hb-cards') || ''; } catch (e) { /* this visit only */ }

  // the games this person may play in this campaign (Draw a card is always there)
  function games(camp) {
    if (admin()) return LIST;
    return LIST.filter(g => g.key === 'draw' || (Games && Games.open(camp, g.key)));
  }

  function page(box, meta, ctx) {
    meta.textContent = '';
    if (!ctx.gate(box, 'Card games', 'Card games at the table: draw from the Trickster’s deck, and play the tavern games your DM has set out. Sign in to play.')) return;
    if (Games && !Games.ready()) { box.replaceChildren(el('div', { class: 'empty' }, 'Opening…')); return; }
    const camp = ctx.campId();
    const list = games(camp);
    let pick = list.some(g => g.key === state.pick) ? state.pick : list.some(g => g.key === last) ? last : list[0].key;
    if (pick !== last) { last = pick; try { localStorage.setItem('hb-cards', pick); } catch (e) { /* this visit only */ } }
    const sub = el('div', { class: 'cg-game' });
    box.replaceChildren(el('div', { class: 'cg' },
      el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'Card games'), ctx.campSel ? ctx.campSel() : null),
      el('nav', { class: 'cg-pick', 'aria-label': 'Choose a card game' }, ...list.map(g => el('button', {
        type: 'button', class: 'cg-opt' + (g.key === pick ? ' on' : ''), 'aria-pressed': String(g.key === pick),
        onclick: () => { last = g.key; try { localStorage.setItem('hb-cards', g.key); } catch (e) { /* this visit only */ } go({ pick: g.key }, false); },
      }, el('span', { class: 'cg-nm' }, g.label), el('span', { class: 'cg-bl' }, g.blurb),
        admin() && g.key !== 'draw' && Games ? el('span', { class: 'cg-tag' + (Games.shownHere && Games.shownHere(camp, g.key) ? ' on' : '') }, Games.shownHere && Games.shownHere(camp, g.key) ? 'Revealed' : 'Hidden') : null))),
      list.length === 1 && !admin() ? el('p', { class: 'bs-fine' }, 'Your DM may set out more games here later.') : null,
      sub));
    const inner = Object.assign({}, ctx, { campSel: null });
    const mod = { embers: H.Embers, fates: H.Fates, masks: H.Masks, blackjack: H.Classic, poker: H.Classic, draw: H.Draw }[pick];
    if (!mod) { sub.replaceChildren(el('div', { class: 'empty' }, 'This game didn’t load. Reload the page.')); return; }
    if (pick === 'blackjack' || pick === 'poker') mod.page(sub, meta, inner, pick);
    else mod.page(sub, meta, inner);
    document.title = `${LIST.find(g => g.key === pick).label} · Card games · Player’s Handbook`;
  }

  return { page, LIST, OLD };
};
