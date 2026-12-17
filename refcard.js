/* The player reference card and the DM screen (S27): one-page printouts made from the same content as the site, so
   they change when the rules do. Both open in a new tab ready to print (or save as PDF), from Print the handbook.
   - The player card: how rolls work, attacks and armour, your turn, dodging and disengaging, dropping to 0 HP,
     resting, and the odds table.
   - The DM screen: initiative, ranges and cover, light and vision, travel, Renown, the status effects and the odds
     table, in landscape panels.
   Nothing on either comes from the bestiary or the final classes. */
window.HandbookRefCard = function (H) {
  'use strict';
  const { md, DB } = H;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const doc = name => ((DB.docs && DB.docs.adv) || []).find(d => d.name.toLowerCase() === name.toLowerCase()) || null;
  const section = (name, title) => { const d = doc(name); return d ? `<section class="rc-sec"><h2>${esc(title || d.name)}</h2>${md(d.body)}</section>` : ''; };

  // the chance of rolling N or more on a d20 (a natural 1 always fails, a natural 20 always succeeds)
  const chance = n => Math.max(1, Math.min(19, 21 - n)) / 20;
  const pct = p => `${Math.round(p * 100)}%`;
  function oddsTable() {
    const rows = [];
    for (let n = 2; n <= 20; n += (n < 4 || n > 17 ? 1 : 1)) {
      const p = chance(n);
      rows.push(`<tr><th scope="row">${n}+</th><td>${pct(p)}</td><td>${pct(1 - (1 - p) * (1 - p))}</td><td>${pct(p * p)}</td></tr>`);
    }
    return `<section class="rc-sec rc-odds"><h2>Your chance</h2><p>Roll a d20 and get the number or more. A natural 20 always passes and a natural 1 always fails.</p>
      <table><thead><tr><th scope="col">Need</th><th scope="col">Normal</th><th scope="col">Advantage</th><th scope="col">Disadv.</th></tr></thead><tbody>${rows.join('')}</tbody></table></section>`;
  }
  function statusTable() {
    const S = H.statuses && H.statuses();
    const list = S && Array.isArray(S.statuses) ? S.statuses : [];
    if (!list.length) return '';
    return `<section class="rc-sec rc-sts"><h2>Status effects</h2>${S.rules ? `<p>${esc(S.rules).replace(/\*([^*]+)\*/g, '<em>$1</em>')}</p>` : ''}
      <table><thead><tr><th scope="col">Status</th><th scope="col">Effect</th><th scope="col">Most</th><th scope="col">Ends</th></tr></thead><tbody>${list.map(s =>
        `<tr><th scope="row">${esc(s.name)}</th><td>${esc(s.effect || '')}</td><td>${esc(s.max || '')}</td><td>${esc(s.ends || '')}</td></tr>`).join('')}</tbody></table></section>`;
  }
  const CSS = `
    @page { size: A4 PAGE; margin: 10mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font: 9.2pt/1.32 "EB Garamond", Georgia, serif; color: #2c1b12; background: #fbf5e6; }
    .bar { position: sticky; top: 0; padding: 8px 12px; background: #2c1b12; color: #f5ecd5; font: 14px system-ui, sans-serif; display: flex; gap: 12px; align-items: center; }
    .bar button { font: inherit; padding: 4px 12px; border-radius: 6px; border: 1px solid #e9cf8f; background: #e9cf8f; color: #2c1b12; cursor: pointer; }
    h1 { font: 700 15pt "Cinzel", Georgia, serif; letter-spacing: .08em; margin: 6px 0 2px; color: #6b3d12; }
    .sub { margin: 0 0 6px; font-style: italic; }
    main { padding: 8mm; columns: COLS; column-gap: 7mm; column-rule: 1px solid #c9b07a; }
    .rc-sec { break-inside: avoid-column; margin: 0 0 3mm; }
    .rc-sec.rc-sts, .rc-sec.long { break-inside: auto; }
    h2 { font: 700 10.5pt "Cinzel", Georgia, serif; letter-spacing: .05em; color: #6b3d12; border-bottom: 1px solid #c9b07a; margin: 0 0 1.5mm; padding-bottom: .5mm; }
    h3, h4 { font: 700 9.5pt "Cinzel", Georgia, serif; margin: 2mm 0 1mm; color: #6b3d12; }
    p { margin: 0 0 1.4mm; }
    ul, ol { margin: 0 0 1.4mm; padding-left: 4.5mm; }
    li { margin: 0 0 .6mm; }
    table { width: 100%; border-collapse: collapse; margin: 0 0 1.5mm; font-size: 8.4pt; }
    th, td { border: 1px solid #d8c592; padding: .6mm 1mm; text-align: left; vertical-align: top; }
    thead th { background: #efe2bf; }
    .rc-odds td, .rc-odds th { text-align: center; }
    @media print { .bar { display: none; } body { background: #fff; } main { padding: 0; } }`;
  function open(kind) {
    const dm = kind === 'dm';
    const title = dm ? 'The DM screen' : 'Player reference card';
    const parts = dm
      ? [section('Initiative and rounds'), section('Ranges and cover'), section('Dodging and disengaging'), section('Dropping to 0 HP'), section('Light and vision'), section('Travel'), section('Resting'), section('Renown'), oddsTable(), statusTable()]
      : [section('How rolls work'), section('Attacks and armour'), section('Your turn'), section('Dodging and disengaging'), section('Dropping to 0 HP'), section('Resting'), oddsTable()];
    const html = `<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8"><title>${esc(title)} · Player’s Handbook</title>
      <style>${CSS.replace('PAGE', dm ? 'landscape' : 'portrait').replace('COLS', dm ? '4' : '3')}</style></head>
      <body><div class="bar"><span>${esc(title)}: print it, or choose “Save as PDF” as the printer.</span><button onclick="window.print()">Print</button></div>
      <main><h1>${esc(title)}</h1><p class="sub">${dm ? 'The rules you reach for mid-session, from the Player’s Handbook.' : 'How to play, on one sheet, from the Player’s Handbook.'}</p>${parts.join('')}</main></body></html>`;
    const w = window.open('', '_blank');
    if (!w) return false;
    w.document.open(); w.document.write(html); w.document.close();
    return true;
  }
  // the DM screen page (dmscreen.js) shows the same rules on the site, one panel each
  const DM_RULES = [['Initiative and rounds'], ['Ranges and cover'], ['Dodging and disengaging'], ['Dropping to 0 HP'], ['Light and vision'], ['Travel'], ['Resting'], ['Renown']];
  const dmParts = () => DM_RULES.map(([n]) => { const d = doc(n); return d ? { title: d.name, html: md(d.body) } : null; }).filter(Boolean);
  const statusHtml = () => statusTable();
  return { open, dmParts, statusHtml, _chance: chance };
};
