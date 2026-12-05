// Phone notifications for the Player's Handbook (Supabase Edge Function "notify").
// The database calls this (public.notify in setup.sql) with { users, kind, title, body, url } and the shared secret;
// it sends a web push to each of those people's devices that has that kind of notification switched on, and forgets
// devices that have gone away. Set these secrets first (see the README, "Phone notifications"):
//   VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUBJECT (mailto:you@example.com), NOTIFY_SECRET
// Deploy with:  supabase functions deploy notify --no-verify-jwt
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) ?? '';
webpush.setVapidDetails(env('VAPID_SUBJECT') || 'mailto:dm@example.com', env('VAPID_PUBLIC'), env('VAPID_PRIVATE'));
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });
  if (!env('NOTIFY_SECRET') || req.headers.get('x-notify-secret') !== env('NOTIFY_SECRET')) return new Response('Not allowed', { status: 401 });
  let msg: { users?: string[]; kind?: string; title?: string; body?: string; url?: string };
  try { msg = await req.json(); } catch { return new Response('Bad JSON', { status: 400 }); }
  const users = Array.isArray(msg.users) ? msg.users.filter((u) => typeof u === 'string').slice(0, 200) : [];
  if (!users.length) return Response.json({ sent: 0 });
  const { data: subs, error } = await db.from('push_subs').select('id, endpoint, p256dh, auth, prefs').in('user_id', users);
  if (error) return new Response(error.message, { status: 500 });
  const kind = String(msg.kind || '');
  const payload = JSON.stringify({ title: String(msg.title || 'Player’s Handbook').slice(0, 80), body: String(msg.body || '').slice(0, 200), url: String(msg.url || ''), tag: kind });
  let sent = 0;
  const gone: string[] = [];
  await Promise.all((subs || []).map(async (s) => {
    if (s.prefs && s.prefs[kind] === false) return;   // this device turned that kind off
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: kind === 'turn' ? 300 : 86400, urgency: kind === 'turn' ? 'high' : 'normal' });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) gone.push(s.id);
    }
  }));
  if (gone.length) await db.from('push_subs').delete().in('id', gone);
  return Response.json({ sent, removed: gone.length });
});
