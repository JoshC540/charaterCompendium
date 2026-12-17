/* Offline copy of the handbook, so the rules still open at the table without signal.
   Each new version (CACHE) saves every file of the site when it installs. See the fetch handler below
   for which files come from the saved copy first and which from the network first. Only this site's own files are kept; anything from
   Supabase (notes, characters, party money, the bestiary) is never stored here and needs a connection. */
const CACHE = 'handbook-v81';
const FILES = [
  './', 'index.html', 'style.css', 'ui2.css', 'ui2.js', 'ux.css', 'market.css', 'enchant.css', 'holdings.css', 'embers.css', 'fates.css', 'hero.css', 'cards.css', 'extras.css', 'extras2.css', 'extras3.css', 'ux.js', 'ux-table.js', 'ux-char.js', 'notes.js', 'play.js', 'odds.js', 'dice.js', 'companions.js', 'history.js', 'finder.js', 'creator.js', 'bank.js', 'enchant.js', 'craft.js', 'legend.js', 'calendar.js', 'atlas.js', 'story.js', 'journal.js', 'safety.js', 'moment.js', 'dbver.js', 'marks.js', 'whatsnew.js', 'spotlight.js', 'rolltables.js', 'letters.js', 'rivals.js', 'refcard.js', 'shelf.js', 'clocks.js', 'players.js', 'dmscreen.js', 'rumours.js', 'villains.js', 'dungeon.js', 'standing.js', 'saga.js', 'downtime.js', 'holdings.js', 'games.js', 'embers.js', 'fates.js', 'masks.js', 'classic.js', 'draw.js', 'cards.js', 'recipes.js', 'battlemap.js', 'sound.js', 'notify.js', 'editor.js', 'book.js', 'table.js', 'market.js', 'finals.js', 'fx.js', 'emblems.js', 'pins.js', 'portraits.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'mapmaker.js', 'rolls.js', 'session.js', 'lab.js', 'maker.js', 'bestiary.js', 'spellbook.js', 'app.js', 'vendor/supabase.js',
  'content/races.md', 'content/classes.md', 'content/subclasses.md', 'content/spells.md', 'content/advancement.md',
  'content/gods.md', 'content/patch-notes.md', 'content/items.json', 'content/statuses.json', 'content/spell-changes.json', 'content/starting-gear.md', 'content/lore/index.json', 'content/concentration.md', 'content/holdings.json', 'content/cards.json', 'content/fates.json', 'content/masks.json', 'content/finder.json',
  'fonts/cinzel-latin-700-normal.woff2', 'fonts/cinzel-latin-600-normal.woff2', 'fonts/cinzel-decorative-latin-700-normal.woff2',
  'fonts/eb-garamond-latin-400-normal.woff2', 'fonts/eb-garamond-latin-400-italic.woff2', 'fonts/eb-garamond-latin-600-normal.woff2',
  'fonts/eb-garamond-latin-600-italic.woff2', 'fonts/atkinson-hyperlegible-latin-400-normal.woff2',
  'fonts/atkinson-hyperlegible-latin-400-italic.woff2', 'fonts/atkinson-hyperlegible-latin-700-normal.woff2',
  'fonts/atkinson-hyperlegible-latin-700-italic.woff2',
];

self.addEventListener('install', e => {
  // a missing file shouldn't stop the rest being saved
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f => c.add(new Request(f, { cache: 'reload' })).catch(() => {})))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Two ways of answering, so the site opens fast on a slow phone and still shows changes straight away:
//  - the code, styles and pictures (versioned by CACHE above, saved whole when a new version installs): from the
//    saved copy at once, falling back to the network for anything not saved yet;
//  - the page itself and the rules (content/, which can change without a new version): from the network, but if
//    it hasn't answered within 2.5 seconds, from the saved copy, while the network answer still updates it.
const FRESH = url => url.pathname.endsWith('/') || url.pathname.endsWith('.html') || url.pathname.includes('/content/');
const save = (req, res) => { if (res && res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {}); } return res; };
const offline = req => caches.match(req, { ignoreSearch: true }).then(hit => hit || (req.mode === 'navigate' ? caches.match('index.html') : undefined))
  .then(hit => hit || new Response('Offline, and this file wasn’t saved yet.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }));

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (FRESH(url) || req.mode === 'navigate') {
    const net = fetch(req).then(res => save(req, res));
    e.respondWith(new Promise(resolve => {
      let done = false;
      const t = setTimeout(() => caches.match(req, { ignoreSearch: true }).then(hit => { if (hit && !done) { done = true; resolve(hit); } }), 2500);
      net.then(res => { if (!done) { done = true; clearTimeout(t); resolve(res); } })
        .catch(() => { if (!done) { done = true; clearTimeout(t); resolve(offline(req)); } });
    }));
    e.waitUntil(net.catch(() => {}));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(res => save(req, res)).catch(() => offline(req))));
});

// phone notifications (notify.js, supabase/functions/notify): show what the table sent, and open the site on a tap
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Player’s Handbook', {
    body: d.body || '', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: d.tag || undefined, renotify: d.tag === 'turn', data: { url: d.url || '' },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(self.registration.scope + (e.notification.data && e.notification.data.url || ''), self.location.href).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if (c.url.startsWith(self.registration.scope) && 'focus' in c) { c.navigate(url).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
