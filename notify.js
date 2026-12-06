/* Phone notifications (web push), in Settings. Each device turns them on for itself and picks what it hears about:
   handouts, the next session, money requests and your turn in a fight. The subscription is saved in push_subs; the
   database sends through the "notify" Edge Function (supabase/functions/notify) when something happens.
   The DM sets it up once: the public VAPID key (app_config), and the function's address and secret (push_setup). */
window.HandbookNotify = function (H) {
  'use strict';
  const { el, Notes } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const user = () => Notes && Notes.user && Notes.user();
  const admin = () => !!(Notes && Notes.isAdmin && Notes.isAdmin());
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const missing = e => /does not exist|schema cache|relation .* not|could not find the function/i.test(String((e && e.message) || e || ''));
  const SETUP = 'Run the latest supabase/setup.sql in the Supabase SQL editor, then reload.';
  const KINDS = [['handout', 'Handouts the DM shows you'], ['session', 'Dates for the next session'], ['money', 'Money requests and answers'], ['turn', 'Your turn in a fight'], ['downtime', 'Downtime: a break opens, or a plan comes back']];
  const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const iosNotInstalled = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) && !navigator.standalone;

  const S = { loaded: false, busy: false, key: '', ready: false, sub: null, row: null, msg: '', err: '', dm: { key: '', url: '', secret: '' } };
  let redraw = () => {};
  const keyBytes = b64 => { const p = '='.repeat((4 - b64.length % 4) % 4), s = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, c => c.charCodeAt(0)); };
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  async function load() {
    if (S.busy || !sb() || !user()) return;
    S.busy = true;
    try {
      const [k, r] = await Promise.all([sb().from('app_config').select('value').eq('key', 'vapid_public').maybeSingle(), sb().rpc('push_ready')]);
      if (k.error || r.error) { const e = k.error || r.error; S.err = missing(e) ? SETUP : friendly(e); }
      else { S.err = ''; S.key = (k.data && k.data.value) || ''; S.ready = !!r.data; }
      if (supported()) {
        const reg = await navigator.serviceWorker.getRegistration();
        S.sub = reg ? await reg.pushManager.getSubscription() : null;
        if (S.sub) { const q = await sb().from('push_subs').select('id, prefs').eq('endpoint', S.sub.endpoint).maybeSingle(); S.row = q.data || null; }
      }
    } catch (e) { S.err = friendly(e); }
    S.busy = false; S.loaded = true; redraw();
  }
  async function turnOn() {
    if (!S.key) return 'Your DM hasn’t set up notifications yet.';
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return 'Notifications are blocked for this site. Allow them in your browser’s site settings, then try again.';
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(S.key) });
    const prefs = (S.row && S.row.prefs) || {};
    const r = await sb().from('push_subs').upsert({ user_id: user().id, endpoint: sub.endpoint, p256dh: b64(sub.getKey('p256dh')), auth: b64(sub.getKey('auth')), prefs, device: (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || null }, { onConflict: 'endpoint' }).select('id, prefs').single();
    if (r.error) return missing(r.error) ? SETUP : friendly(r.error);
    S.sub = sub; S.row = r.data;
    return 'Notifications are on for this device.';
  }
  async function turnOff() {
    if (S.sub) { const ep = S.sub.endpoint; try { await S.sub.unsubscribe(); } catch (e) { /* already gone */ } await sb().from('push_subs').delete().eq('endpoint', ep); }
    S.sub = null; S.row = null;
    return 'Notifications are off for this device.';
  }
  async function setPref(kind, on) {
    if (!S.row) return '';
    const prefs = { ...(S.row.prefs || {}), [kind]: on };
    const r = await sb().from('push_subs').update({ prefs }).eq('id', S.row.id);
    if (r.error) return friendly(r.error);
    S.row.prefs = prefs; return 'Saved.';
  }
  async function dmSave() {
    const D = S.dm;
    if (D.key.trim()) { const r = await sb().from('app_config').upsert({ key: 'vapid_public', value: D.key.trim() }); if (r.error) return missing(r.error) ? SETUP : friendly(r.error); S.key = D.key.trim(); }
    if (D.url.trim() || D.secret.trim()) {
      if (D.secret.trim() && D.secret.trim().length < 16) return 'Make the secret at least 16 characters.';
      const r = await sb().rpc('push_setup', { fn_url: D.url.trim() || defaultUrl(), fn_secret: D.secret.trim() || null });
      if (r.error) return missing(r.error) ? SETUP : friendly(r.error);
    }
    S.dm = { key: '', url: '', secret: '' };
    await load();
    return S.ready && S.key ? 'Saved. Notifications are ready for everyone.' : 'Saved.';
  }
  const defaultUrl = () => (Notes && Notes.url ? Notes.url.replace(/\/$/, '') : 'https://YOUR-PROJECT.supabase.co') + '/functions/v1/notify';

  // the Notifications part of the Settings page
  function section(opts) {
    redraw = (opts && opts.redraw) || redraw;
    if (!user()) return [el('h2', { class: 'section-head' }, 'Notifications'), el('p', { class: 'd-note' }, 'Sign in to get handouts, session dates and your turn on your phone.')];
    if (!S.loaded) load();
    const run = async fn => { S.msg = 'Working…'; redraw(); try { S.msg = (await fn()) || ''; } catch (e) { S.msg = friendly(e); } redraw(); };
    const kids = [el('h2', { class: 'section-head' }, 'Notifications')];
    const on = !!(S.sub && S.row);
    if (!supported()) kids.push(el('p', { class: 'd-note' }, 'This browser can’t show notifications from a website.'));
    else if (iosNotInstalled()) kids.push(el('p', { class: 'd-note' }, 'On an iPhone or iPad, add the handbook to your Home Screen first (Share → Add to Home Screen), open it from there, then come back here.'));
    else if (S.err) kids.push(el('p', { class: 'd-note' }, S.err));
    else if (!S.loaded) kids.push(el('p', { class: 'd-note' }, 'Checking this device…'));
    else if (!S.key || !S.ready) kids.push(el('p', { class: 'd-note' }, admin() ? 'Not set up yet. Follow “Set up notifications” below.' : 'Your DM hasn’t set up notifications yet.'));
    else kids.push(el('div', { class: 'set-group' },
      el('div', { class: 'set-row nf-row' },
        el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: on, onchange: e => run(e.target.checked ? turnOn : turnOff) }), 'Notifications on this device'),
        el('span', { class: 'help' }, 'Each phone or computer turns them on for itself.')),
      on ? el('fieldset', { class: 'set-row' }, el('legend', {}, 'Tell me about'),
        ...KINDS.map(([k, t]) => el('label', { class: 'toggle' }, el('input', { type: 'checkbox', checked: !(S.row.prefs && S.row.prefs[k] === false), onchange: e => run(() => setPref(k, e.target.checked)) }), t))) : null,
      on ? el('div', {}, el('button', { class: 'mini', onclick: () => run(async () => { const r = await sb().rpc('notify_test'); return r.error ? friendly(r.error) : r.data ? 'Sent. It should arrive in a few seconds.' : 'Notifications aren’t set up on the server yet.'; }) }, 'Send me a test')) : null));
    if (admin()) kids.push(el('details', { class: 'nf-setup', open: S.setupOpen || null, ontoggle: e => { S.setupOpen = e.currentTarget.open; } }, el('summary', {}, 'Set up notifications (DM, once)'),
      el('ol', { class: 'nf-steps' },
        el('li', {}, 'Make a pair of keys: run ', el('code', {}, 'npx web-push generate-vapid-keys'), ' on your laptop.'),
        el('li', {}, 'In Supabase, Edge Functions → Secrets, add VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUBJECT (mailto: and your email) and NOTIFY_SECRET (any long random text).'),
        el('li', {}, 'Deploy the function in ', el('code', {}, 'supabase/functions/notify'), ': ', el('code', {}, 'supabase functions deploy notify --no-verify-jwt'), ' (or paste it into a new function called notify in the dashboard, with Verify JWT off).'),
        el('li', {}, 'In Database → Extensions, turn on pg_net.'),
        el('li', {}, 'Paste the public key and the secret here and save.')),
      el('div', { class: 'nf-form' },
        el('label', { class: 'bm-lab col' }, 'Public key (VAPID_PUBLIC)', el('input', { type: 'text', value: S.dm.key, placeholder: S.key ? 'Saved. Paste a new one to change it.' : 'BJ…', oninput: e => { S.dm.key = e.target.value; } })),
        el('label', { class: 'bm-lab col' }, 'Function address', el('input', { type: 'url', value: S.dm.url, placeholder: defaultUrl(), oninput: e => { S.dm.url = e.target.value; } })),
        el('label', { class: 'bm-lab col' }, 'Secret (NOTIFY_SECRET)', el('input', { type: 'password', value: S.dm.secret, autocomplete: 'off', placeholder: S.ready ? 'Saved. Paste a new one to change it.' : 'At least 16 characters', oninput: e => { S.dm.secret = e.target.value; } })),
        el('button', { class: 'btn small', onclick: () => run(dmSave) }, 'Save')),
      el('p', { class: 'bs-fine' }, S.key && S.ready ? 'Set up. Players can turn notifications on here.' : 'Not set up yet.')));
    if (S.msg) kids.push(el('p', { class: 'set-status', role: 'status' }, S.msg));
    return kids;
  }
  return { section };
};
