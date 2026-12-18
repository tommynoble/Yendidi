import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { useCurrentUserId } from '@/lib/useCurrentUserId';
import { settleBookings } from '@/lib/completeBookings';

// Tables the guest has finished (Completed bookings) but not reviewed yet: the "How was it?" reminder on the Seats tab
// and the dot on its icon. A reminder the guest closes with the X stays closed on this phone.
export type PendingReview = { orderId: string; title: string; image: string | null; kitchen: string; draftRating: number };

const DISMISSED_KEY = 'yendidii_dismissed_review_prompts';
export const PENDING_REVIEWS_KEY = 'pending-reviews';
// An unfinished review on this phone, per booking: { rating, comment, note, step }
export const REVIEW_DRAFT_PREFIX = 'yendidii_review_draft_';

type ReviewState = { pending: PendingReview[]; ratings: Record<string, number> };
const EMPTY: ReviewState = { pending: [], ratings: {} };

export function usePendingReviews(enabled = true) {
    const me = useCurrentUserId();
    const queryClient = useQueryClient();

    const { data = EMPTY } = useQuery({
        queryKey: [PENDING_REVIEWS_KEY, me],
        enabled: enabled && !!me,
        staleTime: 60 * 1000,
        refetchOnWindowFocus: false,
        queryFn: async (): Promise<ReviewState> => {
            // Finish any of my bookings whose dinner is over, so its reminder shows up now
            await settleBookings();
            const [ordersRes, reviewsRes, dismissedRaw] = await Promise.all([
                supabase
                    .from('orders')
                    .select('*, order_items (listings (id, title, image, profiles (full_name, kitchen_name)))')
                    .eq('user_id', me as string)
                    .eq('status', 'Completed')
                    .order('created_at', { ascending: false })
                    .limit(20),
                supabase.from('reviews').select('order_id, listing_id, rating').eq('user_id', me as string).limit(200),
                AsyncStorage.getItem(DISMISSED_KEY),
            ]);
            if (ordersRes.error) throw ordersRes.error;
            const reviews = (reviewsRes.data || []) as any[];
            const reviewedOrders = new Set(reviews.map((r) => String(r.order_id)));
            // A guest rates an EVENT once: after rating it, other bookings of the same event don't ask again
            const ratings: Record<string, number> = {};
            reviews.forEach((r) => { if (r.listing_id) ratings[String(r.listing_id)] = Number(r.rating) || 0; });
            const dismissed = new Set<string>(dismissedRaw ? JSON.parse(dismissedRaw) : []);

            const seenListings = new Set<string>();
            const open = ((ordersRes.data || []) as any[])
                .map((o) => {
                    const first = (o.order_items || [])[0];
                    const l = Array.isArray(first?.listings) ? first.listings[0] : first?.listings;
                    return { o, l };
                })
                .filter(({ o, l }) => {
                    const listingId = l?.id ? String(l.id) : null;
                    if (reviewedOrders.has(String(o.id)) || dismissed.has(String(o.id))) return false;
                    // the host marked them as not coming: nothing to review
                    if (o.no_show) return false;
                    if (listingId && ratings[listingId] !== undefined) return false;
                    // two unrated bookings of the same event: ask once
                    if (listingId) {
                        if (seenListings.has(listingId)) return false;
                        seenListings.add(listingId);
                    }
                    return true;
                });
            const drafts = await AsyncStorage.multiGet(open.map(({ o }) => `${REVIEW_DRAFT_PREFIX}${o.id}`)).catch(() => [] as [string, string | null][]);
            const draftRating = new Map(drafts.map(([k, v]) => [k.slice(REVIEW_DRAFT_PREFIX.length), v ? Number(JSON.parse(v).rating) || 0 : 0]));
            const pending = open.map(({ o, l }) => {
                const host = Array.isArray(l?.profiles) ? l.profiles[0] : l?.profiles;
                const image = ((l?.image as string) || '').split(',').map((x) => x.trim()).filter(Boolean)[0] || null;
                return {
                    orderId: String(o.id),
                    title: (l?.title as string) || 'your table',
                    image,
                    kitchen: host?.kitchen_name || (host?.full_name ? `${String(host.full_name).split(' ')[0]}'s kitchen` : 'the host'),
                    draftRating: draftRating.get(String(o.id)) || 0,
                };
            });
            return { pending, ratings };
        },
    });

    const dismiss = useCallback(async (orderId: string) => {
        const raw = await AsyncStorage.getItem(DISMISSED_KEY);
        const list: string[] = raw ? JSON.parse(raw) : [];
        if (!list.includes(orderId)) list.push(orderId);
        await AsyncStorage.setItem(DISMISSED_KEY, JSON.stringify(list.slice(-200)));
        queryClient.setQueryData<ReviewState>([PENDING_REVIEWS_KEY, me], (old) => (old ? { ...old, pending: old.pending.filter((p) => p.orderId !== orderId) } : old));
    }, [me, queryClient]);

    /** stars the guest gave each event they've rated, by listing id */
    return { pending: data.pending, ratings: data.ratings, dismiss };
}
