/* Emblems for the gods who hold a Throne or stand above one: drawn in a 64x64 box, centred on 32,32.
   Each is the god's holy symbol from gods.md. Lesser gods use the plain charges in app.js. */
window.HandbookEmblems = (() => {
  const C = '#f6ecd2', G = '#e3c47e', D = '#1a120b', R = '#c0281e', I = '#8a7a60';
  const pt = (r, deg, cx = 32, cy = 32) => { const a = (deg - 90) * Math.PI / 180; return [+(cx + r * Math.cos(a)).toFixed(2), +(cy + r * Math.sin(a)).toFixed(2)]; };
  const rays = (n, r1, r2, off = 0) => Array.from({ length: n }, (_, k) => { const d = off + k * 360 / n, a = pt(r1, d), b = pt(r2, d); return `M${a}L${b}`; }).join('');
  const dots = (n, r, size, fill, off = 0) => Array.from({ length: n }, (_, k) => { const [x, y] = pt(r, off + k * 360 / n); return `<circle cx="${x}" cy="${y}" r="${size}" fill="${fill}"/>`; }).join('');
  const arc = (r, a1, a2) => { const [x1, y1] = pt(r, a1), [x2, y2] = pt(r, a2); return `M${x1} ${y1}A${r} ${r} 0 ${(a2 - a1) % 360 > 180 ? 1 : 0} 1 ${x2} ${y2}`; };
  const S = (d, w = 2, c = C, extra = '') => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;
  const F = (d, c = C, extra = '') => `<path d="${d}" fill="${c}"${extra}/>`;
  // a little four-pointed glint
  const glint = (x, y, s, c = C) => F(`M${x} ${y - s}Q${x + s * .18} ${y - s * .18} ${x + s} ${y}Q${x + s * .18} ${y + s * .18} ${x} ${y + s}Q${x - s * .18} ${y + s * .18} ${x - s} ${y}Q${x - s * .18} ${y - s * .18} ${x} ${y - s}z`, c);

  const E = {};

  // The Maker: a circle with a single point at its centre, the first thing ever made
  E.maker = {
    colours: ['#efe8dc', '#c9a24e'],
    svg: S(rays(24, 25.5, 29.5), 1.6, G) + S(rays(24, 25.5, 27.5, 7.5), 1, G) +
      `<circle cx="32" cy="32" r="22.5" fill="none" stroke="${G}" stroke-width="2.6"/>` +
      `<circle cx="32" cy="32" r="18" fill="none" stroke="${C}" stroke-width="1"/>` +
      `<circle cx="32" cy="32" r="13" fill="none" stroke="${C}" stroke-width="1" stroke-dasharray="1.2 2.6" opacity=".7"/>` +
      `<circle cx="32" cy="32" r="7" fill="${C}" opacity=".18"/><circle cx="32" cy="32" r="3.4" fill="${C}"/>`
  };

  // Pluras: a solid black circle, the Maker's circle with nothing left inside it
  E.pluras = {
    colours: ['#0e0c12', '#2c2440'],
    svg: [[296, 1, 21], [303, .9, 24], [312, .85, 22.5], [320, .75, 26], [328, .7, 23.5], [336, .55, 28], [344, .45, 25.5], [310, .5, 29], [60, .35, 26], [150, .3, 27], [230, .35, 26]].map(([d, o, r], k) => {
        const [x, y] = pt(r, d), s = 1.6 + (k % 2) * .9;
        return F(`M${x} ${y - s}L${x + s * .9} ${y + s * .4}L${x - s * .3} ${y + s}L${x - s} ${y - s * .2}z`, C, ` opacity="${o}" transform="rotate(${d} ${x} ${y})"`);
      }).join('') +
      S(arc(20.5, -12, 292), 2.2) +
      `<circle cx="32" cy="32" r="19" fill="#050407"/>` +
      `<circle cx="32" cy="32" r="13" fill="none" stroke="#3b3350" stroke-width="1" stroke-dasharray="2 3"/>` +
      `<circle cx="32" cy="32" r="7" fill="none" stroke="#2a2438" stroke-width="1"/>`
  };

  // The Namewright: unknown. A broken shape, the one at the heart of the Aldemar crest
  E.namewright = {
    colours: ['#9a948a', '#5f5a52'], dashed: true,
    svg: S(arc(23, 40, 320), 2.2, G) + S(arc(23, 330, 352), 2.2, G, ' opacity=".45"') +
      S(rays(18, 23, 27, 5).split('M').filter(s => s).filter((_, k) => k > 1 && k < 17).map(s => 'M' + s).join(''), 1.2, G) +
      S(arc(17, 0, 359.9), 1, C, ' stroke-dasharray="3 2.4" opacity=".6"') +
      // the rune, split down a crack, its right half slipped out of true
      S('M24 18V46M24 24L31 19M24 32L31 27', 2.6) +
      S('M34 20L41 25M34 28L41 33M41 25V47', 2.6, C, ' transform="translate(1.6 2.4)"') +
      S('M32.5 14L30.5 22L34 27L31 35L34.5 41L32 50', 1.2, R)
  };

  // N'zoth: an open book with a quill laid across it
  E.nzoth = {
    svg: F('M8 21Q19 16.5 31 22V48Q19 42.5 8 47z') + F('M56 21Q45 16.5 33 22V48Q45 42.5 56 47z') +
      S('M8 21Q19 16.5 31 22V48Q19 42.5 8 47zM56 21Q45 16.5 33 22V48Q45 42.5 56 47z', 1.3, G) +
      S('M12 25.5Q19 23 27 26.5M12 30.5Q19 28 27 31.5M12 35.5Q19 33 27 36.5M12 40.5Q17 38.5 22 40', 1, I) +
      S('M37 26.5Q45 23 52 25.5M37 31.5Q45 28 52 30.5M44 36Q48 34 52 35.5', 1, I) +
      F('M7 49Q19 44 31 50L32 52L33 50Q45 44 57 49L57 51.5Q45 47 33 52.5H31Q19 47 7 51.5z', G) +
      // the quill
      F('M53 8C45 11 36 20 30 31C29 34 28 36 27.3 38C30 34 33 32 36 30C42 26 49 17 53 8z', G) +
      S('M53 8L22 46', 1.2, D, ' opacity=".55"') + S('M27.3 38L20 48', 1.6, D) + F('M20 48l-1.2 2.6l2.6-1.2z', D) +
      `<circle cx="38" cy="45" r="1.2" fill="${D}"/>`
  };

  // Quapetheia: an hourglass with sand running both ways
  E.quapetheia = {
    svg: dots(12, 29, 1.2, G) +
      F('M14 9h36v4H14zM14 51h36v4H14z', G) + S('M18 13V51M46 13V51', 2.2, G) +
      S('M18 20Q16 22 18 24M18 30Q16 32 18 34M18 40Q16 42 18 44M46 20Q48 22 46 24M46 30Q48 32 46 34M46 40Q48 42 46 44', 1, G) +
      F('M23 22Q26 27 30.5 30.3H33.5Q38 27 41 22z', G) + F('M24.5 49Q26 41 32 38.5Q38 41 39.5 49z', G) +
      S('M23 13C23 25 30.5 28 30.5 32C30.5 36 23 39 23 51H41C41 39 33.5 36 33.5 32C33.5 28 41 25 41 13z', 1.8) +
      S('M31 31.5V38', 1, G, ' stroke-dasharray=".1 1.8"') + S('M33 32.5V25', 1, C, ' stroke-dasharray=".1 1.8"') +
      F('M30 17.5l2 -2.4l2 2.4l-2 2.4z', C, ' opacity=".9"')
  };

  // Cemes: an oil lamp held in an open palm
  E.cemes = {
    svg: S(rays(9, 9, 14.5, -60).split('M').filter(Boolean).map(s => 'M' + s).join(''), 1.1, G, ' transform="translate(13 -10)" opacity=".75"') +
      `<circle cx="45" cy="21" r="6.5" fill="${G}" opacity=".22"/>` +
      F('M45 14.5C47.5 17.5 48.5 19.5 48.5 21.5A3.5 3.5 0 0 1 41.5 21.5C41.5 19.5 42.5 17.5 45 14.5z', G) +
      F('M45 18C46 19.4 46.4 20.4 46.4 21.4A1.4 1.4 0 0 1 43.6 21.4C43.6 20.4 44 19.4 45 18z', '#fff6d6') +
      // the lamp
      F('M17 36Q18 29 30 29Q37 29 41 27.5L46 25.5L44.5 28Q41 33 38 35Q34 38.5 27 38.5Q19 38.5 17 36z', C) +
      S('M17 34Q11 33 11.5 28.5Q12 25 16 27', 2, C) + F('M26 29Q27 25.5 30 25.5Q33 25.5 33.5 29z', C) +
      S('M17 36Q18 29 30 29Q37 29 41 27.5L46 25.5L44.5 28Q41 33 38 35Q34 38.5 27 38.5Q19 38.5 17 36z', 1, G) +
      S('M21 34H34', 1, G) +
      // the open hand beneath it: thumb up on the left, fingers out to the right
      F('M18 40H36V55H24Q18 54 17 48z', G) +
      S('M27 42.5H51.5', 5.6, D) + S('M27 42.5H51.5', 4, G) + S('M27 47H53.5', 5.6, D) + S('M27 47H53.5', 4, G) +
      S('M26 51.5H51', 5.6, D) + S('M26 51.5H51', 4, G) +
      S('M23 52Q14 51 13.5 41', 6, D) + S('M23 52Q14 51 13.5 41', 4.4, G) +
      S('M30 42.5V52', 1, D, ' opacity=".35"')
  };

  // Criria: a square crown
  E.criria = {
    svg: S('M9 9H55V55H9z', 1.2, G) + F('M7 7h4v4H7zM53 7h4v4h-4zM7 53h4v4H7zM53 53h4v4h-4z', G) +
      S('M14 14H50V50H14z', .8, C, ' opacity=".45" stroke-dasharray="1.5 2"') +
      F('M16 40V20H23V28H28.5V17H35.5V28H41V20H48V40z', C) +
      F('M16 40H48V47H16z', G) + F('M21 42h3v3h-3zM30.5 42h3v3h-3zM40 42h3v3h-3z', R) +
      F('M18.5 22h2v2h-2zM31 19h2v2h-2zM43.5 22h2v2h-2z', G) +
      S('M16 40V20H23V28H28.5V17H35.5V28H41V20H48V40', 1, G)
  };

  // Chornos: a crown made of broken weapons
  E.chornos = {
    svg: // blades, each snapped short
      F('M14 40V24L15.5 21.5L16.6 24.8L18 22.5V40z') +           // broken sword
      F('M21.5 40V17L23.2 14.5L24.4 18.6L25.6 15.8L26.5 18V40z') +  // broken sword
      F('M30 40V12L32 6L34 12V40z') + F('M28.2 20.5H35.8V22.5H28.2z', G) + // the one spear that held
      F('M37.5 40V16.5L39 19L40.3 15L42.5 17.8V40z') +              // broken sword
      F('M46 40V27Q50 25 51 21Q47.5 22.5 46 22.5V21L44 23V40z') +    // axe-head, split
      S('M14 40V24L15.5 21.5L16.6 24.8L18 22.5V40M21.5 40V17L23.2 14.5L24.4 18.6L25.6 15.8L26.5 18V40M30 40V12L32 6L34 12V40M37.5 40V16.5L39 19L40.3 15L42.5 17.8V40', .9, D, ' opacity=".55"') +
      S('M16 26V38M24 21V38M32 13V38M40 20V38', .8, D, ' opacity=".35"') +
      F('M11 40H53L51 50H13z', G) + S('M12 44H52', 1, D, ' opacity=".45"') +
      F('M18 45.5a1.6 1.6 0 1 0 .01 0M26 45.5a1.6 1.6 0 1 0 .01 0M38 45.5a1.6 1.6 0 1 0 .01 0M46 45.5a1.6 1.6 0 1 0 .01 0', D, ' opacity=".55"') +
      F('M29.5 43.5h5l-2.5 4z', R) +
      S('M10 55L54 55', 1.2, G, ' opacity=".6"')
  };

  // Thevia: a level scale with a drop of blood in each pan
  E.thevia = {
    svg: S('M32 11V50', 2.6, C) + F('M24 50H40L43 55H21z', G) + F('M29 9a3 3 0 1 0 6 0a3 3 0 1 0-6 0z', G) +
      S('M10 17H54', 2.4, C) + F('M8 15.5l2.5 1.5l-2.5 1.5zM56 15.5l-2.5 1.5l2.5 1.5z', G) +
      S('M12 17L6 36M12 17L18 36M52 17L46 36M52 17L58 36', 1, G) +
      F('M4.5 36H19.5Q19 43 12 43Q5 43 4.5 36z', C) + F('M44.5 36H59.5Q59 43 52 43Q45 43 44.5 36z', C) +
      S('M4.5 36H19.5Q19 43 12 43Q5 43 4.5 36zM44.5 36H59.5Q59 43 52 43Q45 43 44.5 36z', 1, G) +
      F('M12 26.5C13.6 29.2 14.5 30.6 14.5 31.9A2.5 2.5 0 0 1 9.5 31.9C9.5 30.6 10.4 29.2 12 26.5z', R) +
      F('M52 26.5C53.6 29.2 54.5 30.6 54.5 31.9A2.5 2.5 0 0 1 49.5 31.9C49.5 30.6 50.4 29.2 52 26.5z', R) +
      S('M26 24H38', 1, G, ' opacity=".7"')
  };

  // Iemaia: a lantern burning with cold blue fire
  E.iemaia = {
    svg: `<circle cx="32" cy="36" r="17" fill="#5fb6ff" opacity=".12"/><circle cx="32" cy="37" r="10" fill="#7fc8ff" opacity=".18"/>` +
      S('M28 9.5A4 4 0 0 1 36 9.5', 2, G) + F('M24 12H40L44 18H20z', G) + F('M20 18H44V20.5H20z', C) +
      S('M22 20.5V48M42 20.5V48M32 20.5V24M32 44V48', 2.2, C) +
      F('M18 48H46L43 54H21z', G) + S('M24 51.5H40', 1, D, ' opacity=".4"') +
      F('M32 24C36.5 30 39 33.5 39 37.5A7 7 0 0 1 25 37.5C25 35 26.5 33 28 31C28.5 33.5 29.5 34.5 30.5 35C30.5 31 31 27.5 32 24z', '#4aa3ff') +
      F('M32 31C34.5 34.5 35.3 36 35.3 38A3.3 3.3 0 0 1 28.7 38C28.7 36 29.5 34.5 32 31z', '#cdeeff') +
      S('M20 20.5L44 48M44 20.5L20 48', .6, C, ' opacity=".18"')
  };

  // Laesos: a circle of open blue sky with a single eye at its centre
  E.laesos = {
    svg: F(Array.from({ length: 12 }, (_, k) => { const d = k * 30, [x1, y1] = pt(20, d - 7), [x2, y2] = pt(30, d), [x3, y3] = pt(20, d + 7); return `M${x1} ${y1}L${x2} ${y2}L${x3} ${y3}z`; }).join(''), G) +
      S(Array.from({ length: 12 }, (_, k) => { const d = k * 30 + 15, a = pt(20, d), m = pt(24, d - 4), b = pt(28, d); return `M${a}Q${m} ${b}`; }).join(''), 1.4, G) +
      `<circle cx="32" cy="32" r="19.5" fill="#5f9fd8" stroke="${G}" stroke-width="2"/>` +
      F('M17 38q3-3 7-1.5q2-3 5.5-1.5q3-1 4.5 1.5q4-1 5 2z', '#ffffff', ' opacity=".35"') +
      F('M18.5 32Q25 23.5 32 23.5Q39 23.5 45.5 32Q39 40.5 32 40.5Q25 40.5 18.5 32z', C) +
      `<circle cx="32" cy="32" r="6" fill="${G}"/><circle cx="32" cy="32" r="6" fill="none" stroke="#8a6a2a" stroke-width="1"/><circle cx="32" cy="32" r="2.7" fill="${D}"/><circle cx="33.4" cy="30.5" r="1.1" fill="#fff"/>` +
      S('M18.5 32Q25 23.5 32 23.5Q39 23.5 45.5 32Q39 40.5 32 40.5Q25 40.5 18.5 32z', 1.2, D, ' opacity=".5"')
  };

  // Renos: a fish hook tied in a knot no one can untie
  const trefoil = (lo, hi) => { const pts = []; for (let t = lo; t <= hi + 1e-6; t += 0.06) pts.push([32 + 4.6 * (Math.sin(t) + 2 * Math.sin(2 * t)), 26 - 4.6 * (Math.cos(t) - 2 * Math.cos(2 * t))].map(v => v.toFixed(2)).join(' ')); return 'M' + pts.join('L'); };
  const rope = (lo, hi) => S(trefoil(lo, hi), 5, D) + S(trefoil(lo, hi), 3, G) + S(trefoil(lo, hi), .8, '#fff4cc', ' opacity=".5" stroke-dasharray="1 1.6"');
  E.renos = {
    svg: `<circle cx="32" cy="7.5" r="3" fill="none" stroke="${C}" stroke-width="2.2"/>` + S('M32 10.5V16', 3.2, C) +
      rope(0, 2.2) + S('M32 16V34', 3.2, C) + rope(2.1, 4.3) + S('M32 34V46Q32 54 25 54Q18 54 18 48L21 45.5', 3.2, C) + F('M18 48L15.5 43.5L22 45z', C) +
      rope(4.2, 6.35) +
      S('M41 53q3-2.5 6 0t6 0M38 58q3-2.5 6 0t6 0q3 2.5 6 0', 1.3, G, ' opacity=".75"')
  };

  // Aecale: a mountain with a smiling crescent carved into it
  E.aecale = {
    svg: F('M4 52L20 26L26 33L36 14L60 52z', C) + F('M36 14L30.5 24L34 22.5L36.5 25.5L39 22L42 23.5z', '#ffffff') +
      F('M20 26L16.5 31.5L19.5 30.5L22 32L24 31z', '#ffffff') +
      S('M4 52L20 26L26 33L36 14L60 52z', 1.4, G) +
      S('M36 14L33 52M20 26L23 52', .9, I, ' opacity=".55"') +
      F('M27 34Q36 45 45 34Q36 40.5 27 34z', D) +
      `<circle cx="36" cy="50" r="7" fill="${G}" opacity=".18"/>` + F('M32.5 52.5V48A3.5 3.5 0 0 1 39.5 48V52.5z', G) +
      F('M43 43h2.4v2.4H43zM26 44h2.4v2.4H26z', G, ' opacity=".85"') +
      S('M2 52.5H62', 1.6, G)
  };

  // Samis: a sheaf of wheat bound with a red cord
  const ear = (x, y, ang, n = 5) => Array.from({ length: n }, (_, k) => `<ellipse cx="${x}" cy="${y + k * 3.1}" rx="1.9" ry="2.9" fill="${G}" transform="rotate(${ang} ${x} ${y + 7})"/>` +
    `<ellipse cx="${x}" cy="${y + k * 3.1}" rx="1.9" ry="2.9" fill="${G}" transform="rotate(${ang} ${x} ${y + 7}) rotate(${k % 2 ? 22 : -22} ${x} ${y + k * 3.1 + 2})"/>`).join('');
  E.samis = {
    svg: S('M32 50V22M32 37Q29 30 22 21M32 37Q35 30 42 21M32 37Q27 32 15 26M32 37Q37 32 49 26', 1.6, C) +
      S('M32 37Q28 45 22 54M32 37Q36 45 42 54M32 37Q30 46 27 55M32 37Q34 46 37 55M32 37V55', 1.5, C) +
      ear(32, 7, 0) + ear(22, 9, -28) + ear(42, 9, 28) + ear(15, 15, -52, 4) + ear(49, 15, 52, 4) +
      F('M25 35.5Q32 38.5 39 35.5L39.6 39Q32 42 24.4 39z', R) +
      S('M32 39Q26 44 24 49M32 39Q38 44 40.5 48', 1.6, R) + F('M29 36.5Q32 35 35 36.5L34 40.5Q32 41.5 30 40.5z', '#8f1d1d')
  };

  // Asyne: a feather with a spark at its tip
  E.asyne = {
    colours: ['#5b3a7c', '#aab0ba'],
    svg: dots(6, 27, 1.5, G, 15) + dots(6, 27, .9, C, 45) +
      F('M47 13C36 16 24 27 18 41C17 44 16.5 46 16 48C21 43 26 40 31 37C40 31 46 21 47 13z', C) +
      S('M47 13L13 52', 1.4, G) +
      S('M42 17.5L44.5 22M38 21.5L41 27M34 25.5L37 31.5M30 30L32.5 35M26 34.5L27.5 38M37 20L33 18M33 24L28 23M29 29L23.5 29M25.5 34L20.5 35.5', .9, I, ' opacity=".8"') +
      F('M24 43l-3.2 5.6l1.4-4.8zM28.5 39.5l-2 4.2', C) +
      `<circle cx="49" cy="11" r="7" fill="${G}" opacity=".2"/>` + glint(49, 11, 7.5, G) + glint(49, 11, 3.2, '#fffbe8') +
      glint(56, 20, 2.2, C) + glint(41, 6, 1.8, C)
  };

  // Hircisos: a black disc rimmed by a thin ring of light, an eclipse
  E.hircisos = {
    colours: ['#141018', '#aab0ba'], dashed: true,
    svg: dots(7, 28.5, .8, C, 20) + dots(5, 25, .6, C, 60) +
      S(Array.from({ length: 16 }, (_, k) => { const d = k * 22.5, a = pt(18.5, d), m = pt(22.5, d + 6), b = pt(k % 2 ? 24.5 : 27, d - 2); return `M${a}Q${m} ${b}`; }).join(''), 1, C, ' opacity=".5"') +
      `<circle cx="32" cy="32" r="19.5" fill="${C}" opacity=".16"/>` +
      `<circle cx="32" cy="32" r="17.6" fill="none" stroke="#fffaf0" stroke-width="1.4"/>` +
      `<circle cx="32" cy="32" r="16.8" fill="#040306"/>` +
      `<circle cx="43.7" cy="18.9" r="3.2" fill="#fffaf0" opacity=".35"/>` + glint(43.7, 18.9, 5, '#fffaf0')
  };

  // who gets which; matched on the start of the entry's name
  const BY_NAME = [['The Maker', 'maker'], ['Pluras', 'pluras'], ['The Namewright', 'namewright'], ["N'zoth", 'nzoth'], ['Quapetheia', 'quapetheia'],
    ['Cemes', 'cemes'], ['Criria', 'criria'], ['Chornos', 'chornos'], ['Thevia', 'thevia'], ['Iemaia', 'iemaia'], ['Laesos', 'laesos'],
    ['Renos', 'renos'], ['Aecale', 'aecale'], ['Samis', 'samis'], ['Asyne', 'asyne'], ['Hircisos', 'hircisos']];
  function forName(name) {
    const hit = BY_NAME.find(([n]) => name === n || name.startsWith(n + ','));
    return hit ? Object.assign({ key: hit[1] }, E[hit[1]]) : null;
  }
  return { forName, list: BY_NAME.map(([n, k]) => [n, k]), E };
})();
