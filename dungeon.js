/* Dungeon generator (DM → Prep → Dungeons). Pick the party's level and size, a theme and how big, and get a keyed
   dungeon: rooms joined by passages on a square grid, each room with a description, and a fight built by the
   encounter suggester from the bestiary, a trap, loot from the item list (rolls.js's loot by KR), or just something
   odd to find. The deepest room holds the boss and the hoard. Send it to the battle map (a picture with the grid
   lined up and its walls and doors drawn in for party sight) and its fights to the Session screen's Encounters for
   tonight. Kept in dm_store (key "dungeons"), which only the DM can read. Nothing here names a creature: the fights
   come from the DM's own bestiary. */
window.HandbookDungeon = function (H) {
  'use strict';
  const { el, Notes } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const render = () => H.render && H.render();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const G = () => { const B = H.bestiary && H.bestiary(); return B && B.gen ? B.gen : null; };
  const RT = () => H.tables && H.tables();
  const Rolls = window.HandbookRolls ? window.HandbookRolls({ el, Notes, render }) : null;
  const uid = () => Math.random().toString(36).slice(2, 10);
  const pick = (r, a) => a[Math.floor(r() * a.length)];
  function rng(seed) { let t = seed >>> 0; return () => { t += 0x6D2B79F5; let x = Math.imul(t ^ (t >>> 15), 1 | t); x ^= x + Math.imul(x ^ (x >>> 7), 61 | x); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }

  /* ---------- themes ---------- */
  const THEMES = {
    crypt: { name: 'Crypt', fam: /dead|bone|blood|shadow|grave|undead|rot/i, region: 'deep', floor: '#8d8273', stone: '#2b2722',
      names: [['The Quiet', 'The Sealed', 'The Weeping', 'The Forgotten', 'The Ashen-Lamp'], ['Vaults', 'Crypt', 'Ossuary', 'Catacombs', 'Barrows']],
      rooms: ['Burial niches, row on row', 'An ossuary of stacked skulls', 'A small chapel with a cracked altar', 'An embalmer’s workroom', 'A sealed family tomb', 'A collapsed gallery of coffins', 'A mourners’ hall with stone benches', 'A charnel pit behind a rail', 'A bell chamber, the rope rotted through', 'A shrine to a saint nobody remembers'],
      feel: ['cold enough to see your breath', 'the air tastes of dust and old candle wax', 'a slow drip echoes somewhere', 'grave dirt crunches underfoot', 'faded names are carved into every wall'] },
    cave: { name: 'Caves', fam: /beast|deep|crystal|swarm|cave|stone|earth/i, region: 'deep', floor: '#7d7566', stone: '#24211c',
      names: [['The Black', 'The Dripping', 'The Howling', 'The Glittering', 'The Long'], ['Caves', 'Hollows', 'Warrens', 'Grotto', 'Deeps']],
      rooms: ['A cavern of hanging stone teeth', 'An underground pool, black and still', 'A narrow fissure that opens into a chamber', 'A lair strewn with gnawed bones', 'A grotto of glowing fungus', 'A chamber split by a chasm', 'A ledge over rushing water', 'A crystal vein that catches the light', 'A bat roost, the floor thick with droppings', 'A dead end of fallen rock'],
      feel: ['water runs down the walls', 'the air is warm and smells of animals', 'every sound comes back twice', 'pale roots hang from the ceiling', 'the floor is slick with mud'] },
    keep: { name: 'Ruined keep', fam: /humanoid|bandit|soldier|construct|giant|knight/i, region: 'mountain', floor: '#9a8b72', stone: '#2e2820',
      names: [['Fallen', 'Broken', 'Hollow', 'Grey', 'Ravens’'], ['Keep', 'Hold', 'Tower', 'Bastion', 'Watch']],
      rooms: ['A gatehouse, its portcullis rusted half-open', 'A great hall with a fallen chandelier', 'A barracks of rotted bunks', 'An armoury, racks mostly empty', 'A kitchen with a cold hearth big enough to stand in', 'A lord’s solar with a torn tapestry', 'A chapel open to the sky', 'Dungeon cells, one door still locked', 'A well room, the shaft dropping into darkness', 'A store room of broken barrels'],
      feel: ['wind whistles through the arrow slits', 'ivy has forced its way through the stones', 'old banners hang in rags', 'crows watch from the beams', 'the floor is uneven where it has subsided'] },
    sewer: { name: 'Sewers', fam: /rot|mould|swarm|river|mire|ooze|vermin|rat/i, region: 'swamp', floor: '#6f7466', stone: '#1f221d',
      names: [['The Old', 'The Low', 'The Drowned', 'The King’s', 'Under-'], ['Sewers', 'Culverts', 'Cistern', 'Drains', 'Outfall']],
      rooms: ['A junction of four tunnels', 'A great cistern with a walkway round it', 'A sluice gate room with rusted wheels', 'A smugglers’ cache behind a false wall', 'An overflow chamber, knee-deep in water', 'A collapsed section with daylight above', 'A shrine scratched into the brick by someone living down here', 'A grate room, rain falling through', 'A nest of rags and stolen things', 'An old cellar the sewer broke into'],
      feel: ['the smell is unbearable', 'water rushes somewhere close', 'rats scatter at the light', 'the brick is slimy to the touch', 'something floats past in the channel'] },
    tower: { name: 'Wizard’s tower', fam: /arcane|construct|planar|elemental|time|clockwork|spirit/i, region: 'town', floor: '#8e8597', stone: '#25222b',
      names: [['The Leaning', 'The Silver', 'The Starless', 'The Twisted', 'The Glass'], ['Tower', 'Spire', 'Observatory', 'Athenaeum', 'Sanctum']],
      rooms: ['A library with books chained to the shelves', 'A laboratory of cracked glassware', 'A summoning circle, the chalk smudged', 'An observatory with a brass orrery', 'A menagerie of empty cages', 'A study, the desk buried in notes', 'A vault with a humming door', 'A guest room nobody has slept in for years', 'A hall of portraits whose eyes follow you', 'A workshop of half-finished constructs'],
      feel: ['the air prickles with old magic', 'a clock ticks out of time', 'faint lights drift near the ceiling', 'it smells of ozone and ink', 'the shadows fall the wrong way'] },
    hideout: { name: 'Bandit hideout', fam: /humanoid|bandit|rival|outlaw|thief|human/i, region: 'forest', floor: '#8f7f66', stone: '#2a241c',
      names: [['Red', 'Dead Man’s', 'Foxes’', 'Black Oak', 'Crooked'], ['Den', 'Hideout', 'Cellars', 'Hole', 'Camp']],
      rooms: ['A watch post with a view of the path', 'A common room of bedrolls and dice', 'A store room of stolen goods', 'The chief’s quarters, oddly tidy', 'A cookfire chamber, the pot still warm', 'A pen for stolen horses', 'A cell with a frightened prisoner', 'A strongroom with a heavy door', 'A tunnel out, half dug', 'A shrine to a god of luck'],
      feel: ['it smells of woodsmoke and stale ale', 'someone has carved their name on every beam', 'a map of the roads is pinned to the wall', 'empty bottles are everywhere', 'boots and voices echo from deeper in'] },
    temple: { name: 'Sunken temple', fam: /river|reef|deep|serpent|cult|sea|water/i, region: 'coast', floor: '#7a8582', stone: '#1e2524',
      names: [['The Drowned', 'The Sunken', 'The Salt', 'The Pale', 'The Tidal'], ['Temple', 'Sanctuary', 'Fane', 'Basilica', 'Shrine']],
      rooms: ['A flooded nave, pews poking above the water', 'A font that still fills on its own', 'A procession hall lined with statues', 'Priests’ cells, doors swollen shut', 'A reliquary behind a gilded grille', 'An altar room with a carved sea serpent', 'A choir loft over dark water', 'A bell tower lying on its side', 'A garden of coral and stone', 'A crypt of drowned priests'],
      feel: ['seawater laps at the steps', 'everything is crusted with salt', 'the walls sweat', 'faint chanting, or the wind', 'shells grind underfoot'] },
    mine: { name: 'Mine', fam: /earth|stone|crystal|deep|metal|construct|beast/i, region: 'mountain', floor: '#857a69', stone: '#26221d',
      names: [['The Old', 'The Deep', 'The Silver', 'The Lost', 'The Dwarf-'], ['Mine', 'Delvings', 'Shafts', 'Workings', 'Seam']],
      rooms: ['A cart junction with rusted rails', 'A foreman’s office, ledgers still on the desk', 'A flooded lower working', 'A seam of ore that glitters', 'A collapsed tunnel with a hand sticking out', 'A miners’ shrine of little candles', 'A lift shaft, the cage hanging by one chain', 'A powder store, kegs stacked high', 'A crystal geode big as a house', 'A break-room with tin cups on the table'],
      feel: ['pick marks score every wall', 'old timbers creak overhead', 'the air is thick with dust', 'a canary cage hangs empty', 'distant tapping, stopping when you listen'] },
  };
  const SIZES = { small: { name: 'Small', rooms: 6, cols: 32, rows: 22 }, medium: { name: 'Medium', rooms: 10, cols: 42, rows: 30 }, large: { name: 'Large', rooms: 15, cols: 54, rows: 38 } };
  // generic traps; checks and saves are against the hero's own stat, as always
  const TRAPS = [
    ['A pit under a false floor', 'Spot it: a PER check. Sprung: a DEX save or fall {n}d6 into the pit (spikes add {n}d4).'],
    ['A swinging blade across the doorway', 'Spot it: a PER check. Get past: a DEX check. Sprung: a DEX save or {n}d8 slashing.'],
    ['A poison needle in a lock', 'Spot it: a PER check. Disarm: a DEX check with thieves’ tools. Sprung: {n}d4 piercing and Poisoned.'],
    ['Darts from holes in the wall', 'Spot it: a PER check. Sprung: a DEX save or {n}d6 piercing.'],
    ['A rune that bursts into flame', 'Spot it: an INT check. Disarm: an INT check, or scratch out the rune. Sprung: everyone within 10 ft makes a DEX save or takes {n}d6 fire and Burn; it’s an area, so it can’t be dodged.'],
    ['A ceiling that comes down', 'Spot it: a PER check (fresh cracks). Sprung: a DEX save or {n}d10 bludgeoning and Prone; the way back is blocked.'],
    ['A net and an alarm bell', 'Spot it: a PER check. Sprung: a DEX save or Restrained; the bell brings the nearest fight here in two rounds.'],
    ['Sleeping gas from the floor vents', 'Spot it: a PER check (a sweet smell). Sprung: everyone in the room makes a WIS save or falls into Sleep for a minute.'],
    ['A slick floor sloping to a drop', 'Spot it: a PER check. Get across: a DEX check. Fail: slide and fall {n}d6.'],
    ['A mirror that shows your death', 'Spot it: a WIS check. Sprung: a WIS save or Fear until the end of the next fight.'],
  ];
  const ODD = ['a locked chest that is empty, except for a note saying “Too slow”', 'a statue whose eyes are real gems, wedged in tight', 'a mural with a hidden lever behind one painted door', 'a sleeping traveller who won’t say how they got here', 'a fountain whose water heals 1d6 once a day, then tastes of rust', 'a talking skull that only knows riddles', 'a pile of bones holding a ring', 'a desk with a diary of the last party to come here', 'a cage hanging over a pit, a key just out of reach', 'a door with no handle that opens to a knock in the right rhythm'];

  /* ---------- the layout: rooms, passages, doors ---------- */
  function layout(sz, r) {
    const { cols, rows } = sz, want = sz.rooms;
    const cell = new Uint8Array(cols * rows);   // 0 rock, 1 room, 2 passage
    const roomAt = new Int16Array(cols * rows).fill(-1);
    const rooms = [];
    for (let t = 0; t < 600 && rooms.length < want; t++) {
      const w = 3 + Math.floor(r() * 5), h = 3 + Math.floor(r() * 4);
      const x = 1 + Math.floor(r() * (cols - w - 2)), y = 1 + Math.floor(r() * (rows - h - 2));
      if (rooms.some(q => x < q.x + q.w + 2 && q.x < x + w + 2 && y < q.y + q.h + 2 && q.y < y + h + 2)) continue;
      rooms.push({ x, y, w, h });
    }
    rooms.forEach((q, i) => { for (let yy = q.y; yy < q.y + q.h; yy++) for (let xx = q.x; xx < q.x + q.w; xx++) { cell[yy * cols + xx] = 1; roomAt[yy * cols + xx] = i; } });
    const cx = q => q.x + Math.floor(q.w / 2), cy = q => q.y + Math.floor(q.h / 2);
    // join them: a tree by distance (Prim), plus a loop or two
    const links = [], inTree = new Set([0]);
    while (inTree.size < rooms.length) {
      let best = null;
      for (const a of inTree) for (let b = 0; b < rooms.length; b++) if (!inTree.has(b)) { const d = Math.abs(cx(rooms[a]) - cx(rooms[b])) + Math.abs(cy(rooms[a]) - cy(rooms[b])); if (!best || d < best[2]) best = [a, b, d]; }
      links.push(best); inTree.add(best[1]);
    }
    for (let k = 0; k < Math.max(1, Math.floor(rooms.length / 5)); k++) { const a = Math.floor(r() * rooms.length), b = Math.floor(r() * rooms.length); if (a !== b && !links.some(l => (l[0] === a && l[1] === b) || (l[0] === b && l[1] === a))) links.push([a, b, 0]); }
    const doors = new Map();   // "x,y,dir" → [x1, y1, x2, y2]: the edge between a room square and a passage square
    const edgeKey = (x1, y1, x2, y2) => x1 === x2 ? `v${Math.max(x1, x2)},${y1}` : `h${x1},${Math.max(y1, y2)}`;
    function carve(a, b) {
      let x = cx(rooms[a]), y = cy(rooms[a]);
      const tx = cx(rooms[b]), ty = cy(rooms[b]);
      const horizFirst = r() < 0.5;
      const step = (nx, ny) => {
        const from = y * cols + x, to = ny * cols + nx;
        if (cell[to] === 0) cell[to] = 2;
        // a door where a passage meets a room
        const ra = roomAt[from], rb = roomAt[to];
        if ((ra >= 0) !== (rb >= 0)) {
          const k = edgeKey(x, y, nx, ny), px = rb < 0 ? nx : x, py = rb < 0 ? ny : y;
          if (nx !== x) doors.set(k, { e: [Math.max(x, nx), y, Math.max(x, nx), y + 1], px, py, v: true });
          else doors.set(k, { e: [x, Math.max(y, ny), x + 1, Math.max(y, ny)], px, py, v: false });
        }
        x = nx; y = ny;
      };
      if (horizFirst) { while (x !== tx) step(x + Math.sign(tx - x), y); while (y !== ty) step(x, y + Math.sign(ty - y)); }
      else { while (y !== ty) step(x, y + Math.sign(ty - y)); while (x !== tx) step(x + Math.sign(tx - x), y); }
    }
    for (const [a, b] of links) carve(a, b);
    // a door only where a one-square passage meets a room (not where a passage runs along a room's side)
    const open = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows && cell[y * cols + x] > 0;
    const keep = [...doors.values()].filter(d => cell[d.py * cols + d.px] === 2 && (d.v ? !open(d.px, d.py - 1) && !open(d.px, d.py + 1) : !open(d.px - 1, d.py) && !open(d.px + 1, d.py))).map(d => d.e);
    // graph distance from the entrance (room 0), to find the deepest room
    const adj = rooms.map(() => []); for (const [a, b] of links) { adj[a].push(b); adj[b].push(a); }
    const dist = rooms.map(() => Infinity); dist[0] = 0; const q = [0];
    while (q.length) { const a = q.shift(); for (const b of adj[a]) if (dist[b] === Infinity) { dist[b] = dist[a] + 1; q.push(b); } }
    return { cols, rows, grid: Array.from(cell).join(''), rooms, doors: keep, dist };
  }
  // the walls for party sight: every edge between open and rock, joined into runs, plus the doors (kind 1)
  function wallsOf(D) {
    const { cols, rows } = D, at = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows && D.grid[y * cols + x] !== '0' ? 1 : 0, out = [];
    for (let y = 0; y <= rows; y++) { let s = -1; for (let x = 0; x <= cols; x++) { const e = x < cols && at(x, y - 1) !== at(x, y); if (e && s < 0) s = x; if (!e && s >= 0) { out.push([s, y, x, y, 0]); s = -1; } } }
    for (let x = 0; x <= cols; x++) { let s = -1; for (let y = 0; y <= rows; y++) { const e = y < rows && at(x - 1, y) !== at(x, y); if (e && s < 0) s = y; if (!e && s >= 0) { out.push([x, s, x, y, 0]); s = -1; } } }
    for (const d of D.doors) out.push([d[0], d[1], d[2], d[3], 1]);
    return out;
  }

  /* ---------- the key: what's in each room ---------- */
  function contents(D, p, r) {
    const T = THEMES[p.theme] || THEMES.crypt, g = G();
    const level = Math.max(0, p.level | 0), heroes = Math.max(1, p.heroes | 0);
    const P = heroes * (level === 0 ? 0.5 : level);
    const party = Array.from({ length: heroes }, () => level);
    const n = 1 + Math.floor(level / 4);
    const deepest = D.dist.reduce((best, d, i) => d !== Infinity && d > D.dist[best] ? i : best, 0);
    const dress = RT() && RT().byName ? RT().byName('Dungeon dressing') : null;
    const rooms = T.rooms.slice().sort(() => r() - 0.5);
    let fam = p.fam || '';
    if (!fam && g) { const gs = g.groups().filter(x => T.fam.test(String(x))); fam = gs.length ? pick(r, gs) : ''; }
    // one odd creature shouldn't spoil the whole dungeon: a fight that can't be built is left out
    const sug = (P2, v, f) => { if (!g) return null; try { const s = g.suggest(P2, v, f); if (s) { g.kr(s.rows); g.describe(s.rows); } return s; } catch (e) { console.warn('Dungeon fight:', e); return null; } };
    const lootOf = K => { if (!Rolls) return null; const L = Rolls.lootFor(Math.max(0.25, K), T.region); return L ? { coin: L.coin, items: L.items.map(i => i.name) } : null; };
    return D.rooms.map((q, i) => {
      const boss = i === deepest && i !== 0;
      const R = { n: i + 1, title: i === 0 ? 'The way in' : boss ? 'The heart of it' : rooms[(i - 1) % rooms.length], size: `${q.w * 5} × ${q.h * 5} ft`, text: '', fight: null, trap: null, loot: null, odd: '' };
      const look = i === 0 ? `${pick(r, T.rooms).replace(/^An? /, 'Past the entrance, a ').toLowerCase()}` : R.title.toLowerCase();
      R.text = `${look.charAt(0).toUpperCase() + look.slice(1)}; ${pick(r, T.feel)}.${dress ? ' ' + RT().rollText(dress).replace(/^./, c => c.toUpperCase()) + '.' : ''}`;
      const roll = r();
      if (boss) {
        const s = sug(P, 'fair', fam) || sug(P, 'deadly', fam);
        if (s) R.fight = { rows: s.rows, shape: s.shape, verdict: 'fair', kr: g.kr(s.rows), what: g.describe(s.rows), party };
        R.loot = lootOf(P * 1.5);
      } else if (i > 0 && roll < 0.42) {
        const v = r() < 0.65 ? 'easy' : 'fair';
        const s = sug(P, v, fam);
        if (s) R.fight = { rows: s.rows, shape: s.shape, verdict: v, kr: g.kr(s.rows), what: g.describe(s.rows), party };
        if (r() < 0.5) R.loot = lootOf(P * 0.35);
      } else if (roll < 0.62) {
        const [name, how] = pick(r, TRAPS);
        R.trap = { name, how: how.replace(/\{n\}/g, String(n)) };
        if (r() < 0.4) R.loot = lootOf(P * 0.25);
      } else if (roll < 0.8) {
        R.odd = pick(r, ODD);
        if (r() < 0.5) R.loot = lootOf(P * 0.2);
      } else if (r() < 0.4) R.loot = lootOf(P * 0.15);
      return R;
    });
  }
  function makeName(p, r) { const T = THEMES[p.theme] || THEMES.crypt; const a = pick(r, T.names[0]), b = pick(r, T.names[1]); return /-$/.test(a) ? a + b.toLowerCase() : `${a} ${b}`; }
  function generate(p) {
    const seed = Math.floor(Math.random() * 2 ** 31), r = rng(seed);
    const sz = SIZES[p.size] || SIZES.medium;
    const D = layout(sz, r);
    const name = p.name && p.name.trim() ? p.name.trim().slice(0, 80) : makeName(p, r);
    return { id: uid(), name, made: new Date().toISOString(), params: { ...p }, cols: D.cols, rows: D.rows, grid: D.grid, rooms: D.rooms, doors: D.doors, dist: D.dist, key: contents(D, p, r) };
  }

  /* ---------- the picture ---------- */
  function draw(D, P, opts) {
    const o = opts || {}, T = THEMES[D.params.theme] || THEMES.crypt;
    const cv = document.createElement('canvas');
    cv.width = D.cols * P; cv.height = D.rows * P;
    const x = cv.getContext('2d');
    x.fillStyle = T.stone; x.fillRect(0, 0, cv.width, cv.height);
    const r = rng(D.cols * 131 + D.rows);
    // rock texture
    for (let i = 0; i < D.cols * D.rows * 2; i++) { x.fillStyle = `rgba(255,255,255,${0.02 + r() * 0.03})`; x.fillRect(r() * cv.width, r() * cv.height, 1 + r() * P / 6, 1 + r() * P / 6); }
    // floor, with a little variety per square
    for (let y = 0; y < D.rows; y++) for (let k = 0; k < D.cols; k++) {
      const c = D.grid[y * D.cols + k]; if (c === '0') continue;
      x.fillStyle = T.floor; x.fillRect(k * P, y * P, P, P);
      x.fillStyle = `rgba(0,0,0,${0.03 + r() * 0.08})`; x.fillRect(k * P, y * P, P, P);
      if (c === '2') { x.fillStyle = 'rgba(0,0,0,.12)'; x.fillRect(k * P, y * P, P, P); }
      if (o.lines) { x.strokeStyle = 'rgba(0,0,0,.12)'; x.lineWidth = 1; x.strokeRect(k * P + .5, y * P + .5, P - 1, P - 1); }
    }
    // walls
    x.strokeStyle = '#120f0c'; x.lineWidth = Math.max(3, P / 8); x.lineCap = 'square';
    for (const w of wallsOf(D)) { if (w[4]) continue; x.beginPath(); x.moveTo(w[0] * P, w[1] * P); x.lineTo(w[2] * P, w[3] * P); x.stroke(); }
    // doors
    for (const d of D.doors) {
      const v = d[0] === d[2], mx = (d[0] + d[2]) / 2 * P, my = (d[1] + d[3]) / 2 * P;
      x.fillStyle = '#6b4a2a'; x.strokeStyle = '#2a1a0c'; x.lineWidth = Math.max(1, P / 30);
      if (v) { x.fillRect(mx - P * .12, my - P * .4, P * .24, P * .8); x.strokeRect(mx - P * .12, my - P * .4, P * .24, P * .8); }
      else { x.fillRect(mx - P * .4, my - P * .12, P * .8, P * .24); x.strokeRect(mx - P * .4, my - P * .12, P * .8, P * .24); }
    }
    // room numbers
    if (o.numbers !== false) D.rooms.forEach((q, i) => {
      const cx = (q.x + q.w / 2) * P, cy = (q.y + q.h / 2) * P, rr = Math.max(9, P * .36);
      x.fillStyle = 'rgba(251,245,230,.85)'; x.beginPath(); x.arc(cx, cy, rr, 0, Math.PI * 2); x.fill();
      x.strokeStyle = '#7a5a1e'; x.lineWidth = Math.max(1.5, P / 25); x.stroke();
      x.fillStyle = '#2c1b12'; x.font = `700 ${Math.round(rr * 1.05)}px Cinzel, Georgia, serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(String(i + 1), cx, cy + 1);
    });
    return cv;
  }

  /* ---------- kept dungeons ---------- */
  let list = null, busy = false, msg = '', msgOk = false, cur = null, askDel = '', prevUrl = '', prevFor = '';
  const P0 = () => { const g = G(); const party = g ? g.party() : [1, 1, 1, 1]; const lv = party.length ? Math.round(party.reduce((a, b) => a + b, 0) / party.length) : 1; return { level: String(lv || 1), heroes: String(party.length || 4), theme: 'crypt', size: 'medium', fam: '', name: '' }; };
  let form = null;
  async function load() {
    if (busy || !sb() || !admin()) return;
    busy = true;
    const r = await sb().from('dm_store').select('data').eq('key', 'dungeons').maybeSingle();
    busy = false;
    list = (!r.error && r.data && r.data.data && Array.isArray(r.data.data.list)) ? r.data.data.list : [];
    if (r.error) say(/dm_store|does not exist|schema cache/i.test(String(r.error.message || r.error)) ? 'Run the latest supabase/setup.sql in Supabase first.' : friendly(r.error));
    render();
  }
  const say = (t, ok) => { msg = t; msgOk = !!ok; };
  async function persist() {
    const r = await sb().from('dm_store').upsert({ key: 'dungeons', data: { list: list.slice(0, 12) } });
    return r.error ? friendly(r.error) : '';
  }
  async function keep(D) {
    list = [D, ...list.filter(x => x.id !== D.id)].slice(0, 12);
    const e = await persist();
    say(e || `Kept ${D.name}. You keep up to 12; the oldest drops off.`, !e); render();
  }

  // a battle map of it, with the grid lined up and its walls and doors ready for party sight (off until the DM turns it on)
  async function toBattle(D, camp) {
    if (!camp) { say('Choose a campaign first.'); render(); return; }
    busy = true; say('Drawing and saving the map…', true); render();
    try {
      const P = Math.max(24, Math.min(70, Math.floor(2400 / Math.max(D.cols, D.rows))));
      const cv = draw(D, P);
      const blob = await new Promise(res => cv.toBlob(b => res(b), 'image/webp', 0.86));
      const type = blob && blob.type === 'image/webp' ? 'image/webp' : 'image/png';
      const pic = type === 'image/webp' ? blob : await new Promise(res => cv.toBlob(b => res(b), 'image/png'));
      const row = { campaign_id: camp, name: D.name.slice(0, 120), grid: { size: P, ox: 0, oy: 0, feet: 5 } };
      let ins = await sb().from('battle_maps').insert({ ...row, vision: { on: false, amb: 'dark', walls: wallsOf(D), lights: [] } }).select('id').single();
      if (ins.error && /vision/i.test(String(ins.error.message))) ins = await sb().from('battle_maps').insert(row).select('id').single();
      if (ins.error) throw ins.error;
      const path = `${ins.data.id}/map.${type === 'image/webp' ? 'webp' : 'png'}`;
      const up = await sb().storage.from('battlemaps').upload(path, pic, { contentType: type, upsert: true });
      if (up.error) { await sb().from('battle_maps').delete().eq('id', ins.data.id); throw up.error; }
      const u = await sb().from('battle_maps').update({ image_path: path }).eq('id', ins.data.id);
      if (u.error) throw u.error;
      say(`Saved ${D.name} to the campaign’s battle maps, grid lined up, with its walls and ${D.doors.length} doors drawn in for party sight. Pick it under Set up on the battle map.`, true);
    } catch (e) { say(/bucket|not found/i.test(String(e && e.message)) ? 'Run the latest supabase/setup.sql to switch on battle map pictures.' : friendly(e)); }
    busy = false; render();
  }
  // its fights go on the Session screen's Encounters for tonight, and the dungeon on the prep list
  function toPrep(D, camp) {
    if (!camp) { say('Choose a campaign first.'); render(); return; }
    const encounters = D.key.filter(R => R.fight && R.fight.rows.length).map(R => ({ name: `${D.name}, room ${R.n}: ${R.title}`.slice(0, 80), enc: { party: R.fight.party, rows: R.fight.rows } }));
    const items = [{ kind: 'scene', text: `Explore ${D.name} (${D.key.length} rooms; the key is on the Dungeons page)` },
      ...D.key.filter(R => R.trap).map(R => ({ kind: 'secret', text: `${D.name}, room ${R.n}: ${R.trap.name}` }))];
    try { window.dispatchEvent(new CustomEvent('hb-prep', { detail: { campaign: camp, items, encounters } })); } catch (e) { /* older browsers */ }
    say(`Sent to the Session screen: ${encounters.length} fight${encounters.length === 1 ? '' : 's'} in Encounters for tonight and ${items.length} line${items.length === 1 ? '' : 's'} on the prep list.`, true); render();
  }
  function asText(D) {
    const L = [`# ${D.name}`, `${THEMES[D.params.theme] ? THEMES[D.params.theme].name : ''}, for ${D.params.heroes} heroes of level ${D.params.level}. ${D.key.length} rooms, 5 ft squares.`, ''];
    for (const R of D.key) {
      L.push(`## ${R.n}. ${R.title} (${R.size})`, R.text);
      if (R.fight) L.push(`**Fight:** ${R.fight.what} (KR ${R.fight.kr}, ${R.fight.verdict}).`);
      if (R.trap) L.push(`**Trap:** ${R.trap.name}. ${R.trap.how}`);
      if (R.odd) L.push(`**Also here:** ${R.odd}.`);
      if (R.loot) L.push(`**Loot:** ${[Rolls ? coinText(R.loot.coin) : '', ...R.loot.items].filter(Boolean).join(', ')}.`);
      L.push('');
    }
    return L.join('\n');
  }
  const coinText = cp => { cp = Math.round(cp || 0); const out = []; for (const [k, v] of [['gp', 10000], ['sp', 100], ['cp', 1]]) { const n = Math.floor(cp / v); if (n) { out.push(`${n.toLocaleString('en-GB')} ${k}`); cp -= n * v; } } return out.join(' ') || 'no coin'; };

  function keyView(D, camp) {
    const g = G();
    if (prevFor !== D.id + D.made) { try { prevUrl = draw(D, 18, { lines: true }).toDataURL('image/png'); } catch (e) { prevUrl = ''; } prevFor = D.id + D.made; }
    const kept = (list || []).some(x => x.id === D.id);
    return el('section', { class: 'dg-out' },
      el('div', { class: 'dg-head' }, el('h2', { class: 'section-head' }, D.name),
        el('span', { class: 'bs-fine' }, `${(THEMES[D.params.theme] || {}).name || ''} · ${D.key.length} rooms · ${D.params.heroes} heroes, level ${D.params.level}`)),
      el('div', { class: 'tb-actions' },
        kept ? el('span', { class: 'tb-badge' }, 'Kept') : el('button', { type: 'button', class: 'btn small primary', disabled: busy, onclick: () => keep(D) }, 'Keep it'),
        el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: () => toBattle(D, camp) }, 'Send to the battle map'),
        el('button', { type: 'button', class: 'btn small', disabled: busy, onclick: () => toPrep(D, camp) }, 'Send to tonight’s prep'),
        el('button', { type: 'button', class: 'mini', onclick: async () => { try { await navigator.clipboard.writeText(asText(D)); say('Copied the key as text.', true); } catch (e) { say('Couldn’t copy here. Try another browser.'); } render(); } }, 'Copy the key')),
      prevUrl ? el('figure', { class: 'dg-map' }, el('img', { src: prevUrl, alt: `Map of ${D.name}: ${D.key.length} numbered rooms joined by passages` })) : null,
      el('ol', { class: 'dg-key' }, ...D.key.map(R => el('li', { class: 'dg-room' },
        el('h3', {}, `${R.n}. ${R.title}`, el('span', { class: 'bs-fine' }, ` · ${R.size}`)),
        el('p', {}, R.text),
        R.fight ? el('p', { class: 'dg-fight' }, el('span', { class: 'k' }, 'Fight: '), R.fight.what, el('span', { class: 'bs-fine' }, ` (KR ${R.fight.kr}, ${R.fight.verdict})`), ' ',
          g ? el('button', { type: 'button', class: 'mini', onclick: () => { g.useEncounter({ party: R.fight.party, rows: R.fight.rows }); H.go && H.go({ tab: 'encounter', mon: '', rs: '' }, true); } }, 'Open in Encounters') : null) : null,
        R.trap ? el('p', { class: 'dg-trap' }, el('span', { class: 'k' }, 'Trap: '), `${R.trap.name}. ${R.trap.how}`) : null,
        R.odd ? el('p', {}, el('span', { class: 'k' }, 'Also here: '), R.odd + '.') : null,
        R.loot ? el('p', { class: 'dg-loot' }, el('span', { class: 'k' }, 'Loot: '), [coinText(R.loot.coin), ...R.loot.items].join(', ') + '.') : null))),
      el('p', { class: 'bs-fine' }, 'Loot is from the item list at market prices, about the share of a fight’s worth each room deserves; the deepest room has the hoard. Traps are checks and saves against the heroes’ own stats.'));
  }

  function page(box, meta, ctx) {
    meta.textContent = '';
    document.title = 'Dungeons · Player’s Handbook';
    if (!ctx.gate(box, 'Dungeons', 'The dungeon generator. Sign in first.')) return;
    if (!admin()) { box.replaceChildren(el('div', { class: 'empty' }, 'The dungeon generator is the DM’s.')); return; }
    if (list === null) { load(); box.replaceChildren(el('div', { class: 'empty' }, 'Opening your dungeons…')); return; }
    const g = G();
    const ready = g ? g.ready() : false;
    if (Rolls) Rolls.loadLoot();
    if (!form) form = P0();
    const F = form, camp = ctx.campId();
    const groups = ready ? g.groups() : [];
    const sel = (label, key, opts) => el('label', {}, el('span', { class: 'k' }, label), el('select', { class: 'select', onchange: e => { F[key] = e.target.value; } }, ...opts.map(([v, t]) => el('option', { value: v, selected: F[key] === v }, t))));
    const run = () => {
      if (!ready) { say(g && g.failed() ? 'The bestiary didn’t load, so the rooms will have no fights.' : 'Still opening the bestiary: the rooms will have no fights.'); }
      else say('');
      try { cur = generate({ level: F.level, heroes: F.heroes, theme: F.theme, size: F.size, fam: F.fam, name: F.name }); F.name = ''; }
      catch (e) { console.warn('Dungeon:', e); say('Couldn’t make that one. Try again, or another theme.'); }
      render();
    };
    box.replaceChildren(el('div', { class: 'tb-list dg' },
      el('div', { class: 'tb-head' }, el('h1', { class: 'tb-title' }, 'Dungeons'), ctx.campSel()),
      el('p', { class: 'd-note' }, 'A keyed dungeon in one press: rooms and passages on a 5 ft grid, each room described, with fights from your bestiary, traps and loot from the item list. Send it to the battle map, with walls and doors for party sight, and its fights to the Session screen. Only you see this page.'),
      msg ? el('p', { class: 'notes-msg' + (msgOk ? ' ok' : ''), role: 'status' }, msg) : null,
      el('section', { class: 'dg-form framed' },
        el('div', { class: 'tb-form' },
          el('label', {}, el('span', { class: 'k' }, 'Heroes'), el('input', { type: 'number', min: '1', max: '10', value: F.heroes, oninput: e => { F.heroes = e.target.value; } })),
          el('label', {}, el('span', { class: 'k' }, 'Their level'), el('input', { type: 'number', min: '0', max: '120', value: F.level, oninput: e => { F.level = e.target.value; } })),
          sel('Theme', 'theme', Object.entries(THEMES).map(([k, t]) => [k, t.name])),
          sel('Size', 'size', Object.entries(SIZES).map(([k, s]) => [k, `${s.name} (about ${s.rooms} rooms)`])),
          el('label', {}, el('span', { class: 'k' }, 'Creatures from'), el('select', { class: 'select', onchange: e => { F.fam = e.target.value; } },
            el('option', { value: '' }, ready ? 'Whatever suits the theme' : 'Opening the bestiary…'), ...groups.map(x => el('option', { value: x, selected: F.fam === x }, x)))),
          el('label', {}, el('span', { class: 'k' }, 'Name (optional)'), el('input', { type: 'text', maxlength: '80', value: F.name, placeholder: 'Made up if you leave it', oninput: e => { F.name = e.target.value; } })),
          el('div', { class: 'tb-actions wide' },
            el('button', { type: 'button', class: 'btn small primary', onclick: run }, cur ? 'Make another' : 'Make a dungeon'),
            el('span', { class: 'bs-fine' }, 'Heroes and level start from the party in Encounters.')))),
      cur ? keyView(cur, camp) : null,
      list.length ? el('section', {}, el('h2', { class: 'section-head' }, 'Kept'),
        el('ul', { class: 'dg-list' }, ...list.map(D => el('li', {},
          el('button', { type: 'button', class: 'linkbtn', onclick: () => { cur = D; say(''); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); } }, D.name),
          el('span', { class: 'bs-fine' }, ` · ${(THEMES[D.params.theme] || {}).name || ''}, ${D.key.length} rooms, level ${D.params.level}`),
          askDel === D.id ? el('span', {}, ' Remove it? ', el('button', { type: 'button', class: 'mini danger', onclick: async () => { list = list.filter(x => x.id !== D.id); askDel = ''; if (cur && cur.id === D.id) cur = null; const e = await persist(); say(e || `Removed ${D.name}.`, !e); render(); } }, 'Yes'), el('button', { type: 'button', class: 'mini', onclick: () => { askDel = ''; render(); } }, 'No'))
            : el('button', { type: 'button', class: 'mini', 'aria-label': `Remove ${D.name}`, onclick: () => { askDel = D.id; render(); } }, '×'))))) : null));
  }

  return { page, _layout: layout, _walls: wallsOf, _generate: generate, _draw: draw, THEMES, SIZES };
};
