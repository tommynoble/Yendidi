import { useCallback, useMemo } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import { supabase } from '@/lib/supabase';
import { useCurrentUserId } from '@/lib/useCurrentUserId';
import { useAppStore } from '@/lib/store';
import { earliestEventAt, bookingTiming, formatEventSentence } from '@/lib/booking';
import { formatMoney } from '@/lib/money';

// One source of truth for the notifications list AND the unread count, so the number on the Home bell always matches the
// Notifications page. What has been read is saved on the phone, per account.

export type NotificationItem = {
    id: string;
    status: string;
    title: string;
    message: string;
    time: string;
    createdAt: Date;
    image: string | null;
    unread: boolean;
    /** The booking this is about. Guest mode: tapping opens its Seat details. Host mode: the row also offers Accept, Decline and Message. */
    orderId?: string;
    guestId?: string | null;
};

const readKey = (userId: string) => `yendidii_read_notifications:${userId}`;
const MAX_REMEMBERED = 200;
// Updates older than this never count as unread, so a first install doesn't open with a pile of old "unread" orders.
const UNREAD_WINDOW_DAYS = 14;

// Plain, specific and short, in the order guests care about: what happened, then who and what. Dine-in wording (guests eat at
// the host's home), sentence case, no app name. Keep in step with the copy in supabase/functions/send-push.
// eventAt is the real moment (decides "see you on..." vs "come now"); shownAt is the host's own day and time, which is what we print.
export function orderNotificationCopy(status: string, host: string, dish: string, eventAt: Date | null = null, shownAt: Date | null = null): { title: string; message: string } {
    // A gathering with a date: until it's close, "cooking" and "ready" just mean the host is preparing, so say "see you on..." instead of "come now".
    const timing = bookingTiming(eventAt);
    const later = timing.scheduled && !timing.comeNow && eventAt;
    const printed = shownAt ?? eventAt;
    const when = printed ? formatEventSentence(printed) : '';
    switch (status) {
        case 'Accepted':
            return eventAt
                ? { title: 'Booking confirmed', message: `${host} confirmed your spot for ${dish} on ${when}.` }
                : { title: 'Order accepted', message: `${host} accepted your order for ${dish}.` };
        case 'Cooking':
            return later
                ? { title: 'Your host is preparing', message: `${host} has started preparing for ${dish}. See you ${when}.` }
                : { title: 'Cooking has started', message: `${host} is preparing ${dish}.` };
        case 'Ready':
            return later
                ? { title: 'Everything is ready', message: `${host} has everything ready for ${dish}. See you ${when}.` }
                : { title: 'Your table is ready', message: `${host} has ${dish} ready for you. Head over when you can.` };
        case 'Completed':
            return { title: `How was ${dish}?`, message: `Thanks for dining with ${host}. Tap to rate your table.` };
        case 'Declined':
            return { title: 'Order declined', message: `${host} couldn't host your order for ${dish} this time.` };
        case 'Cancelled':
            return { title: 'Order cancelled', message: `Your order for ${dish} with ${host} was cancelled.` };
        default:
            return { title: 'Order update', message: `There's an update on your order for ${dish}.` };
    }
}

// A cancelled booking, by why it was cancelled (the server decides the reason and the refund). Keep in step with cancelCopy in
// supabase/functions/send-push.
export function cancelledNotificationCopy(reason: string | null | undefined, refundStatus: string | null | undefined, amount: number, host: string, dish: string, currency: string | null = null): { title: string; message: string } {
    const money = formatMoney(amount, currency, 2);
    const refund = refundStatus === 'pending' || refundStatus === 'processing' ? ` A full refund of ${money} is on its way.`
        : refundStatus === 'sent' ? ` A full refund of ${money} has been sent.`
        : refundStatus === 'not_needed' ? " You weren't charged." : '';
    if (reason === 'host_no_reply') return { title: 'Booking expired', message: `${host} didn't confirm your seat for ${dish} in time.${refund}` };
    if (reason === 'host_declined') return { title: 'Booking declined', message: `${host} couldn't host you for ${dish} this time.${refund}` };
    if (reason === 'host_cancelled_event') return { title: 'Event cancelled', message: `${host} cancelled ${dish}.${refund}` };
    return { title: 'Booking cancelled', message: `Your booking for ${dish} with ${host} was cancelled.${refund}` };
}

// What a HOST is told about their gatherings: a guest booked, or a guest cancelled. (The host's own steps, accepting and cooking,
// are not news to them.) Guests only ever see the guest copy above; the two lists never mix.
export function hostNotificationCopy(status: string, guest: string, dish: string, eventAt: Date | null = null, reason: string | null = null, shownAt: Date | null = null): { title: string; message: string } | null {
    const printed = shownAt ?? eventAt;
    const when = printed ? ` for ${formatEventSentence(printed)}` : '';
    switch (status) {
        case 'New':
            return { title: 'New booking', message: `${guest} booked a seat for ${dish}${when}. Open Orders to accept it.` };
        case 'Cancelled':
            if (reason === 'host_no_reply') return { title: 'A booking request expired', message: `${guest}'s booking for ${dish} expired because it wasn't accepted in time. They were refunded and the seats are back on sale.` };
            if (reason === 'host_declined' || reason === 'host_cancelled_event') return null; // the host did this themselves
            return { title: 'Booking cancelled', message: `${guest} cancelled their seat for ${dish}.` };
        default:
            return null;
    }
}

const first = <T,>(value: T | T[] | null | undefined): T | null =>
    Array.isArray(value) ? (value[0] ?? null) : (value ?? null);

// The event's day and time exactly as the host set them on their host day (e.g. 3:00 PM in Arlington), so a phone in another
// time zone doesn't print its own clock (8:00 PM in London). Null for older listings with no host day.
function hostClockOf(listing: any): Date | null {
    const session = first<any>(listing?.cook_sessions);
    if (!session?.session_date || !session?.start_time) return null;
    const d = new Date(`${session.session_date}T${String(session.start_time).slice(0, 8)}`);
    return isNaN(d.getTime()) ? null : d;
}

export function useNotificationFeed() {
    const userId = useCurrentUserId();
    const queryClient = useQueryClient();
    const isCookMode = useAppStore((state) => state.isCookMode);
    const mode = isCookMode ? 'host' : 'guest';
    const readQueryKey = ['notifications-read', userId];

    const { data: orders = [], isLoading: ordersLoading } = useQuery({
        queryKey: ['notifications-orders', userId, mode],
        queryFn: async () => {
            // Guest mode: my own bookings and what hosts did with them. Host mode: bookings made on my gatherings.
            const { data, error } = isCookMode
                ? await supabase
                    .from('orders')
                    .select(`
                        *,
                        profiles:user_id (full_name, avatar_url),
                        order_items ( listings (title, order_deadline, currency, cook_sessions (session_date, start_time)) )
                    `)
                    .eq('cook_id', userId as string)
                    .order('updated_at', { ascending: false })
                    .limit(20)
                : await supabase
                    .from('orders')
                    .select(`
                        *,
                        profiles:cook_id (full_name, kitchen_name, avatar_url, kitchen_image_url),
                        order_items ( listings (title, order_deadline, currency, cook_sessions (session_date, start_time)) )
                    `)
                    .eq('user_id', userId as string)
                    .order('updated_at', { ascending: false })
                    .limit(20);
            if (error) {
                // A failed load (e.g. the phone lost signal for a moment) must not look like "no notifications": throwing makes the list
                // keep what it already showed, and try again by itself.
                console.warn('Notifications orders fetch error:', error.message);
                throw error;
            }
            return data || [];
        },
        enabled: !!userId,
        retry: 3,
        retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
        refetchInterval: 30000,
        refetchIntervalInBackground: false, // pause polling when the app is backgrounded
    });

    const { data: readIds, isSuccess: readLoaded } = useQuery({
        queryKey: readQueryKey,
        queryFn: async (): Promise<string[]> => {
            try {
                const raw = await AsyncStorage.getItem(readKey(userId as string));
                return raw ? JSON.parse(raw) : [];
            } catch {
                return [];
            }
        },
        enabled: !!userId,
        staleTime: Infinity,
    });

    const items = useMemo<NotificationItem[]>(() => {
        const read = new Set(readIds ?? []);
        const cutoff = Date.now() - UNREAD_WINDOW_DAYS * 24 * 60 * 60 * 1000;
        const cutoffMs = cutoff;
        const rows = (orders as any[])
            .filter((o) => isCookMode || o.status !== 'New') // guests: "New" = just placed, not an update yet
            .map((o): NotificationItem | null => {
                const other = first<any>(o.profiles);
                const listing = first<any>(first<any>(o.order_items)?.listings);
                const dish = listing?.title || 'your dish';
                const updatedAt = new Date(o.updated_at || o.created_at);
                const eventAt = earliestEventAt(o.order_items);
                const shownAt = hostClockOf(listing);
                if (isCookMode) {
                    const guest = (other?.full_name || '').trim().split(' ')[0] || 'A guest';
                    const copy = hostNotificationCopy(o.status, guest, listing?.title || 'your gathering', eventAt, o.cancellation_reason ?? null, shownAt);
                    if (!copy) return null;
                    const id = `host-order-${o.id}-${o.status}`;
                    return {
                        id,
                        status: o.status as string,
                        ...copy,
                        time: formatDistanceToNow(updatedAt, { addSuffix: true }),
                        createdAt: updatedAt,
                        image: other?.avatar_url || null,
                        unread: !read.has(id) && updatedAt.getTime() > cutoffMs,
                        orderId: o.id as string,
                        guestId: (o.user_id as string) ?? null,
                    };
                }
                const hostName = other?.kitchen_name || other?.full_name || 'Your host';
                // The status is part of the id, so a new status on the same order is a new, unread notification.
                const id = `order-${o.id}-${o.status}`;
                return {
                    id,
                    status: o.status as string,
                    ...(o.status === 'Completed' && o.no_show
                        ? { title: 'Marked as a no-show', message: `${hostName} marked you as not making it to ${dish}. Think that's wrong? Message them or email hello@yendidii.com.` }
                        : o.status === 'Cancelled'
                            ? cancelledNotificationCopy(o.cancellation_reason, o.refund_status, Number(o.refund_amount ?? o.total ?? 0), hostName, dish, o.currency || listing?.currency || null)
                            : orderNotificationCopy(o.status, hostName, dish, eventAt, shownAt)),
                    time: formatDistanceToNow(updatedAt, { addSuffix: true }),
                    createdAt: updatedAt,
                    image: other?.kitchen_image_url || other?.avatar_url || null,
                    unread: !read.has(id) && updatedAt.getTime() > cutoffMs,
                    orderId: o.id as string,
                };
            })
            .filter((n): n is NotificationItem => n !== null);
        return rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    }, [orders, readIds, isCookMode]);

    // Nothing counts as unread until what was read has loaded from the phone, so the badge never flashes a wrong number.
    const unreadCount = readLoaded ? items.filter((i) => i.unread).length : 0;

    const saveRead = useCallback(
        (next: string[]) => {
            const trimmed = next.slice(-MAX_REMEMBERED);
            queryClient.setQueryData(readQueryKey, trimmed);
            if (userId) AsyncStorage.setItem(readKey(userId), JSON.stringify(trimmed)).catch(() => {});
        },
        [queryClient, userId],
    );

    const markRead = useCallback(
        (id: string) => {
            const current = queryClient.getQueryData<string[]>(readQueryKey) ?? [];
            if (!current.includes(id)) saveRead([...current, id]);
        },
        [queryClient, saveRead, userId],
    );

    const markAllRead = useCallback(() => {
        const current = queryClient.getQueryData<string[]>(readQueryKey) ?? [];
        saveRead(Array.from(new Set([...current, ...items.map((i) => i.id)])));
    }, [queryClient, saveRead, items, userId]);

    return { items, unreadCount, mode, isLoading: !!userId && (ordersLoading || !readLoaded), markRead, markAllRead };
}
