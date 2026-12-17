/* "Database out of date" (DM only). supabase/setup.sql ends each release with db_version(), the number of the
   release it belongs to. When the DM signs in, the site asks the database for that number; if it's older than the
   one the site was built for (NEED), or the function isn't there at all, a notice says to run the latest setup.sql.
   Players never see it: they can't run the file, and a half-set-up feature already tells them to ask the DM. */
window.HandbookDbVersion = function (H) {
  'use strict';
  const { el, Notes } = H;
  const NEED = 79;   // bump with every release that changes supabase/setup.sql (and its db_version() at the end)
  const sb = () => Notes && Notes.client && Notes.client();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const KEY = 'hb-dbv-later';
  let have = undefined, busy = false, box = null;

  function init() {
    if (Notes && Notes.onAuth) Notes.onAuth(() => { have = undefined; check(); });
    setTimeout(check, 3000);
  }
  async function check() {
    if (busy || !sb() || !admin()) { if (!admin()) hide(); return; }
    busy = true;
    let r; try { r = await sb().rpc('db_version'); } catch (e) { r = { error: e }; }
    busy = false;
    if (r.error) {
      // no such function: the database is from before v78 (or setup.sql has never run)
      have = /db_version|function|schema cache|not exist|404/i.test(String((r.error && r.error.message) || r.error)) ? 0 : undefined;
    } else have = Number(r.data) || 0;
    if (have !== undefined && have < NEED) show(); else hide();
  }
  function later() { try { sessionStorage.setItem(KEY, String(NEED)); } catch (e) { /* this visit only */ } hide(); }
  const putOff = () => { try { return sessionStorage.getItem(KEY) === String(NEED); } catch (e) { return false; } };
  function hide() { if (box) { box.remove(); box = null; } }
  function show() {
    if (putOff() || box) return;
    box = el('div', { class: 'dbv-notice', role: 'alert' },
      el('strong', {}, 'The database needs updating'),
      el('p', {}, have ? `It’s set up for release ${have}; the site is release ${NEED}. ` : 'It’s from before the site started keeping track. ',
        'Run the latest ', el('code', {}, 'supabase/setup.sql'), ' in the Supabase SQL editor, then reload. Until then, the newest pages may say they aren’t set up.'),
      el('div', { class: 'dbv-btns' },
        el('button', { type: 'button', class: 'btn small primary', onclick: () => { hide(); have = undefined; check(); } }, 'I’ve run it: check again'),
        el('button', { type: 'button', class: 'btn small', onclick: later }, 'Not now')));
    document.body.appendChild(box);
  }
  return { init, check, need: NEED, have: () => have };
};
