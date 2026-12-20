import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { sendEmail, guestReminderEmail, bookingConfirmedEmail, hostReminderEmail, hostNewBookingEmail, newMessageEmail, type GuestEventEmail, type HostGuest } from '../_shared/emails.ts';
import { claimMessageEmail } from '../_shared/throttle.ts';

// Fired by Database Webhooks (orders/UPDATE, cook_applications/UPDATE,
// meal_sessions/INSERT, messages/INSERT, event_reminders/INSERT, promo_pushes/INSERT) configured in the Supabase dashboard — this is why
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
        if (r.order_id) await emailGuest(r.user_id, r.order_id, 'reminder');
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
            await emailHostReminder(r.user_id, r.listing_id);
        } else {
            await sendToUsers([r.user_id], `Guests arrive at ${time}`, `${guests} booked for ${dish}. Have a great event!`, { openHostBookings: true });
        }
    }
}

// "Almost full" and "New near you" (supabase/migrations/20261218120000_promo_pushes.sql). The job already checked the
// opt-in, quiet hours and the weekly cap; this only writes and sends them.
async function sendPromo(r: { kind: string; user_id: string; listing_id: string | null; payload: any }) {
    if (r.kind === 'almost_full' && r.listing_id) {
        const { host, dish, eventAt, shownAt } = await listingContext(r.listing_id);
        const left = Number(r.payload?.seats_left) || 0;
        if (left < 1) return;
        const when = eventAt ? ` · ${formatEvent(eventAt, shownAt)}` : '';
        await sendToUsers([r.user_id], `Only ${left} ${left === 1 ? 'seat' : 'seats'} left`, `${dish} with ${host}${when}. Book before it's full.`, { openListing: r.listing_id });
    } else if (r.kind === 'nearby_weekly') {
        const count = Number(r.payload?.count) || 0;
        if (count < 1) return;
        const first = String(r.payload?.first_title || '').trim();
        await sendToUsers(
            [r.user_id],
            count === 1 ? 'A new table near you' : `${count} new tables near you this week`,
            first ? (count === 1 ? `${first} just opened. Take a look before the seats go.` : `Including ${first}. Take a look before the seats go.`) : 'Take a look before the seats go.',
            r.listing_id ? { openListing: r.listing_id } : {},
        );
    }
}

// ---------- emails (see ../_shared/emails.ts) ----------

// Each booking keeps the platform fee it was made at (orders.platform_fee_percent, 20% today).
// Keep in step with lib/earnings.ts and constants/guestQuestions.ts (the dietary answers) in the app.
const PLATFORM_FEE_PERCENT = 20;
const DIETARY_LABELS: Record<string, string> = { nuts: 'Nuts', shellfish: 'Shellfish', gluten: 'Gluten', dairy: 'Dairy', eggs: 'Eggs', halal: 'Halal', vegetarian: 'Vegetarian', vegan: 'Vegan' };
const CONFIRMED = ['Accepted', 'Cooking', 'Ready'];
const one = (v: any) => (Array.isArray(v) ? v[0] : v);

// The address someone signed up with (phone-only accounts have none, and simply get no email).
async function emailOf(userId: string): Promise<string | null> {
    try {
        const { data } = await supabase.auth.admin.getUserById(userId);
        return data?.user?.email || null;
    } catch {
        return null;
    }
}

// "Sunday 27 December, 3:00 PM" / "Sunday 27 December" / "3:00 PM", on the host's own clock when we have it.
function emailWhen(eventAt: Date, shownAt: Date | null) {
    const zone = shownAt ? 'UTC' : 'Africa/Accra';
    const d = shownAt ?? eventAt;
    const date = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: zone }).format(d).replace(',', '');
    const time = formatTime(eventAt, shownAt).toUpperCase();
    return { whenLong: `${date}, ${time}`, dateShort: date, time };
}

// Everything a guest's email shows about their booking. Null when the event has no time (older listings).
async function guestEventEmailData(orderId: string): Promise<GuestEventEmail | null> {
    const { data: order } = await supabase
        .from('orders')
        .select('id, order_items (quantity, listing_id)')
        .eq('id', orderId)
        .single();
    const items: any[] = Array.isArray(order?.order_items) ? order!.order_items : [];
    const listingId = items[0]?.listing_id;
    if (!order || !listingId) return null;
    const { host, dish, eventAt, shownAt } = await listingContext(listingId);
    if (!eventAt) return null;
    const [{ data: listing }, { data: spot }] = await Promise.all([
        supabase.from('listings').select('image, location_text').eq('id', listingId).single(),
        supabase.from('listing_locations').select('location_full, latitude, longitude').eq('listing_id', listingId).maybeSingle(),
    ]);
    const image = String(listing?.image || '').split(',')[0].trim() || null;
    const seats = items.reduce((n, i) => n + (i.quantity || 1), 0) || 1;
    return {
        orderId, title: dish, host, image,
        ...emailWhen(eventAt, shownAt),
        address: spot?.location_full || null,
        area: listing?.location_text || null,
        directionsUrl: spot ? `https://www.google.com/maps/dir/?api=1&destination=${spot.latitude},${spot.longitude}` : null,
        seats,
        passCode: `YD-${String(orderId).replace(/-/g, '').slice(0, 6).toUpperCase()}`, // same as the pass in the app
        eventStart: eventAt,
    };
}

async function emailGuest(userId: string, orderId: string, kind: 'reminder' | 'confirmed') {
    const to = await emailOf(userId);
    if (!to) return;
    const data = await guestEventEmailData(orderId);
    if (!data) return;
    await sendEmail(to, kind === 'reminder' ? guestReminderEmail(data) : bookingConfirmedEmail(data));
}

async function emailHostReminder(hostId: string, listingId: string) {
    const to = await emailOf(hostId);
    if (!to) return;
    const { dish, eventAt, shownAt } = await listingContext(listingId);
    if (!eventAt) return;
    const { data: rows } = await supabase
        .from('order_items')
        .select('quantity, orders!inner(id, user_id, status, notes, total, discount_amount, currency, platform_fee_percent)')
        .eq('listing_id', listingId)
        .in('orders.status', CONFIRMED)
        .limit(100);
    // One line per booking (a booking can hold several seats)
    const byOrder = new Map<string, { userId: string; seats: number; note: string | null; gross: number; fee: number; currency: string | null }>();
    (rows || []).forEach((r: any) => {
        const o = one(r.orders);
        const cur = byOrder.get(o.id) || { userId: o.user_id, seats: 0, note: o.notes || null, gross: Number(o.total || 0) + Number(o.discount_amount || 0), fee: Number(o.platform_fee_percent ?? PLATFORM_FEE_PERCENT), currency: o.currency || null };
        cur.seats += r.quantity || 1;
        byOrder.set(o.id, cur);
    });
    const bookings = [...byOrder.values()];
    if (bookings.length === 0) return;
    const userIds = [...new Set(bookings.map((b) => b.userId))];
    const [{ data: people }, { data: diets }, { data: listing }] = await Promise.all([
        supabase.from('profiles').select('id, full_name').in('id', userIds),
        supabase.from('guest_dietary').select('user_id, needs').in('user_id', userIds),
        supabase.from('listings').select('currency').eq('id', listingId).single(),
    ]);
    // "Ama Owusu" -> "Ama O.": enough for the door, without full names in an inbox
    const nameOf = (id: string) => {
        const parts = String((people || []).find((p: any) => p.id === id)?.full_name || 'Guest').trim().split(/\s+/);
        return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0];
    };
    const needsOf = (id: string) => (((diets || []).find((d: any) => d.user_id === id)?.needs || []) as string[]).map((n) => DIETARY_LABELS[n]).filter(Boolean);
    const guests: HostGuest[] = bookings.map((b) => ({ name: nameOf(b.userId), seats: b.seats, needs: needsOf(b.userId), note: b.note }));
    const gross = bookings.reduce((n, b) => n + b.gross, 0);
    const currency = bookings.find((b) => b.currency)?.currency || listing?.currency || null;
    const seats = guests.reduce((n, g) => n + g.seats, 0);
    const net = bookings.reduce((n, b) => n + b.gross * (1 - b.fee / 100), 0);
    const rates = [...new Set(bookings.map((b) => b.fee))];
    const feeName = rates.length === 1 ? `the ${rates[0]}% platform fee` : 'the platform fee';
    const earnings = gross > 0 ? money(net, currency) : null;
    await sendEmail(to, hostReminderEmail({
        title: dish, ...emailWhen(eventAt, shownAt), guests,
        earnings,
        earningsNote: earnings ? `${seats} ${seats === 1 ? 'seat' : 'seats'}, after ${feeName}. Paid out after the event.` : null,
    }));
}

// "Ama Owusu" -> "Ama O.": enough to recognise them, without full names in an inbox.
function shortName(fullName: string | null | undefined, fallback = 'Guest'): string {
    const parts = String(fullName || fallback).trim().split(/\s+/);
    return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0];
}

// A guest has just booked: email the host, so they see it and accept it even with notifications switched off.
async function emailHostNewBooking(orderId: string, hostId: string) {
    const to = await emailOf(hostId);
    if (!to) return;
    const { data: order } = await supabase
        .from('orders')
        .select('user_id, total, discount_amount, platform_fee_percent, currency, notes, order_items (quantity, listing_id)')
        .eq('id', orderId)
        .single();
    if (!order) return;
    const items: any[] = Array.isArray(order.order_items) ? order.order_items : [];
    const listingId = items[0]?.listing_id;
    if (!listingId) return;
    const seats = items.reduce((n, i) => n + (i.quantity || 1), 0) || 1;
    const [{ dish, eventAt, shownAt }, { data: guest }, { data: listing }] = await Promise.all([
        listingContext(listingId),
        supabase.from('profiles').select('full_name').eq('id', order.user_id).single(),
        supabase.from('listings').select('currency').eq('id', listingId).single(),
    ]);
    const gross = Number(order.total || 0) + Number(order.discount_amount || 0);
    const fee = Number(order.platform_fee_percent ?? PLATFORM_FEE_PERCENT);
    const earnings = gross > 0 ? money(gross * (1 - fee / 100), order.currency || listing?.currency || null) : null;
    await sendEmail(to, hostNewBookingEmail({
        title: dish,
        guestName: shortName(guest?.full_name),
        seats,
        whenLong: eventAt ? emailWhen(eventAt, shownAt).whenLong : null,
        earnings,
        earningsNote: earnings ? `${seats} ${seats === 1 ? 'seat' : 'seats'}, after the ${fee}% platform fee. Paid out after the event.` : null,
        note: order.notes || null,
    }));
}

// A new chat message: email the person it was sent to, at most once per chat per hour (see _shared/throttle.ts).
async function emailNewMessage(conv: { id: string; guest_id: string; cook_id: string }, body: string, recipientId: string, senderName: string) {
    const column = recipientId === conv.cook_id ? 'cook_emailed_at' : 'guest_emailed_at';
    const to = await emailOf(recipientId);
    if (!to) { console.log(`message email: no email address for ${recipientId}, skipped`); return; }
    // One step that both checks the hour and stamps it, so messages sent together send one email (see _shared/throttle.ts).
    if (!(await claimMessageEmail(supabase, conv.id, column, new Date()))) { console.log(`message email: ${conv.id} already emailed within the hour, skipped`); return; }
    await sendEmail(to, newMessageEmail({ senderName, body, conversationId: conv.id }));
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
            // The host accepted: a confirmation email with the details and a calendar file
            if (record.status === 'Accepted') await emailGuest(record.user_id, record.id, 'confirmed');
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
            // Many hosts switch notifications off, so the booking also goes by email. A failed email never stops the push.
            try { await emailHostNewBooking(record.id, record.cook_id); } catch (err) { console.error('new booking email failed', err); }
        }

        // An event reminder is due (24 hours or 3 hours before)
        if (table === 'event_reminders' && type === 'INSERT') {
            await sendReminder(record);
        }

        // Almost full / New near you
        if (table === 'promo_pushes' && type === 'INSERT') {
            await sendPromo(record);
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
                // And by email, for people with notifications off: a host shows as their kitchen, a guest by first name only.
                const emailSender = record.sender_id === conv.cook_id
                    ? (sender?.kitchen_name || sender?.full_name || 'Your host')
                    : String(sender?.full_name || 'A guest').trim().split(/\s+/)[0];
                try { await emailNewMessage(conv, String(record.body || ''), recipientId, emailSender); } catch (err) { console.error('message email failed', err); }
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
