/* Recipes that must be found (under Crafting). Some recipes start hidden (content/items.json, hiddenRecipes): a
   character can make one only once they know it. The DM teaches a recipe (from a teacher, a book, a scroll, taking one
   apart…); a player learns one from a recipe book or scroll in the pack, or by taking the item apart, which uses it up
   (recipe_teach, recipe_forget, recipe_learn in setup.sql; table character_recipes). Anyone can still commission a
   hidden item: the estimate is the same. Downtime's Craft only offers a character the recipes they know. */
window.HandbookRecipes = function (H) {
  'use strict';
  const { el } = H;
  const Notes = H.Notes;
  const render = () => H.render && H.render();
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e || 'Something went wrong'));
  const missing = e => /does not exist|schema cache|could not find the function/i.test(String((e && e.message) || e));
  const SETUP = 'Run the latest supabase/setup.sql to switch on recipes that must be found.';
  const HOW = [['teacher', 'From a teacher'], ['book', 'From a recipe book'], ['scroll', 'From a scroll'], ['apart', 'By taking one apart'], ['taught', 'Other']];
  const HOW_TEXT = { teacher: 'from a teacher', book: 'from a recipe book', scroll: 'from a scroll', apart: 'by taking one apart', taught: 'taught by the DM', other: 'taught by the DM' };

  const D = () => (H.data ? H.data() : null);
  const hiddenSet = () => new Set(((D() || {}).hiddenRecipes) || []);
  const hidden = id => hiddenSet().has(id);

  let chars = null, known = null, loading = false, loadErr = '', msg = '', ok = false, busy = false;
  const sel = { ch: '', teach: '', how: 'teacher' };
  if (Notes && Notes.onAuth) Notes.onAuth(() => { chars = null; known = null; });

  async function load() {
    if (loading || !sb() || !user()) return;
    loading = true; loadErr = '';
    try {
      let q = sb().from('characters').select('id, name, campaign_id, owner_id, data').order('name', { ascending: true });
      if (!admin()) q = q.eq('owner_id', user().id);
      const r = await q;
      if (r.error) throw r.error;
      chars = (r.data || []).filter(c => c.campaign_id);
      if (!chars.some(c => c.id === sel.ch)) sel.ch = chars[0] ? chars[0].id : '';
      const ids = chars.map(c => c.id);
      known = new Map(ids.map(id => [id, new Map()]));
      if (ids.length) {
        const k = await sb().from('character_recipes').select('*').in('character_id', ids);
        if (k.error) throw k.error;
        for (const x of k.data || []) if (known.has(x.character_id)) known.get(x.character_id).set(x.item_id, x.how);
      }
    } catch (e) { loadErr = missing(e) ? SETUP : friendly(e); chars = chars || []; known = known || new Map(); }
    loading = false;
    render();
  }
  const ensure = () => { if (user() && sb() && chars === null && !loading) load(); };

  // does this character know how to make this item? (null while loading)
  function knows(ch, item) {
    if (!hidden(item)) return true;
    ensure();
    if (!known) return null;
    const m = known.get(ch);
    if (m) return m.has(item);
    // a character this page didn't load (someone else's, for the DM): ask once
    if (sb() && ch && !asked.has(ch)) {
      asked.add(ch);
      sb().from('character_recipes').select('item_id, how').eq('character_id', ch).then(r => { if (!r.error) { known.set(ch, new Map((r.data || []).map(x => [x.item_id, x.how]))); render(); } });
    }
    return null;
  }
  const asked = new Set();

  async function call(fn, okText) {
    if (busy) return;
    busy = true; msg = ''; render();
    let r;
    try { r = await fn(); } catch (e) { r = { error: e }; }
    busy = false;
    if (r && r.error) { msg = missing(r.error) ? SETUP : friendly(r.error); ok = false; render(); return false; }
    msg = okText; ok = true;
    chars = null; await load();
    return true;
  }

  const nameOf = id => { const it = D() && D().byId.get(id); return it ? it.name : id; };
  // a pack entry that teaches a hidden recipe: "Recipe: Full plate", "Recipe book: Musket", "Scroll of the spell orb recipe"…
  function teaches(entry) {
    const n = String(entry.name || '').toLowerCase();
    if (!/recipe|scroll|book|plans|schematic/.test(n)) return null;
    let best = null;
    for (const id of hiddenSet()) { const nm = nameOf(id).toLowerCase(); if (nm && n.includes(nm) && (!best || nm.length > nameOf(best).length)) best = id; }
    return best ? { item: best, how: /scroll/.test(n) ? 'scroll' : 'book' } : null;
  }
  const isThe = (entry, id) => String(entry.name || '').trim().toLowerCase() === nameOf(id).toLowerCase();

  // the notice on the estimate, and the recipes box under it
  function box(item) {
    const data = D();
    if (!data || !(data.hiddenRecipes || []).length) return null;
    ensure();
    const hid = hidden(item);
    const mineKnow = hid && chars ? chars.filter(c => known && known.get(c.id) && known.get(c.id).has(item)) : [];
    const ch = chars ? chars.find(c => c.id === sel.ch) : null;
    const kn = ch && known ? known.get(ch.id) || new Map() : new Map();
    const pack = ch ? ((ch.data && ch.data.items) || []).filter(e => e && e.id) : [];
    const learnable = [];
    for (const e of pack) {
      const t = teaches(e);
      if (t && !kn.has(t.item)) learnable.push({ e, item: t.item, how: t.how });
      else for (const id of hiddenSet()) if (isThe(e, id) && !kn.has(id)) learnable.push({ e, item: id, how: 'apart' });
    }
    const dm = admin();
    const hidList = [...hiddenSet()].filter(id => data.byId.get(id));
    return el('section', { class: 'rc', 'aria-labelledby': 'rc-h' },
      el('h2', { class: 'en-h', id: 'rc-h' }, 'Recipes to be found'),
      data.hiddenDraft && dm ? el('p', { class: 'notice' }, el('strong', {}, 'Draft: '), 'which recipes are hidden is waiting for your sign-off (content/items.json, hiddenRecipes).') : null,
      hid ? el('p', { class: 'notice rc-lock' }, `The ${nameOf(item).toLowerCase()} recipe has to be found. `,
        !user() ? 'Sign in to see who in your party knows it. ' : mineKnow.length ? `${mineKnow.map(c => c.name).join(', ')} ${mineKnow.length === 1 ? 'knows' : 'know'} it. ` : (chars ? `${dm ? 'No one' : 'None of your characters'} knows it yet. ` : ''),
        'Anyone can still commission one: the estimate above is the same.') : null,
      el('p', { class: 'd-note' }, `${hidList.length} recipes start hidden: ${hidList.map(nameOf).join(', ')}. Learn one from a teacher in downtime, a recipe book or scroll, or by taking one apart (that uses the item up).`),
      loadErr ? el('p', { class: 'en-msg bad' }, loadErr) : null,
      msg ? el('p', { class: 'en-msg ' + (ok ? 'ok' : 'bad'), role: 'status' }, msg) : null,
      !user() ? null : chars === null ? el('p', { class: 'bs-fine' }, 'Opening your characters…') : !chars.length ? el('p', { class: 'bs-fine' }, 'Put a character in a campaign to keep their recipes.') : el('div', { class: 'rc-body' },
        el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Character'),
          el('select', { class: 'select', onchange: x => { sel.ch = x.target.value; msg = ''; render(); } }, ...chars.map(c => el('option', { value: c.id, selected: c.id === sel.ch }, c.name)))),
        el('h3', { class: 'cf-h' }, 'Recipes they know'),
        kn.size ? el('ul', { class: 'rc-list' }, ...[...kn].map(([id, how]) => el('li', {}, el('strong', {}, nameOf(id)), ` (${HOW_TEXT[how] || 'learned'})`,
          dm ? el('button', { class: 'mini', disabled: busy, onclick: () => { if (confirm(`Take the ${nameOf(id)} recipe away from ${ch.name}?`)) call(() => sb().rpc('recipe_forget', { ch: ch.id, item: id }), `${ch.name} no longer knows ${nameOf(id)}.`); } }, 'Forget') : null)))
          : el('p', { class: 'bs-fine' }, 'None of the hidden ones yet.'),
        learnable.length ? el('div', {}, el('h3', { class: 'cf-h' }, 'Learn from the pack'),
          el('ul', { class: 'rc-list' }, ...learnable.map(L => el('li', {},
            L.how === 'apart' ? `${L.e.name}: take it apart to learn how it’s made. ` : `${L.e.name}: read it to learn the ${nameOf(L.item)} recipe. `,
            el('button', { class: 'btn small', disabled: busy, onclick: () => {
              if (L.how === 'apart' && !confirm(`Take the ${L.e.name} apart? It’s gone for good, and ${ch.name} learns the recipe.`)) return;
              call(() => sb().rpc('recipe_learn', { ch: ch.id, entry: L.e.id, item: L.item, how_k: L.how }), `${ch.name} learned the ${nameOf(L.item)} recipe.`);
            } }, L.how === 'apart' ? 'Take it apart' : L.how === 'scroll' ? 'Read the scroll' : 'Read the book'))))) : null,
        dm ? el('div', { class: 'rc-teach' }, el('h3', { class: 'cf-h' }, 'Teach a recipe'),
          el('div', { class: 'hd-row' },
            el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'Recipe'), el('select', { class: 'select', onchange: x => { sel.teach = x.target.value; } },
              el('option', { value: '' }, 'Choose…'), ...hidList.filter(id => !kn.has(id)).map(id => el('option', { value: id, selected: id === sel.teach }, nameOf(id))))),
            el('label', { class: 'tb-f' }, el('span', { class: 'k' }, 'How'), el('select', { class: 'select', onchange: x => { sel.how = x.target.value; } }, ...HOW.map(([k, t]) => el('option', { value: k, selected: k === sel.how }, t)))),
            el('button', { class: 'btn small primary', disabled: busy, onclick: () => {
              if (!sel.teach) { msg = 'Choose the recipe.'; ok = false; render(); return; }
              const it = sel.teach; sel.teach = '';
              call(() => sb().rpc('recipe_teach', { ch: ch.id, item: it, how_k: sel.how }), `${ch.name} knows the ${nameOf(it)} recipe now.`);
            } }, 'Teach it'))) : null));
  }

  return { box, hidden, knows, load };
};
