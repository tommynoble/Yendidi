import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';

// Fired by Database Webhooks (orders/UPDATE, cook_applications/UPDATE,
// meal_sessions/INSERT, messages/INSERT, event_reminders/INSERT) configured in the Supabase dashboard — this is why
// the payload shape is the generic { table, type, record, old_record } that
// Supabase webhooks send, rather than something custom per caller.
const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const NEARBY_RADIUS_KM = 15;

async function sendToUsers(userIds: string[], title: string, body: string, data: Record<string, unknown> = {}) {
    if (userIds.length === 0) return;

    const { data: tokens } = await supabase
        .from('push_tokens')
        .select('token')
        .in('user_id', userIds);

    const pushTokens = (tokens || []).map((t: { token: string }) => t.token);
    if (pushTokens.length === 0) {
        // Nobody to send to: say so in the function's Logs instead of failing silently.
        console.log(`push "${title}": no push token saved for user(s) ${userIds.join(', ')}`);
        return;
    }

    const messages = pushTokens.map((to: string) => ({ to, sound: 'default', title, body, data }));

    // Expo caps batches at 100 messages per request.
    for (let i = 0; i < messages.length; i += 100) {
        const res = await fetch(EXPO_PUSH_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(messages.slice(i, i + 100)),
        });
        // Expo answers with one ticket per message. A rejected one (bad token, missing Apple credentials, ...) shows up in the Logs.
        try {
            const json = await res.json();
            const tickets: any[] = Array.isArray(json?.data) ? json.data : json?.data ? [json.data] : [];
            tickets.forEach((t, k) => {
                if (t?.status === 'ok') console.log(`push "${title}": accepted by Expo (ticket ${t.id})`);
                else console.error(`push "${title}": Expo refused token ${String(messages[i + k]?.to).slice(0, 24)}...: ${t?.message || JSON.stringify(t)} ${t?.details?.error || ''}`);
            });
            if (!tickets.length) console.error(`push "${title}": unexpected Expo reply ${JSON.stringify(json).slice(0, 300)}`);
        } catch {
            console.error(`push "${title}": could not read Expo's reply (HTTP ${res.status})`);
        }
    }
}

// "Sat 15 Nov at 7:00 pm" for gatherings with a date. `shown` is the host's own day and time from their host day, read as if
// it were UTC and printed in UTC, so it comes out exactly as typed (3:00 PM in Arlington stays 3:00 PM for a guest in London).
// Older listings with no host day fall back to Ghana time.
function formatEvent(d: Date, shown: Date | null = null): string {
    return new Intl.DateTimeFormat('en-GB', {
        weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: shown ? 'UTC' : 'Africa/Accra',
    }).format(shown ?? d).replace(',', ' at');
}

// Within this long of the start (or after it), a ready table means come now. Same rule as lib/booking.ts in the app.
const COME_NOW_WITHIN_MS = 3 * 60 * 60 * 1000;

// Banner wording for an order changing status. Short title, then who and what. Dine-in wording (guests eat at the host's home),
// sentence case, no app name. A gathering with a date says "see you on..." until it is close. Keep in step with
// orderNotificationCopy in lib/notificationFeed.ts.
function orderCopy(status: string, host: string, dish: string, eventAt: Date | null, shownAt: Date | null = null): { title: string; body: string } | null {
    const later = !!eventAt && eventAt.getTime() - Date.now() > COME_NOW_WITHIN_MS;
    const when = eventAt ? formatEvent(eventAt, shownAt) : '';
    switch (status) {
        case 'Accepted':
            return eventAt
                ? { title: 'Booking confirmed', body: `${host} confirmed your spot for ${dish} on ${when}.` }
                : { title: 'Order accepted', body: `${host} accepted your order for ${dish}.` };
        case 'Cooking':
            return later
                ? { title: 'Your host is preparing', body: `${host} has started preparing for ${dish}. See you ${when}.` }
                : { title: 'Cooking has started', body: `${host} is preparing ${dish}.` };
        case 'Ready':
            return later
                ? { title: 'Everything is ready', body: `${host} has everything ready for ${dish}. See you ${when}.` }
                : { title: 'Your table is ready', body: `${host} has ${dish} ready for you. Head over when you can.` };
        case 'Completed': return { title: `How was ${dish}?`, body: `Thanks for dining with ${host}. Tap to rate your table.` };
        case 'Declined': return { title: 'Order declined', body: `${host} couldn't host your order for ${dish} this time.` };
        case 'Cancelled': return { title: 'Order cancelled', body: `Your order for ${dish} with ${host} was cancelled.` };
        default: return null;
    }
}

// A cancelled booking, by why it was cancelled. Keep in step with cancelledNotificationCopy in lib/notificationFeed.ts.
// A refund amount in the booking's own currency ("$40.00" for a US event). Same symbols as lib/countries.ts in the app.
function money(amount: number, currency: string | null): string {
    const code = (currency || 'GHS').toUpperCase();
    const symbol: Record<string, string> = { GHS: '₵', USD: '$', GBP: '£' };
    return `${symbol[code] ?? `${code} `}${amount.toFixed(2)}`;
}

function cancelCopy(reason: string | null, refundStatus: string | null, amount: number, host: string, dish: string, currency: string | null = null): { title: string; body: string } {
    const refund = refundStatus === 'pending' || refundStatus === 'processing' || refundStatus === 'sent'
        ? ` A full refund of ${money(amount, currency)} is on its way.`
        : refundStatus === 'not_needed' ? " You weren't charged." : '';
    if (reason === 'host_no_reply') return { title: 'Booking expired', body: `${host} didn't confirm your seat for ${dish} in time.${refund}` };
    if (reason === 'host_declined') return { title: 'Booking declined', body: `${host} couldn't host you for ${dish} this time.${refund}` };
    return { title: 'Booking cancelled', body: `Your booking for ${dish} with ${host} was cancelled.${refund}` };
}

// Host, dish and gathering time for the banner. Falls back to generic words so a lookup problem never stops the notification.
async function orderContext(orderId: string): Promise<{ host: string; dish: string; eventAt: Date | null; shownAt: Date | null }> {
    const fallback = { host: 'Your host', dish: 'your dish', eventAt: null as Date | null, shownAt: null as Date | null };
    try {
        const { data } = await supabase
            .from('orders')
            .select('profiles:cook_id (full_name, kitchen_name), order_items ( listings (title, order_deadline, cook_sessions (session_date, start_time)) )')
            .eq('id', orderId)
            .single();
        const first = (v: any) => (Array.isArray(v) ? v[0] : v);
        const host = first(data?.profiles);
        const items: any[] = Array.isArray(data?.order_items) ? data!.order_items : data?.order_items ? [data.order_items] : [];
        const listing = first(items[0]?.listings);
        const times = items
            .map((i) => new Date(first(i?.listings)?.order_deadline))
            .filter((d) => !isNaN(d.getTime()))
            .sort((a, b) => a.getTime() - b.getTime());
        // The host's own clock for the event (see formatEvent)
        const session = first(listing?.cook_sessions);
        const shown = session?.session_date && session?.start_time ? new Date(`${session.session_date}T${String(session.start_time).slice(0, 8)}Z`) : null;
        return {
            host: host?.kitchen_name || host?.full_name || fallback.host,
            dish: listing?.title || fallback.dish,
            eventAt: times[0] ?? null,
            shownAt: shown && !isNaN(shown.getTime()) ? shown : null,
        };
    } catch {
        return fallback;
    }
}

// The time alone, e.g. "3:00 pm", on the host's own clock when we have it (see formatEvent).
function formatTime(d: Date, shown: Date | null = null): string {
    return new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: shown ? 'UTC' : 'Africa/Accra' }).format(shown ?? d);
}

// What a reminder is about: the event's name, host, real start and the host's own clock for it.
async function listingContext(listingId: string): Promise<{ host: string; dish: string; eventAt: Date | null; shownAt: Date | null }> {
    const fallback = { host: 'Your host', dish: 'your event', eventAt: null as Date | null, shownAt: null as Date | null };
    try {
        const { data } = await supabase
            .from('listings')
            .select('title, order_deadline, profiles:cook_id (full_name, kitchen_name), cook_sessions (session_date, start_time)')
            .eq('id', listingId)
            .single();
        const first = (v: any) => (Array.isArray(v) ? v[0] : v);
        const host = first(data?.profiles);
        const session = first(data?.cook_sessions);
        const eventAt = data?.order_deadline ? new Date(data.order_deadline) : null;
        const shown = session?.session_date && session?.start_time ? new Date(`${session.session_date}T${String(session.start_time).slice(0, 8)}Z`) : null;
        return {
            host: host?.kitchen_name || host?.full_name || fallback.host,
            dish: data?.title || fallback.dish,
            eventAt: eventAt && !isNaN(eventAt.getTime()) ? eventAt : null,
            shownAt: shown && !isNaN(shown.getTime()) ? shown : null,
        };
    } catch {
        return fallback;
    }
}

// Reminders queued by queue_event_reminders() (supabase/migrations/20261218100000_event_reminders.sql).
async function sendReminder(r: { kind: string; user_id: string; listing_id: string; order_id: string | null }) {
    const { host, dish, eventAt, shownAt } = await listingContext(r.listing_id);
    if (!eventAt) return;
    const when = formatEvent(eventAt, shownAt);
    const time = formatTime(eventAt, shownAt);
    if (r.kind === 'guest_24h') {
        await sendToUsers([r.user_id], `Coming up: ${dish}`, `${host} is expecting you on ${when}. Your pass and directions are in the app.`, { openOrder: r.order_id });
    } else if (r.kind === 'guest_3h') {
        await sendToUsers([r.user_id], `Doors open at ${time}`, `${dish} with ${host}. Tap for your pass and directions.`, { openOrder: r.order_id });
    } else if (r.kind === 'host_24h' || r.kind === 'host_3h') {
        // Seats on confirmed bookings for this event
        const { data: items } = await supabase
            .from('order_items')
            .select('quantity, orders!inner(status)')
            .eq('listing_id', r.listing_id)
            .in('orders.status', ['Accepted', 'Cooking', 'Ready']);
        const seats = (items || []).reduce((n: number, i: { quantity: number | null }) => n + (i.quantity || 1), 0);
        if (seats === 0) return;
        const guests = `${seats} ${seats === 1 ? 'guest' : 'guests'}`;
        if (r.kind === 'host_24h') {
            await sendToUsers([r.user_id], `Coming up: ${dish}`, `${guests} booked for ${when}. Check their notes and allergies in Bookings.`, { openHostBookings: true });
        } else {
            await sendToUsers([r.user_id], `Guests arrive at ${time}`, `${guests} booked for ${dish}. Have a great event!`, { openHostBookings: true });
        }
    }
}

const toRad = (deg: number) => (deg * Math.PI) / 180;
const haversineKm = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders });
    }

    const secret = Deno.env.get('PUSH_WEBHOOK_SECRET');
    if (secret && req.headers.get('x-webhook-secret') !== secret) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: corsHeaders });
    }

    try {
        const payload = await req.json();
        const { table, type, record, old_record } = payload;

        // A booking now completes by itself after the dinner; a guest the host marked as a no-show isn't asked how it was.
        if (table === 'orders' && type === 'UPDATE' && record.status !== old_record?.status && !(record.status === 'Completed' && record.no_show)) {
            const { host, dish, eventAt, shownAt } = await orderContext(record.id);
            const copy = record.status === 'Cancelled'
                ? cancelCopy(record.cancellation_reason, record.refund_status, Number(record.refund_amount ?? record.total ?? 0), host, dish, record.currency ?? null)
                : orderCopy(record.status, host, dish, eventAt, shownAt);
            if (copy) {
                await sendToUsers([record.user_id], copy.title, copy.body, { orderId: record.id });
            }
            // The host let a request run out: a gentle nudge, so it doesn't happen again
            if (record.status === 'Cancelled' && record.cancellation_reason === 'host_no_reply' && record.cook_id) {
                await sendToUsers(
                    [record.cook_id],
                    'A booking request expired',
                    `A booking for ${dish} expired because it wasn't accepted in time. The guest has been refunded and the seats are back on sale.`,
                    { orderId: record.id }
                );
            }
        }

        // A guest has booked: tell the host straight away, so they can accept it.
        if (table === 'orders' && type === 'INSERT' && record.cook_id) {
            const { dish, eventAt, shownAt } = await orderContext(record.id);
            const { data: guest } = await supabase.from('profiles').select('full_name').eq('id', record.user_id).single();
            const { data: items } = await supabase.from('order_items').select('quantity').eq('order_id', record.id);
            const seats = (items || []).reduce((n: number, i: { quantity: number | null }) => n + (i.quantity || 1), 0) || 1;
            const guestName = String(guest?.full_name || 'A guest').trim().split(/\s+/)[0];
            await sendToUsers(
                [record.cook_id],
                'New booking',
                `${guestName} booked ${seats} ${seats === 1 ? 'seat' : 'seats'} for ${dish}${eventAt ? ` on ${formatEvent(eventAt, shownAt)}` : ''}.`,
                { orderId: record.id }
            );
        }

        // An event reminder is due (24 hours or 3 hours before)
        if (table === 'event_reminders' && type === 'INSERT') {
            await sendReminder(record);
        }

        if (
            table === 'cook_applications' &&
            type === 'UPDATE' &&
            record.status !== old_record?.status &&
            (record.status === 'approved' || record.status === 'rejected')
        ) {
            const approved = record.status === 'approved';
            await sendToUsers(
                [record.user_id],
                approved ? "You're approved! 🎉" : 'Application update',
                approved
                    ? 'Your cook application was approved — switch to Kitchen Mode to get started.'
                    : (record.rejection_reason || 'Your cook application needs a few changes.'),
                { screen: 'profile' }
            );
        }

        if (table === 'messages' && type === 'INSERT') {
            const { data: conv } = await supabase
                .from('conversations')
                .select('id, guest_id, cook_id')
                .eq('id', record.conversation_id)
                .single();

            if (conv) {
                const recipientId = record.sender_id === conv.guest_id ? conv.cook_id : conv.guest_id;
                const { data: sender } = await supabase
                    .from('profiles')
                    .select('full_name, kitchen_name')
                    .eq('id', record.sender_id)
                    .single();
                // record.body was already stripped of phone numbers / emails / links by the database trigger.
                const senderName = (record.sender_id === conv.cook_id && sender?.kitchen_name) || sender?.full_name || 'New message';
                await sendToUsers([recipientId], senderName, String(record.body).slice(0, 140), { conversationId: conv.id });
            }
        }

        if (table === 'meal_sessions' && type === 'INSERT') {
            const { data: listing } = await supabase
                .from('listings')
                .select('title, cook_id, latitude, longitude')
                .eq('id', record.listing_id)
                .single();

            if (listing?.latitude != null && listing?.longitude != null) {
                // Rough bounding box first (cheap, index-friendly), then a real
                // Haversine check so a 1-degree box doesn't notify half a region.
                const latDelta = NEARBY_RADIUS_KM / 111;
                const lngDelta = NEARBY_RADIUS_KM / (111 * Math.cos(toRad(listing.latitude)));

                const { data: nearby } = await supabase
                    .from('profiles')
                    .select('id, latitude, longitude')
                    .neq('id', listing.cook_id)
                    .not('latitude', 'is', null)
                    .not('longitude', 'is', null)
                    .gte('latitude', listing.latitude - latDelta)
                    .lte('latitude', listing.latitude + latDelta)
                    .gte('longitude', listing.longitude - lngDelta)
                    .lte('longitude', listing.longitude + lngDelta);

                const userIds = (nearby || [])
                    .filter((p: { latitude: number; longitude: number }) =>
                        haversineKm(listing.latitude, listing.longitude, p.latitude, p.longitude) <= NEARBY_RADIUS_KM
                    )
                    .map((p: { id: string }) => p.id);

                if (userIds.length > 0) {
                    await sendToUsers(
                        userIds,
                        'New meal session near you 🍲',
                        `${listing.title} just opened — grab a spot before it fills up.`,
                        { sessionId: record.id }
                    );
                }
            }
        }

        return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
    } catch (err) {
        return new Response(
            JSON.stringify({ error: err instanceof Error ? err.message : 'Unexpected error' }),
            { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
    }
});
