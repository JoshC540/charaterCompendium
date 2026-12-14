/* The odds of a d20 roll, as the table rolls it (supabase/setup.sql: roll_dice). A roll succeeds on "your number or
   more": the d20 plus any bonus must reach the number, a natural 20 always succeeds and a natural 1 always fails.
   Advantage keeps the higher of two d20s, disadvantage the lower. Exhaustion 3 rolls 2d3 alongside, and two 1s fail
   it; Exhaustion 4 rolls 1d2 alongside, and a 1 is death. Used by the dice roller, the live sheet and companions. */
window.HandbookOdds = (function () {
  'use strict';
  // chance (0 to 1) of succeeding. o: { mode: 'normal' | 'adv' | 'dis', bonus, exh }
  function chance(need, o) {
    o = o || {};
    const n = Number(need), b = Number(o.bonus) || 0;
    if (!isFinite(n)) return null;
    const ok = k => k === 20 || (k !== 1 && k + b >= n);
    let p = 0;
    for (let k = 1; k <= 20; k++) {
      if (!ok(k)) continue;
      p += o.mode === 'adv' ? ((k * k) - (k - 1) * (k - 1)) / 400
        : o.mode === 'dis' ? (((21 - k) * (21 - k)) - (20 - k) * (20 - k)) / 400
        : 1 / 20;
    }
    if (Number(o.exh) === 3) p *= 8 / 9;
    if (Number(o.exh) === 4) p *= 1 / 2;
    return p;
  }
  // what the d20 must show, after the bonus (2 to 20: a natural 1 always fails, and only a 20 can beat more than 20)
  const face = (need, o) => Math.max(2, Math.min(20, Number(need) - ((o && Number(o.bonus)) || 0)));
  const pct = p => {
    const v = Math.round(p * 100);
    return p > 0 && v === 0 ? '<1%' : p < 1 && v === 100 ? '>99%' : `${v}%`;
  };
  // "12 or more, 45%"
  function text(need, o) {
    const p = chance(need, o);
    if (p == null) return '';
    const n = Number(need) - ((o && Number(o.bonus)) || 0);
    return `${n > 20 ? 'a natural 20' : `${face(need, o)} or more`}, ${pct(p)}`;
  }
  // a short phrase for the mode, for titles and notes
  const modeText = o => (o && o.mode === 'adv' ? ' with advantage' : o && o.mode === 'dis' ? ' with disadvantage' : '') + (o && Number(o.bonus) ? ` and ${o.bonus > 0 ? '+' : '−'}${Math.abs(o.bonus)}` : '');
  return { chance, text, pct, face, modeText };
}());
