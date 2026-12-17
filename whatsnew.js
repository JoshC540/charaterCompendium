/* What changed for you. After a rules update, each player sees on their home page only the patch-note lines that touch
   their own characters: a line counts when it names the character's race, a class or subclass they have, a feat,
   spell, soft skill or item on their sheet. What they've already seen is kept on this device (per account), so the
   card goes once they press Got it, and comes back with the next update that touches them. The first time, only the
   newest update counts. */
window.HandbookWhatsNew = function (H) {
  'use strict';
  const { el, DB, Notes, Creator, go } = H;
  const user = () => Notes && Notes.user && Notes.user();
  const key = () => 'hb-wn-seen:' + ((user() || {}).id || '');
  const lsGet = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* this visit only */ } };
  const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const plain = s => String(s || '').replace(/\*\*|__|`|\[([^\]]*)\]\([^)]*\)/g, (m, t) => t || '').replace(/\s+/g, ' ').trim();

  // the updates since the last one seen (newest first); the newest alone when nothing is remembered
  function fresh() {
    const all = ((DB.docs && DB.docs.patch) || []).filter(x => x.name !== x.chapter);
    if (!all.length) return [];
    const seen = lsGet(key());
    if (!seen) return all.slice(0, 1);
    const k = all.findIndex(x => x.id === seen);
    return k < 0 ? all.slice(0, 1) : all.slice(0, k);
  }
  // a patch entry's lines: { thing, text }
  const linesOf = item => String(item.body || '').split('\n').filter(l => /^\s*-\s/.test(l)).map(l => {
    const m = l.match(/^\s*-\s*\*\*(.+?):?\*\*:?\s*(.*)$/);
    return m ? { thing: plain(m[1]).replace(/:$/, ''), text: plain(m[2]) } : { thing: '', text: plain(l.replace(/^\s*-\s*/, '')) };
  });
  const memo = new Map();   // character id + updated → names
  function namesFor(r) {
    const k = r.id + '|' + (r.updated_at || '');
    if (!memo.has(k)) memo.set(k, Creator && Creator.namesOf ? Creator.namesOf(r.data) : []);
    return memo.get(k);
  }
  // { item, line, who: [character names], hits: [names matched] } for the player's characters
  function matches() {
    if (!user() || !Creator || !Creator.mine) return null;
    const mine = Creator.mine();
    if (mine === null) return null;
    if (!mine.length) return [];
    const ups = fresh();
    if (!ups.length) return [];
    const chars = mine.slice(0, 12).map(r => ({ name: r.name || 'Your character', res: namesFor(r).map(n => [n, new RegExp(`(^|[^A-Za-z])${esc(n)}($|[^A-Za-z])`, 'i')]) }));
    const out = [];
    for (const item of ups) for (const line of linesOf(item)) {
      const hay = line.thing + ' ' + line.text;
      const who = [], hits = new Set();
      for (const ch of chars) { let hit = false; for (const [n, re] of ch.res) if (re.test(hay)) { hit = true; hits.add(n); } if (hit) who.push(ch.name); }
      if (who.length) out.push({ item, line, who, hits: [...hits] });
    }
    return out;
  }
  function gotIt() { const all = ((DB.docs && DB.docs.patch) || []).filter(x => x.name !== x.chapter); if (all[0]) lsSet(key(), all[0].id); H.render(); }

  // the home page card (null when nothing touches the player's characters)
  function card() {
    const M = matches();
    if (!M || !M.length) return null;
    const ups = [...new Set(M.map(m => m.item))];
    return el('section', { class: 'yt-line wn', 'aria-label': 'What changed for you' },
      el('span', { class: 'k' }, 'What changed for you'),
      el('div', { class: 'v' },
        el('p', { class: 'wn-lead' }, `${M.length} change${M.length === 1 ? '' : 's'} in ${ups.length === 1 ? 'the ' + ups[0].name + ' update' : ups.length + ' updates'} touch${M.length === 1 ? 'es' : ''} your character${new Set(M.flatMap(m => m.who)).size === 1 ? '' : 's'}:`),
        el('ul', { class: 'wn-list' }, ...M.slice(0, 8).map(m => el('li', {},
          m.line.thing ? el('strong', {}, m.line.thing + ': ') : null, m.line.text,
          el('span', { class: 'bs-fine' }, ` · ${m.who.join(', ')} (${m.hits.slice(0, 3).join(', ')})`)))),
        M.length > 8 ? el('p', { class: 'bs-fine' }, `And ${M.length - 8} more in the patch notes.`) : null,
        el('div', { class: 'wn-btns' },
          el('button', { type: 'button', class: 'mini', onclick: () => go({ tab: 'patch', sel: ups[0].id, q: '' }, true) }, 'Read the patch notes'),
          el('button', { type: 'button', class: 'mini primary', onclick: gotIt }, 'Got it'))));
  }
  return { card, matches, linesOf };
};
