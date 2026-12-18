// Supabase Edge Function: send-push
// Sends a phone/desktop push notification whenever a row is inserted into
// public.notifications, so people get alerts even when TaskMaster is closed.
//
// Setup (once) — see README.md "Phone notifications":
//   npx web-push generate-vapid-keys
//   supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com
//   supabase functions deploy send-push --no-verify-jwt
//   Dashboard → Database → Webhooks → new webhook on public.notifications (INSERT)
//     → type "Supabase Edge Functions" → send-push
//   Paste the PUBLIC key into WEB_PUSH_PUBLIC_KEY in assets/js/notifications.js
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@example.com',
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!,
);

Deno.serve(async (req) => {
  try {
    const body = await req.json();
    // Database webhook payload: { type: 'INSERT', table: 'notifications', record: {...} }
    const n = body.record ?? body;
    if (!n?.receiver_id) return new Response('no receiver', { status: 200 });

    const [{ data: subs }, { count }] = await Promise.all([
      supabase.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', n.receiver_id),
      supabase.from('notifications').select('notification_id', { count: 'exact', head: true }).eq('receiver_id', n.receiver_id).eq('is_read', false),
    ]);
    if (!subs?.length) return new Response('no subscriptions', { status: 200 });

    const payload = JSON.stringify({
      title: n.title || 'TaskMaster',
      body: n.message || '',
      link: n.link || '',
      tag: n.notification_id,
      unread: count ?? undefined,
    });

    const results = await Promise.allSettled(subs.map((s) =>
      webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 24, urgency: 'high' })));

    // Remove subscriptions the browser has thrown away (app uninstalled, permission revoked).
    const dead = subs.filter((_, i) => {
      const r = results[i];
      return r.status === 'rejected' && [404, 410].includes((r.reason as { statusCode?: number })?.statusCode ?? 0);
    }).map((s) => s.id);
    if (dead.length) await supabase.from('push_subscriptions').delete().in('id', dead);

    const sent = results.filter((r) => r.status === 'fulfilled').length;
    return new Response(JSON.stringify({ sent, removed: dead.length }), { headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    console.error(e);
    return new Response(String(e), { status: 500 });
  }
});
