import * as Notifications from 'expo-notifications';
import { useAppStore } from '@/lib/store';
import { supabase } from '@/lib/supabase';

// Where tapping a push notification takes you, whether the app was already open or fully closed.
// A closed app starts at app/index.tsx, which checks the session and then *replaces* the screen with Home, so opening the
// target straight away would be thrown away. Instead the target waits here until index.tsx says the app is open
// (markAppOpen), then opens on top of Home, so Back still leads somewhere sensible.

// A booking push (confirmed, cancelled, new booking) only says which booking: whose it is decides the screen (see openBooking).
type Target = { route: string; hostMode?: boolean } | { bookingId: string };
type Nav = { push: (href: any) => void };

let appOpen = false;
let pending: Target | null = null;
let nav: Nav | null = null;
const handled = new Set<string>();

function targetFor(data: Record<string, unknown> | undefined): Target | null {
    if (!data) return null;
    if (typeof data.conversationId === 'string') return { route: `/messages/${data.conversationId}` };
    // A guest's event reminder: their booking, with the whole timeline showing
    if (typeof data.openOrder === 'string') return { route: `/order/${data.openOrder}?steps=open` };
    // A host's event reminder: Bookings in host mode (the same tab shows a guest's own seats in guest mode)
    if (data.openHostBookings === true) return { route: '/(tabs)/orders', hostMode: true };
    // "Almost full" / "New near you": the event itself
    if (typeof data.openListing === 'string') return { route: `/listing/${data.openListing}` };
    // A booking changed (send-push sends { orderId } for confirmed, cancelled, expired and new bookings)
    if (typeof data.orderId === 'string') return { bookingId: data.orderId };
    // Host application approved or needs changes: Profile, where Kitchen mode and the application live
    if (data.screen === 'profile') return { route: '/(tabs)/profile' };
    return null;
}

// The guest who booked sees their Seat details (with why it was cancelled, the pass, directions). The host sees Bookings in
// host mode. If the booking can't be looked up (no signal), Bookings is still a sensible place to land.
async function openBooking(bookingId: string, router: Nav) {
    try {
        const [{ data: { session } }, { data: order }] = await Promise.all([
            supabase.auth.getSession(),
            supabase.from('orders').select('user_id, cook_id').eq('id', bookingId).maybeSingle(),
        ]);
        const me = session?.user.id;
        if (me && order?.user_id === me) { router.push(`/order/${bookingId}`); return; }
        if (me && order?.cook_id === me) useAppStore.getState().setCookMode(true);
    } catch {
        // fall through to Bookings
    }
    router.push('/(tabs)/orders');
}

function open(target: Target, router: Nav) {
    if ('bookingId' in target) { openBooking(target.bookingId, router); return; }
    if (target.hostMode) useAppStore.getState().setCookMode(true);
    router.push(target.route);
}

/** True when the app was started by tapping a notification we know how to open (the intro video is skipped then). */
export function launchedFromNotification(): boolean {
    try {
        const last = Notifications.getLastNotificationResponse();
        return !!targetFor(last?.notification.request.content.data as Record<string, unknown> | undefined);
    } catch {
        return false;
    }
}

/** Call for every tap (the listener) and once at start-up (the tap that launched a closed app). Each tap opens once. */
export function handleNotificationTap(response: Notifications.NotificationResponse | null, router: Nav) {
    if (!response) return;
    const id = response.notification.request.identifier;
    if (handled.has(id)) return;
    handled.add(id);
    // So a later reload of the app (e.g. after an update) doesn't open the same thing again
    try { Notifications.clearLastNotificationResponse(); } catch { /* older builds: harmless */ }
    const target = targetFor(response.notification.request.content.data as Record<string, unknown> | undefined);
    if (!target) return;
    nav = router;
    if (appOpen) open(target, router);
    else pending = target;
}

/** app/index.tsx calls this once it has sent a signed-in person into the app: opens a tap that arrived during start-up. */
export function markAppOpen(router: Nav) {
    appOpen = true;
    const target = pending;
    pending = null;
    if (target) setTimeout(() => open(target, nav ?? router), 0);
}
