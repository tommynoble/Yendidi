import React, { useEffect, useState, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { View, Text, FlatList, TouchableOpacity, ActivityIndicator, RefreshControl, Alert, Linking, Platform } from 'react-native';
import { Image } from '@/components/AppImage';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '@/lib/supabase';
import { getLocalUser } from '@/lib/currentUser';
import { useRouter, useFocusEffect } from 'expo-router';
import { checkinCopy, orderIdFromScan, passCodeMatches } from '@/lib/checkin';
import { checkInBooking, canScanPasses, type CheckinMethod } from '@/lib/checkinClient';
import { scanQrWithPhoto, type PhotoScan } from '@/lib/qrFromPhoto';
import { tapSuccess, tapWarning } from '@/lib/haptics';
import { MessageCircle, Clock, CheckCircle, ChefHat, ShoppingBag, ChevronRight, XCircle, Check, X, User, Star, UserX, DoorOpen, UserCheck, ScanLine } from 'lucide-react-native';
import { useAppStore, itemCurrency, type CartItem } from '@/lib/store';
import { getDishImage } from '@/constants/Images';
import ProcessLoader from '@/components/ProcessLoader';
import { palette, type, fonts } from '@/constants/theme';
import { openConversationWithGuest } from '@/lib/messaging';
import { parseEventAt, bookingTiming, formatEventShort, formatEventHero, countdownLabel, displayStatusFor, hasStarted, autoCompletesAt, CONFIRMED_STATUSES, replyBy, replyByLabel, cancelReasonLabel, refundLine } from '@/lib/booking';
import { settleBookings } from '@/lib/completeBookings';
import { format, formatDistanceToNow } from 'date-fns';
import ScreenHeader from '@/components/ScreenHeader';
import KitchenPotIcon from '@/components/KitchenPotIcon';
import ReviewReminderCard from '@/components/ReviewReminderCard';
import { usePendingReviews } from '@/lib/usePendingReviews';
import { formatMoney } from '@/lib/money';

// A booking's currency: the one saved on the booking, else its event's (a US event is in dollars, so no "₵" for it).
const orderCurrency = (order: any): string | null => {
    const items = Array.isArray(order?.order_items) ? order.order_items : [];
    const listing = items[0]?.listings;
    return order?.currency || (Array.isArray(listing) ? listing[0]?.currency : listing?.currency) || null;
};

// Types for our order structure
type Order = {
    id: string;
    status: 'New' | 'Accepted' | 'Cooking' | 'Ready' | 'Completed' | 'Cancelled';
    total: number;
    created_at: string;
    delivery_method?: string;
    payment_status?: string;
    payment_method?: string;
    notes?: string | null;
    user_id?: string;
    cook_id?: string;
    /** the host marked this guest as not coming (the booking still completes, but no review or points) */
    no_show?: boolean;
    /** When the host scanned the guest's pass at the door (check_in_guest) */
    checked_in_at?: string | null;
    /** set by the server: host_no_reply (expired), host_declined, guest_cancelled, cancelled */
    cancellation_reason?: string | null;
    refund_status?: string | null;
    refund_amount?: number | null;
    order_items: {
        quantity: number;
        price_at_purchase?: number;
        listings: {
            id?: string;
            title: string;
            image: string | null;
            order_deadline?: string | null;
            profiles: {
                full_name: string | null;
                kitchen_name?: string | null;
                avatar_url: string | null;
                kitchen_image_url: string | null;
            } | null;
        } | null;
    }[];
    // For cook mode — the eater's profile
    eater?: {
        full_name: string | null;
        avatar_url: string | null;
        phone: string | null;
    } | null;
};

const NO_ORDERS: Order[] = [];

export default function OrdersScreen() {
    const router = useRouter();
    const { isCookMode, cartItems, removeFromCart } = useAppStore();
    // Seats a guest reserved but hasn't paid for yet (they closed checkout, or left the listing page).
    const waitingSeats = cartItems.reduce((n, i) => n + (i.quantity || 1), 0);
    const insets = useSafeAreaInsets();
    const queryClient = useQueryClient();
    const [activeTab, setActiveTab] = useState<string>(isCookMode ? 'pending' : 'passes');
    const [refreshing, setRefreshing] = useState(false);
    const [updatingId, setUpdatingId] = useState<string | null>(null);

    // Downloads the bookings. Run through react-query (useQuery below), so the tab opens instantly with the last list
    // and refreshes quietly in the background, instead of a spinner and a full re-download on every visit.
    const loadOrders = async (): Promise<Order[]> => {
            const user = await getLocalUser();
            if (!user) return [];
            // Bookings whose dinner ended 4+ hours ago finish by themselves; make sure that has happened before showing them
            await settleBookings();

            if (isCookMode) {
                // Cook mode: fetch orders where I'm the cook
                const { data, error } = await supabase
                    .from('orders')
                    .select(`
                        *,
                        order_items (
                            quantity,
                            price_at_purchase,
                            listings (
                                id,
                                title,
                                currency,
                                image,
                                order_deadline,
                                profiles (
                                    full_name,
                                    kitchen_name,
                                    avatar_url,
                                    kitchen_image_url
                                )
                            )
                        )
                    `)
                    .eq('cook_id', user.id)
                    .order('created_at', { ascending: false })
                    .limit(100);

                if (error) throw error;

                // Batch-fetch all eater profiles in a single query instead of one-per-order
                const userIds = [...new Set((data || []).map((o: any) => o.user_id).filter(Boolean))];
                let eaterMap: Record<string, any> = {};
                if (userIds.length > 0) {
                    const { data: eaterProfiles } = await supabase
                        .from('profiles')
                        .select('id, full_name, avatar_url, phone')
                        .in('id', userIds);
                    eaterMap = Object.fromEntries((eaterProfiles || []).map((p: any) => [p.id, p]));
                }
                const ordersWithEaters = (data || []).map((order: any) => ({
                    ...order,
                    eater: eaterMap[order.user_id] || null,
                }));

                return ordersWithEaters as Order[];
            } else {
                // Eater mode: fetch orders I placed
                const { data, error } = await supabase
                    .from('orders')
                    .select(`
                        *,
                        order_items (
                            quantity,
                            price_at_purchase,
                            listings (
                                id,
                                title,
                                currency,
                                image,
                                order_deadline,
                                profiles (
                                    full_name,
                                    kitchen_name,
                                    avatar_url,
                                    kitchen_image_url
                                )
                            )
                        )
                    `)
                    .eq('user_id', user.id)
                    .order('created_at', { ascending: false })
                    .limit(100);

                if (error) throw error;
                return (data || []) as Order[];
            }
    };

    // Finished tables not reviewed yet: one "How was it?" card at a time, newest first
    const { pending: pendingReviews, ratings: myRatings, dismiss: dismissReview } = usePendingReviews(!isCookMode);

    const { data: orders = NO_ORDERS, isLoading: loading, refetch } = useQuery({
        queryKey: ['orders-tab', isCookMode ? 'cook' : 'guest'],
        queryFn: loadOrders,
        staleTime: 20 * 1000,
    });
    const fetchOrders = useCallback(async () => {
        await refetch();
        setRefreshing(false);
    }, [refetch]);

    // The tab stays mounted, so coming back to it refreshes the list if it has gone stale (the old list shows meanwhile, no spinner).
    useFocusEffect(useCallback(() => {
        queryClient.refetchQueries({ queryKey: ['orders-tab'], stale: true });
    }, [queryClient]));

    useEffect(() => {
        setActiveTab(isCookMode ? 'pending' : 'passes');
    }, [isCookMode]);

    // Smart default for hosts: when nothing is waiting for a decision but seats are confirmed, open on Confirmed (and move there
    // right after the last pending request is accepted) so the prep cards are in front of them. A manual tap is never overridden.
    const hostPendingCount = orders.filter(o => o.status === 'New').length;
    const hostConfirmedCount = orders.filter(o => CONFIRMED_STATUSES.includes(o.status)).length;
    const lastHostPending = React.useRef<number | null>(null);
    useEffect(() => {
        if (!isCookMode || loading) return;
        const prev = lastHostPending.current;
        lastHostPending.current = hostPendingCount;
        const justEmptied = prev === null || prev > 0;
        if (justEmptied && hostPendingCount === 0 && hostConfirmedCount > 0) {
            setActiveTab((tab) => (tab === 'pending' ? 'confirmed' : tab));
        }
    }, [isCookMode, loading, hostPendingCount, hostConfirmedCount]);

    // New bookings and status changes arrive live, so a host sees a request the moment a guest pays.
    useEffect(() => {
        if (!isCookMode) return;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let channel: any = null;
        (async () => {
            const user = await getLocalUser();
            if (!user) return;
            channel = supabase
                .channel(`cook-bookings:${Math.random().toString(36).slice(2)}`)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `cook_id=eq.${user.id}` }, () => {
                    if (timer) clearTimeout(timer);
                    timer = setTimeout(() => fetchOrders(), 400);
                })
                .subscribe();
        })();
        return () => {
            if (timer) clearTimeout(timer);
            if (channel) supabase.removeChannel(channel);
        };
    }, [isCookMode]);

    const onRefresh = useCallback(() => {
        setRefreshing(true);
        fetchOrders();
    }, [fetchOrders]);

    const updateOrderStatus = async (orderId: string, newStatus: string) => {
        setUpdatingId(orderId);
        try {
            const { error } = await supabase
                .from('orders')
                .update({ status: newStatus })
                .eq('id', orderId);

            if (error) throw error;
            fetchOrders();
        } catch (err: any) {
            Alert.alert('Error', err.message || 'Could not update order status');
        } finally {
            setUpdatingId(null);
        }
    };

    const handleAccept = (orderId: string) => {
        Alert.alert('Accept Booking', "Confirm these seats? That's all you need to do: the booking finishes by itself after the dinner.", [
            { text: 'Not Yet', style: 'cancel' },
            { text: 'Accept', onPress: () => updateOrderStatus(orderId, 'Accepted') },
        ]);
    };

    const handleReject = (orderId: string) => {
        Alert.alert('Decline Booking', "Declining cancels this booking. The guest gets a full refund automatically and the seats go back on sale. Decline anyway?", [
            { text: 'Keep', style: 'cancel' },
            { text: 'Decline', style: 'destructive', onPress: () => updateOrderStatus(orderId, 'Cancelled') },
        ]);
    };

    // After the gathering has started the host can finish a booking early (it would finish by itself 4 hours after the start)
    const handleCompleteNow = (orderId: string, eventAt: Date | null) => {
        if (!hasStarted(eventAt)) {
            Alert.alert('Not yet', eventAt ? `This gathering is on ${formatEventShort(eventAt)}. You can finish the booking once it has started.` : 'You can finish the booking once the gathering has started.');
            return;
        }
        Alert.alert('Finish booking', 'Mark this booking as done? Your guest will be asked to leave a review.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Finish', onPress: () => updateOrderStatus(orderId, 'Completed') },
        ]);
    };

    // A guest who never came: the booking still finishes (the seat was held and paid for), but they aren't asked to review
    const setNoShow = async (orderId: string, value: boolean) => {
        setUpdatingId(orderId);
        try {
            const { error } = await supabase.from('orders').update({ no_show: value }).eq('id', orderId);
            if (error) throw error;
            fetchOrders();
        } catch (err: any) {
            Alert.alert("Couldn't update", err.message || 'Please try again.');
        } finally {
            setUpdatingId(null);
        }
    };

    // Check a guest in at the door, inside the app. The host takes a photo of the QR on the guest's pass; only that guest's
    // own pass checks them in. If the QR can't be read (glare, a cracked screen), "Can't scan?" lets the host type the
    // 6-character code from the pass instead. Never a one-tap check-in: the guest's pass has to be there either way. The
    // server checks the rest (this host's event, accepted, used once) and records which way it was done.
    const checkInGuest = async (orderId: string, method: CheckinMethod, allowEarly = false) => {
        setUpdatingId(orderId);
        const result = await checkInBooking(orderId, method, allowEarly);
        setUpdatingId(null);
        const copy = checkinCopy(result);
        if (result.status === 'checked_in') tapSuccess(); else tapWarning();
        if (result.status === 'too_early') {
            // Before doors open: ask, don't refuse. The host may know the guest is early on purpose.
            Alert.alert(copy.title, `${copy.body}\n\nCheck in anyway?`, [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Check in anyway', onPress: () => { checkInGuest(orderId, method, true); } },
            ]);
            return;
        }
        Alert.alert(copy.title, copy.body);
        fetchOrders();
    };

    // The typed-code backup. Alert.prompt is iOS only; on Android the host retries the photo.
    const canTypeCode = Platform.OS === 'ios';
    const enterCode = (orderId: string, guestName: string) => {
        Alert.prompt(
            `Enter ${guestName}'s pass code`,
            'Ask the guest to open their pass. Type the 6 characters after "YD-" under the QR code.',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Check in',
                    onPress: (typed?: string) => {
                        if (passCodeMatches(typed ?? '', orderId)) { checkInGuest(orderId, 'manual_code'); return; }
                        tapWarning();
                        Alert.alert("That code doesn't match", `It isn't the code on ${guestName}'s pass. Check the pass and try again.`, [
                            { text: 'Cancel', style: 'cancel' },
                            { text: 'Try again', onPress: () => enterCode(orderId, guestName) },
                        ]);
                    },
                },
            ],
            'plain-text',
            '',
            'default',
        );
    };

    const handleCheckIn = async (orderId: string, guestName: string) => {
        let scan: PhotoScan;
        setUpdatingId(orderId); // spinner on the button while the photo is read
        try {
            scan = await scanQrWithPhoto();
        } catch {
            scan = { kind: 'none' };
        } finally {
            setUpdatingId(null);
        }
        const cancel = { text: 'Cancel', style: 'cancel' as const };
        const again = { text: 'Take photo again', onPress: () => { handleCheckIn(orderId, guestName); } };
        const typeCode = canTypeCode ? [{ text: "Can't scan? Enter code", onPress: () => enterCode(orderId, guestName) }] : [];

        if (scan.kind === 'cancelled') return;
        if (scan.kind === 'denied') {
            Alert.alert(
                'Camera is off for YenDidii',
                scan.canAskAgain ? "Allow the camera to take a photo of the guest's pass." : "Turn on the camera for YenDidii in Settings to take a photo of the guest's pass.",
                [scan.canAskAgain ? again : { text: 'Open Settings', onPress: () => { Linking.openSettings(); } }, ...typeCode, cancel],
            );
            return;
        }
        if (scan.kind === 'none') {
            tapWarning();
            Alert.alert(
                "Couldn't read the QR code",
                'Take the photo closer, so the QR code fills most of the picture. If the screen is dim, ask the guest to turn the brightness up.',
                [again, ...typeCode, cancel],
            );
            return;
        }
        const scanned = orderIdFromScan(scan.text);
        if (scanned !== orderId) {
            tapWarning();
            Alert.alert(
                scanned ? `Not ${guestName}'s pass` : 'Not a YenDidii pass',
                scanned ? `This QR code is for a different booking. Ask ${guestName} to show their own pass.` : "Ask the guest to open their pass in the YenDidii app: Bookings, then their booking, then View pass.",
                [again, cancel],
            );
            return;
        }
        checkInGuest(orderId, 'qr_photo');
    };

    const handleNoShow = (orderId: string, guestName: string) => {
        Alert.alert(`${guestName} didn't come?`, "We'll mark them as a no-show. Your payout isn't affected, and they won't be asked to review this table. You can undo this until the booking finishes.", [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Mark no-show', style: 'destructive', onPress: () => setNoShow(orderId, true) },
        ]);
    };

    const filteredOrders = orders.filter(order => {
        if (activeTab === 'pending') return order.status === 'New';
        if (activeTab === 'confirmed') return CONFIRMED_STATUSES.includes(order.status);
        if (activeTab === 'topay') return false; // unpaid seats live in the cart, not in the orders list
        if (activeTab === 'passes') return ['New', ...CONFIRMED_STATUSES].includes(order.status);
        return ['Completed', 'Cancelled'].includes(order.status);
    });

    // The guest's pill: Awaiting host, Confirmed, Doors open, Completed (or Missed), Cancelled
    const guestStatusLabel = (shown: string, noShow?: boolean, reason?: string | null) =>
        shown === 'New' ? 'Awaiting host' : shown === 'Accepted' ? 'Confirmed' : shown === 'Ready' ? 'Doors open' : shown === 'Completed' && noShow ? 'Missed'
            : shown === 'Cancelled' ? cancelReasonLabel(reason) : shown;

    const getStatusColor = (status: string) => {
        switch (status) {
            case 'New': return 'bg-blue-100 text-blue-800';
            case 'Accepted': return 'bg-yellow-100 text-yellow-800';
            case 'Ready': return 'bg-green-100 text-green-800';
            case 'Completed': return 'bg-gray-100 text-gray-800';
            case 'Cancelled': return 'bg-red-100 text-red-800';
            default: return 'bg-gray-100 text-gray-800';
        }
    };

    const getStatusIcon = (status: string) => {
        switch (status) {
            case 'New': return <Clock size={14} color="#1E40AF" />;
            case 'Accepted': return <KitchenPotIcon size={15} color="#854D0E" />;
            case 'Ready': return <DoorOpen size={14} color="#166534" />;
            case 'Missed': return <UserX size={14} color="#374151" />;
            case 'Completed': return <CheckCircle size={14} color="#374151" />;
            case 'Cancelled': return <XCircle size={14} color="#991B1B" />;
            default: return <Clock size={14} color="#374151" />;
        }
    };

    const formatDate = (dateString: string) => {
        try {
            const date = new Date(dateString);
            if (isNaN(date.getTime())) return 'Recently';
            return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        } catch (e) {
            return 'Recently';
        }
    };

    // Host starts a chat with a guest who has paid for an order.
    const handleMessageGuest = useCallback(async (guestId?: string) => {
        if (!guestId) return;
        try {
            const conversationId = await openConversationWithGuest(guestId);
            router.push(`/messages/${conversationId}`);
        } catch (e) {
            Alert.alert("Couldn't open the chat", 'Please check your connection and try again.');
        }
    }, [router]);

    // ---- COOK MODE BOOKING CARD ----
    // The host's pill, by the same steps the guest sees (old Cooking / Ready bookings count as confirmed)
    const bookingLook = (status: string, eventAt: Date | null, noShow?: boolean) => {
        if (noShow) return { label: 'No-show', bg: palette.inkWash, border: 'rgba(86,66,59,0.2)', color: palette.inkSoft };
        const shown = displayStatusFor(status, eventAt);
        switch (shown) {
            case 'New': return { label: 'Needs your reply', bg: '#FFF4E0', border: '#F2D9A8', color: '#9A5B00' };
            case 'Accepted': return { label: 'Confirmed', bg: '#FFF1EC', border: 'rgba(194, 83, 39,0.35)', color: palette.accent };
            case 'Ready': return { label: hasStarted(eventAt) ? 'Happening now' : 'Today', bg: '#F0FFF8', border: '#B2DFCC', color: '#006A3C' };
            case 'Completed': return { label: 'Completed', bg: '#F0FFF8', border: '#B2DFCC', color: '#006A3C' };
            case 'Cancelled': return { label: 'Declined', bg: '#FDEDED', border: '#F2C2C2', color: '#B3261E' };
            default: return { label: status, bg: palette.surface, border: palette.skeleton, color: palette.muted };
        }
    };

    const renderCookOrderItem = useCallback(({ item }: { item: Order }) => {
        const isUpdating = updatingId === item.id;
        const first = item.order_items[0];
        const listing = first?.listings;
        const eventAt = parseEventAt(listing?.order_deadline);
        const look = bookingLook(item.status, eventAt, item.no_show);
        const arrivedRaw = item.checked_in_at ? new Date(item.checked_in_at) : null;
        const arrivedAt = arrivedRaw && !isNaN(arrivedRaw.getTime()) ? arrivedRaw : null;
        const started = hasStarted(eventAt);
        const seats = item.order_items.reduce((n, oi) => n + (oi.quantity || 1), 0);
        const extra = item.order_items.length - 1;
        const guestName = item.eater?.full_name || 'Guest';
        const when = listing?.order_deadline ? new Date(listing.order_deadline) : null;
        const whenLabel = when && !isNaN(when.getTime()) ? format(when, 'EEE, MMM d • h:mm a') : formatDate(item.created_at);
        const seatLabel = `${seats} ${seats === 1 ? 'Seat' : 'Seats'}`;
        const canMessage = item.payment_status === 'success' && item.status !== 'Cancelled' && !!item.user_id;

        return (
            <View style={{ backgroundColor: palette.surface, marginHorizontal: 24, marginBottom: 14, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.35)', shadowColor: palette.ink, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.15, shadowRadius: 8, elevation: 1 }}>
                {/* Guest, seats and amount */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    {item.eater?.avatar_url ? (
                        <Image source={{ uri: item.eater.avatar_url }} style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: palette.accent, backgroundColor: palette.canvas }} />
                    ) : (
                        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFF1EC', borderWidth: 2, borderColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}>
                            <User size={20} color={palette.accent} />
                        </View>
                    )}
                    <View style={{ flex: 1 }}>
                        <Text numberOfLines={1} style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink }}>{guestName}</Text>
                        <Text numberOfLines={1} style={{ ...type.meta, color: palette.inkSoft, marginTop: 2 }}>{seatLabel} • {whenLabel}</Text>
                    </View>
                    <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.accent }}>{item.payment_method === 'free' ? 'Free' : formatMoney(item.total, orderCurrency(item), 2)}</Text>
                </View>

                {/* Event */}
                <Text numberOfLines={2} style={{ ...type.body, fontFamily: fonts.semibold, color: palette.ink, marginTop: 12 }}>
                    {listing?.title || 'Event'}{extra > 0 ? `  + ${extra} more` : ''}
                </Text>

                {/* Status and payment */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
                    <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 9999, backgroundColor: look.bg, borderWidth: 1, borderColor: look.border }}>
                        <Text style={{ ...type.micro, color: look.color }}>{look.label}</Text>
                    </View>
                    {item.payment_status === 'success' && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 9999, backgroundColor: '#F0FFF8', borderWidth: 1, borderColor: '#B2DFCC' }}>
                            <CheckCircle size={11} color="#006A3C" />
                            <Text style={{ ...type.micro, color: '#006A3C' }}>{item.payment_method === 'free' ? 'Free · no payment needed' : 'Paid'}</Text>
                        </View>
                    )}
                </View>

                {/* What the guest told you (allergies, requests) */}
                {!!item.notes && (
                    <View style={{ backgroundColor: '#FFF1EC', borderRadius: 12, padding: 12, marginTop: 12, borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.25)' }}>
                        <Text style={{ ...type.micro, color: palette.accent, letterSpacing: 0.8, marginBottom: 3 }}>GUEST NOTE</Text>
                        <Text style={{ ...type.body, color: palette.ink, fontStyle: 'italic' }}>"{item.notes}"</Text>
                    </View>
                )}

                {item.status === 'New' && (
                    <Text style={{ ...type.meta, color: '#9A5B00', marginTop: 12 }}>
                        Booked {formatDistanceToNow(new Date(item.created_at))} ago · accept by {replyByLabel(replyBy(item.created_at, eventAt))} or it expires and the guest is refunded
                    </Text>
                )}
                {item.status === 'Cancelled' && item.cancellation_reason === 'host_no_reply' && (
                    <Text style={{ ...type.meta, color: palette.inkSoft, marginTop: 12 }}>
                        Expired: it wasn't accepted in time. The guest was refunded and the seats went back on sale.
                    </Text>
                )}

                {/* Decline / Accept */}
                {item.status === 'New' && (
                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                        <TouchableOpacity
                            onPress={() => handleReject(item.id)}
                            disabled={isUpdating}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                            style={{ flex: 1, paddingVertical: 13, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(61, 37, 30, 0.3)', alignItems: 'center' }}
                        >
                            <Text style={{ ...type.body, fontFamily: fonts.bold, color: palette.inkSoft }}>Decline</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            onPress={() => handleAccept(item.id)}
                            disabled={isUpdating}
                            activeOpacity={0.85}
                            accessibilityRole="button"
                            style={{ flex: 1.5, paddingVertical: 13, borderRadius: 12, backgroundColor: palette.accent, alignItems: 'center', opacity: isUpdating ? 0.7 : 1 }}
                        >
                            {isUpdating ? (
                                <ActivityIndicator size="small" color="white" />
                            ) : (
                                <Text style={{ ...type.body, fontFamily: fonts.bold, color: 'white' }}>Accept ({seatLabel})</Text>
                            )}
                        </TouchableOpacity>
                    </View>
                )}

                {/* Once confirmed there's nothing to do: the booking finishes by itself. After the start the host can finish it
                    early or mark a guest who didn't come. */}
                {/* Scanned in at the door (the guest's pass QR): they're here, so the No-show button goes away. */}
                {CONFIRMED_STATUSES.includes(item.status) && !!arrivedAt && (
                    <View style={{ marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, backgroundColor: 'rgba(194, 83, 39,0.08)' }}>
                        <UserCheck size={16} color={palette.accent} strokeWidth={2.5} />
                        <Text style={{ ...type.meta, fontFamily: fonts.bold, color: palette.ink, flex: 1 }}>
                            Arrived at {format(arrivedAt, 'h:mm a')}
                        </Text>
                    </View>
                )}
                {/* At the door: take a photo of the guest's pass QR to check them in */}
                {CONFIRMED_STATUSES.includes(item.status) && !arrivedAt && (
                    <TouchableOpacity
                        onPress={() => handleCheckIn(item.id, guestName)}
                        disabled={isUpdating}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        accessibilityLabel={`Check in ${guestName} by scanning their pass`}
                        style={{ marginTop: 14, paddingVertical: 13, borderRadius: 12, borderWidth: 2, borderColor: palette.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: isUpdating ? 0.7 : 1 }}
                    >
                        {isUpdating ? <ActivityIndicator size="small" color={palette.accent} /> : <ScanLine size={18} color={palette.accent} strokeWidth={2.5} />}
                        <Text style={{ ...type.body, fontFamily: fonts.bold, color: palette.accent }}>Check in · scan pass</Text>
                    </TouchableOpacity>
                )}
                {CONFIRMED_STATUSES.includes(item.status) && (
                    !started ? (arrivedAt ? null :
                        <View style={{ marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, backgroundColor: 'rgba(194, 83, 39,0.08)' }}>
                            <Check size={16} color={palette.accent} strokeWidth={2.5} />
                            <Text style={{ ...type.meta, color: palette.ink, flex: 1 }}>
                                All set. This booking finishes by itself after the dinner{eventAt ? `, around ${format(autoCompletesAt(eventAt), 'h:mm a')} on ${format(eventAt, 'EEE, MMM d')}` : ''}.
                            </Text>
                        </View>
                    ) : item.no_show ? (
                        <View style={{ marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, backgroundColor: palette.inkWash }}>
                            <UserX size={16} color={palette.inkSoft} />
                            <Text style={{ ...type.meta, color: palette.ink, flex: 1 }}>Marked as a no-show. They won't be asked to review.</Text>
                            <TouchableOpacity onPress={() => setNoShow(item.id, false)} disabled={isUpdating} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button">
                                {isUpdating ? <ActivityIndicator size="small" color={palette.accent} /> : <Text style={{ ...type.meta, fontFamily: fonts.bold, color: palette.accent }}>Undo</Text>}
                            </TouchableOpacity>
                        </View>
                    ) : (
                        <>
                            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                                {!arrivedAt && <TouchableOpacity
                                    onPress={() => handleNoShow(item.id, guestName.split(' ')[0])}
                                    disabled={isUpdating}
                                    activeOpacity={0.8}
                                    accessibilityRole="button"
                                    style={{ flex: 1, paddingVertical: 13, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(61, 37, 30, 0.3)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                                >
                                    <UserX size={16} color={palette.inkSoft} />
                                    <Text style={{ ...type.body, fontFamily: fonts.bold, color: palette.inkSoft }}>No-show</Text>
                                </TouchableOpacity>}
                                <TouchableOpacity
                                    onPress={() => handleCompleteNow(item.id, eventAt)}
                                    disabled={isUpdating}
                                    activeOpacity={0.85}
                                    accessibilityRole="button"
                                    style={{ flex: 1.5, paddingVertical: 13, borderRadius: 12, backgroundColor: palette.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, opacity: isUpdating ? 0.7 : 1 }}
                                >
                                    {isUpdating ? <ActivityIndicator size="small" color="white" /> : <><Check size={18} color="white" /><Text style={{ ...type.body, fontFamily: fonts.bold, color: 'white' }}>Finish now</Text></>}
                                </TouchableOpacity>
                            </View>
                            {!!eventAt && (
                                <Text style={{ ...type.micro, color: palette.muted, marginTop: 8, textAlign: 'center' }}>
                                    Finishes by itself at {format(autoCompletesAt(eventAt), 'h:mm a')}
                                </Text>
                            )}
                        </>
                    )
                )}

                {canMessage && (
                    <TouchableOpacity
                        onPress={() => handleMessageGuest(item.user_id)}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        style={{ marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 11, borderRadius: 12, borderWidth: 1, borderColor: palette.accent }}
                    >
                        <MessageCircle size={16} color={palette.accent} />
                        <Text style={{ ...type.body, fontFamily: fonts.bold, color: palette.accent }}>
                            Message {item.eater?.full_name?.split(' ')[0] || 'guest'}
                        </Text>
                    </TouchableOpacity>
                )}
            </View>
        );
    }, [updatingId, handleReject, handleAccept, handleCompleteNow, handleNoShow, handleMessageGuest]);

    // ---- EATER MODE ORDER CARD ----
    const renderEaterOrderItem = useCallback(({ item }: { item: Order }) => {
        const firstItem = item.order_items[0];
        const listing = firstItem?.listings;
        const cook = listing?.profiles;
        const otherItemsCount = item.order_items.length - 1;
        const eventAt = parseEventAt(listing?.order_deadline);
        const eventTiming = bookingTiming(eventAt);
        // What the guest sees: Confirmed until close to the start, then Doors open (set by the clock, not by the host)
        const shown = displayStatusFor(item.status, eventAt);
        const confirmedForLater = shown === 'Accepted';

        // History: a compact, flat row with a coloured status pill, so past bookings read at a glance and look clearly
        // different from the raised Upcoming cards. Tapping still opens Seat details.
        if (activeTab === 'history') {
            const cancelled = item.status === 'Cancelled';
            const missed = item.status === 'Completed' && !!item.no_show;
            const pill = cancelled
                ? { label: 'Cancelled', color: '#B3261E', bg: 'rgba(179, 38, 30, 0.1)' }
                : missed
                    ? { label: 'Missed', color: palette.inkSoft, bg: palette.inkWash }
                    : { label: 'Completed', color: '#007A33', bg: 'rgba(0, 122, 51, 0.1)' };
            const reason = cancelled ? cancelReasonLabel(item.cancellation_reason) : null;
            const rated = !!listing?.id && myRatings[String(listing.id)] !== undefined;
            const refund = cancelled ? refundLine(item.refund_status, item.refund_amount ?? item.total, orderCurrency(item)) : null;
            const hostName = cook?.kitchen_name || cook?.full_name || 'Your host';
            return (
                <TouchableOpacity
                    onPress={() => router.push(`/order/${item.id}`)}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={`${listing?.title || 'Booking'}, ${reason && reason !== 'Cancelled' ? reason : pill.label}. View booking details`}
                    style={{ marginHorizontal: 24, marginBottom: 10, padding: 12, borderRadius: 18, backgroundColor: palette.surface, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.18)', flexDirection: 'row', alignItems: 'center', gap: 12 }}
                >
                    <View style={{ width: 60, height: 60, borderRadius: 14, overflow: 'hidden', backgroundColor: palette.skeleton, opacity: cancelled ? 0.5 : 1 }}>
                        <Image source={getDishImage(listing?.title ?? '', listing?.image)} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                    </View>
                    <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                            <Text style={{ ...type.cardTitleSmall, color: palette.ink, flex: 1 }}>{listing?.title || 'Booking'}</Text>
                            <Text style={{ ...type.cardTitleSmall, color: cancelled ? palette.muted : palette.ink, textDecorationLine: cancelled ? 'line-through' : 'none' }}>
                                {item.payment_method === 'free' ? 'Free' : formatMoney(item.total, orderCurrency(item), 2)}
                            </Text>
                        </View>
                        <Text style={{ ...type.meta, color: palette.muted, marginTop: 2 }}>
                            {hostName}{eventAt ? ` · ${format(eventAt, 'EEE d MMM')}` : ''}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                            <View style={{ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 9999, backgroundColor: pill.bg, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: pill.color }} />
                                <Text style={{ ...type.micro, fontFamily: fonts.bold, color: pill.color }}>{pill.label}</Text>
                            </View>
                            {!!reason && reason !== 'Cancelled' && (
                                <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: palette.inkSoft }}>{reason}</Text>
                            )}
                            {item.status === 'Completed' && !missed && (rated ? (
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 1 }}>
                                    {[1, 2, 3, 4, 5].map((n) => (
                                        <Star key={n} size={11} color={palette.accent} fill={n <= myRatings[String(listing!.id)] ? palette.accent : 'transparent'} />
                                    ))}
                                </View>
                            ) : (
                                <View style={{ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 9999, backgroundColor: 'rgba(194, 83, 39, 0.12)', flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                    <Star size={11} color={palette.accent} fill={palette.accent} />
                                    <Text style={{ ...type.micro, fontFamily: fonts.bold, color: palette.accent }}>Rate it</Text>
                                </View>
                            ))}
                        </View>
                        {!!refund && <Text style={{ ...type.meta, color: palette.inkSoft, marginTop: 4 }}>{refund}</Text>}
                    </View>
                    <ChevronRight size={18} color={palette.muted} />
                </TouchableOpacity>
            );
        }

        return (
            <TouchableOpacity
                className="bg-surface mx-6 mb-4 rounded-3xl p-4 active:scale-[0.98]"
                style={activeTab === 'passes'
                    // Upcoming seats stand out: a warm orange edge and a deeper, softer lift than the history cards
                    ? { borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.3)', shadowColor: palette.accent, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.18, shadowRadius: 14, elevation: 5 }
                    : { shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.09, shadowRadius: 8, elevation: 2 }}
                activeOpacity={0.9}
                onPress={() => router.push(`/order/${item.id}`)}
                accessibilityRole="button"
                accessibilityLabel={`View booking details for ${listing?.title || 'your booking'}`}
            >
                {/* Header: Cook Info & Status */}
                <View className="flex-row justify-between items-start mb-4">
                    <View className="flex-row items-center gap-3">
                        <View className="w-10 h-10 bg-gray-100 rounded-full overflow-hidden border border-gray-100">
                            {cook?.kitchen_image_url || cook?.avatar_url ? (
                                <Image source={{ uri: (cook.kitchen_image_url || cook.avatar_url) ?? undefined }} className="w-full h-full" />
                            ) : (
                                <View className="w-full h-full items-center justify-center" style={{ backgroundColor: 'rgba(214, 90, 49, 0.1)' }}>
                                    <ChefHat size={20} color="#D65A31" />
                                </View>
                            )}
                        </View>
                        <View>
                            <Text className="font-bold text-text-main font-sans-bold text-base">{cook?.kitchen_name || cook?.full_name || 'Unknown Host'}</Text>
                            <Text className="text-xs text-text-sub" style={{ fontFamily: 'PlusJakartaSans_600SemiBold' }}>{eventAt ? formatEventHero(eventAt) : formatDate(item.created_at)}</Text>
                        </View>
                    </View>

                    <View className={`px-2.5 py-1 rounded-full flex-row items-center gap-1 ${getStatusColor(item.no_show ? 'Missed' : shown).split(' ')[0]}`}>
                        {getStatusIcon(item.no_show ? 'Missed' : shown)}
                        <Text className={`text-xs font-bold font-sans-bold ${getStatusColor(item.no_show ? 'Missed' : shown).split(' ')[1]}`}>
                            {guestStatusLabel(shown, item.no_show, item.cancellation_reason)}
                        </Text>
                    </View>
                </View>

                {/* Divider Line */}
                <View className="h-[1px] bg-gray-50 w-full mb-4" />

                {/* Items Summary */}
                <View className="flex-row gap-4 mb-4">
                    {/* Outer view carries the shadow (it can't show on a view that clips its children); the inner one clips the photo and draws the thin outline */}
                    <View style={{ width: 76, height: 76, borderRadius: 18, backgroundColor: palette.surface, shadowColor: palette.accent, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.28, shadowRadius: 8, elevation: 5 }}>
                        <View className="bg-gray-100 overflow-hidden" style={{ width: 76, height: 76, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.4)' }}>
                            <Image source={getDishImage(listing?.title ?? '', listing?.image)} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                        </View>
                    </View>
                    <View className="flex-1 justify-center">
                        <Text className="text-text-main text-base h-auto" style={{ fontFamily: 'PlusJakartaSans_700Bold' }} numberOfLines={2}>
                            {listing?.title || 'Unknown Item'}
                        </Text>
                        {otherItemsCount > 0 && (
                            <Text className="text-text-sub text-sm font-sans mt-0.5">
                                + {otherItemsCount} other item{otherItemsCount > 1 ? 's' : ''}
                            </Text>
                        )}
                        <Text className="text-clay-primary font-bold font-sans-bold mt-1">
                            {item.payment_method === 'free' ? 'Free' : formatMoney(item.total, orderCurrency(item), 2)}
                        </Text>
                        {item.payment_status === 'success' && (
                            <View className="flex-row items-center gap-1 mt-1">
                                <CheckCircle size={12} color="#9B8B84" />
                                <Text className="text-[10px] font-bold font-sans-bold" style={{ color: '#9B8B84' }}>{item.payment_method === 'free' ? 'No payment needed' : 'Paid'}</Text>
                            </View>
                        )}
                        {item.status === 'Cancelled' && !!refundLine(item.refund_status, item.refund_amount ?? item.total) && (
                            <Text style={{ ...type.meta, color: palette.inkSoft, marginTop: 4 }}>{refundLine(item.refund_status, item.refund_amount ?? item.total)}</Text>
                        )}
                        {/* Already rated this event: say so, so nobody looks for a way to rate it again */}
                        {item.status === 'Completed' && !!listing?.id && myRatings[String(listing.id)] !== undefined && (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 6 }}>
                                <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: palette.ink, marginRight: 4 }}>You rated</Text>
                                {[1, 2, 3, 4, 5].map((n) => (
                                    <Star key={n} size={12} color={palette.accent} fill={n <= myRatings[String(listing.id)] ? palette.accent : 'transparent'} />
                                ))}
                            </View>
                        )}
                    </View>
                </View>

                {/* Footer / Actions - Only for paid passes that are still upcoming */}
                {activeTab === 'passes' && (
                    <View className="mt-2 rounded-xl p-3 flex-row items-center gap-3" style={{ backgroundColor: 'rgba(250, 249, 246, 0.5)' }}>
                        {item.status === 'New' && (
                            <>
                                <ActivityIndicator size="small" color="#D65A31" />
                                <Text className="text-text-sub text-xs font-sans italic flex-1">
                                    {/* The host has until this time to accept (lib/booking.ts replyBy); after that the booking expires and is refunded */}
                                    {`The host has until ${replyByLabel(replyBy(item.created_at, eventAt))} to confirm your booking. If they don't, it's cancelled and you get a full refund.`}
                                </Text>
                            </>
                        )}
                        {confirmedForLater && (
                            <>
                                <Check size={16} color={palette.accent} />
                                <Text className="text-xs font-bold font-sans-bold flex-1" style={{ color: palette.ink }}>
                                    {eventAt ? `Confirmed • ${formatEventShort(eventAt)}` : 'Your host confirmed your booking'}
                                </Text>
                            </>
                        )}
                        {shown === 'Ready' && (
                            <>
                                <DoorOpen size={16} color={palette.accent} />
                                <Text className="text-xs font-bold font-sans-bold flex-1" style={{ color: palette.ink }}>
                                    {eventTiming.isFuture ? 'Doors open soon · Tap for directions' : 'Doors are open · Tap for directions'}
                                </Text>
                            </>
                        )}
                        {!!eventAt && eventTiming.isFuture && ['New', ...CONFIRMED_STATUSES].includes(item.status) && (
                            <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 9999, backgroundColor: 'rgba(194, 83, 39, 0.12)' }}>
                                <Text className="text-xs font-bold font-sans-bold" style={{ color: '#9C3F12' }}>{countdownLabel(eventAt)}</Text>
                            </View>
                        )}
                    </View>
                )}

                {/* A clear way in: the whole card opens the booking, and this row says so */}
                <View style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(221, 193, 182, 0.6)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ fontFamily: 'PlusJakartaSans_700Bold', fontSize: 14, color: '#C25327' }}>View booking details</Text>
                    <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}>
                        <ChevronRight size={18} color="#FFFFFF" strokeWidth={2.75} />
                    </View>
                </View>
            </TouchableOpacity>
        );
    }, [updatingId, activeTab, router, myRatings]);

    const tabList = isCookMode
        ? [
            { key: 'pending', label: 'Pending', count: orders.filter(o => o.status === 'New').length },
            { key: 'confirmed', label: 'Confirmed', count: orders.filter(o => CONFIRMED_STATUSES.includes(o.status)).length },
            { key: 'history', label: 'History', count: 0 },
        ]
        : [
            { key: 'topay', label: 'To pay', count: waitingSeats },
            { key: 'passes', label: 'Upcoming', count: 0 },
            // the number of finished tables waiting for a review, so the History tab says where the reminder is
            { key: 'history', label: 'History', count: pendingReviews.length },
        ];

    return (
        <SafeAreaView className="flex-1 bg-warm-cream" edges={['bottom']}>
            <View className="flex-1 bg-warm-cream">
            {/* Header */}
            <ScreenHeader
                title={isCookMode ? 'Guest Bookings' : 'Your Seats'}
                subtitle={isCookMode ? 'Review guest bookings and manage seats' : 'Manage your seats at upcoming and past gatherings'}
            >
                <View style={{ flexDirection: 'row', padding: 4, borderRadius: 14, backgroundColor: palette.canvas }}>
                    {tabList.map(t => {
                        const active = activeTab === t.key;
                        return (
                            <TouchableOpacity
                                key={t.key}
                                onPress={() => setActiveTab(t.key)}
                                activeOpacity={0.8}
                                accessibilityRole="button"
                                accessibilityState={{ selected: active }}
                                style={{ flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 6, backgroundColor: active ? palette.accent : 'transparent' }}
                            >
                                <Text style={{ ...type.body, fontFamily: active ? fonts.bold : fonts.semibold, color: active ? 'white' : palette.inkSoft }}>{t.label}</Text>
                                {t.count > 0 && (
                                    <View style={{ minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, backgroundColor: active ? 'white' : palette.accent, alignItems: 'center', justifyContent: 'center' }}>
                                        <Text style={{ fontFamily: fonts.bold, fontSize: 10, lineHeight: 13, color: active ? palette.accent : 'white' }}>{t.count}</Text>
                                    </View>
                                )}
                            </TouchableOpacity>
                        );
                    })}
                </View>
            </ScreenHeader>

            {/* List */}
            {loading ? (
                <View className="flex-1 items-center justify-center">
                    <ActivityIndicator size="large" color="#D65A31" />
                </View>
            ) : (
                <FlatList
                    data={filteredOrders}
                    renderItem={isCookMode ? renderCookOrderItem : renderEaterOrderItem}
                    keyExtractor={(item) => item.id.toString()}
                    contentContainerStyle={{ paddingVertical: 20 }}
                    ListHeaderComponent={isCookMode ? (
                        // The door scanner: confirmed guests' passes are checked in with the camera, inside the app.
                        // Hidden on app builds that don't have the camera yet; the Check in button on each booking still works.
                        canScanPasses && activeTab === 'confirmed' && filteredOrders.length > 0 ? (
                            <TouchableOpacity
                                onPress={() => router.push('/scan')}
                                activeOpacity={0.85}
                                accessibilityRole="button"
                                style={{ marginHorizontal: 20, marginBottom: 16, backgroundColor: palette.accent, borderRadius: 9999, paddingVertical: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}
                            >
                                <ScanLine size={20} color="#FFFFFF" strokeWidth={2.5} />
                                <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: '#FFFFFF' }}>Scan guest passes</Text>
                            </TouchableOpacity>
                        ) : null
                    ) : (
                        <>
                        {/* Finished tables live under History, so the "How was it?" reminder sits there too */}
                        {activeTab === 'history' && pendingReviews.length > 0 && (
                            <ReviewReminderCard
                                item={pendingReviews[0]}
                                more={pendingReviews.length - 1}
                                onDismiss={() => dismissReview(pendingReviews[0].orderId)}
                            />
                        )}
                        {/* Seats reserved but not paid: one card each, so a seat the guest no longer wants can be removed here */}
                        {activeTab === 'topay' && cartItems.map((c: CartItem) => (
                            <View key={c.id} style={{ marginHorizontal: 20, marginBottom: 12, padding: 14, borderRadius: 18, backgroundColor: palette.surface, borderWidth: 1.5, borderColor: 'rgba(194, 83, 39, 0.35)' }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                                    <View style={{ width: 60, height: 60, borderRadius: 14, overflow: 'hidden', backgroundColor: palette.skeleton }}>
                                        <Image source={getDishImage(c.name, c.image)} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={{ ...type.cardTitleSmall, color: palette.ink }}>{c.name}</Text>
                                        <Text style={{ ...type.meta, color: palette.muted, marginTop: 2 }}>
                                            {c.cookName ? `${c.cookName} · ` : ''}{c.quantity} {c.quantity === 1 ? 'seat' : 'seats'} · {formatMoney(c.price * (c.quantity || 1), itemCurrency(c), 2)}
                                        </Text>
                                        <Text style={{ ...type.micro, color: palette.accent, marginTop: 4 }}>Not booked yet: pay to keep your seat</Text>
                                    </View>
                                </View>
                                <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                                    <TouchableOpacity
                                        onPress={() => Alert.alert('Remove this seat?', `${c.name} isn't booked yet, so you won't be charged.`, [
                                            { text: 'Keep it', style: 'cancel' },
                                            { text: 'Remove', style: 'destructive', onPress: () => removeFromCart(c.id) },
                                        ])}
                                        activeOpacity={0.8}
                                        accessibilityRole="button"
                                        accessibilityLabel={`Remove ${c.name}`}
                                        style={{ flex: 1, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(61, 37, 30, 0.3)', alignItems: 'center' }}
                                    >
                                        <Text style={{ ...type.body, fontFamily: fonts.bold, color: palette.inkSoft }}>Remove</Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        onPress={() => router.push('/cart')}
                                        activeOpacity={0.85}
                                        accessibilityRole="button"
                                        accessibilityLabel={`Pay for ${c.name}`}
                                        style={{ flex: 1.5, paddingVertical: 12, borderRadius: 12, backgroundColor: palette.accent, alignItems: 'center' }}
                                    >
                                        <Text style={{ ...type.body, fontFamily: fonts.bold, color: palette.surface }}>Pay now</Text>
                                    </TouchableOpacity>
                                </View>
                            </View>
                        ))}
                        </>
                    )}
                    initialNumToRender={10}
                    maxToRenderPerBatch={10}
                    windowSize={5}
                    removeClippedSubviews={true}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#D65A31" colors={["#D65A31"]} />}
                    ListEmptyComponent={() => {
                        if (activeTab === 'topay' && waitingSeats > 0) return null; // the payment card above is the content
                        const copy = isCookMode
                            ? activeTab === 'pending'
                                ? { title: 'No pending bookings', text: 'New seat requests from guests for your upcoming events will appear here.', cta: 'View Upcoming Host Days' }
                                : activeTab === 'confirmed'
                                    ? { title: 'No confirmed guests yet', text: 'Bookings you accept will be listed here until the event is done.' }
                                    : { title: 'No past bookings', text: 'Completed and declined bookings will show up here.' }
                            : activeTab === 'topay'
                                ? { title: 'Nothing to pay', text: 'Seats you reserve but haven\'t paid for yet will wait for you here.' }
                                : activeTab === 'passes'
                                    ? { title: 'No seats yet', text: 'Hungry? Explore local hosts and reserve your first seat!', cta: 'Find Food' }
                                    : { title: 'No past seats', text: "Seats you've used or cancelled will show up here.", cta: undefined };
                        return (
                            <View style={{ alignItems: 'center', justifyContent: 'center', paddingVertical: 70, paddingHorizontal: 40 }}>
                                <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: '#FFF1EC', borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.35)', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
                                    <ShoppingBag size={32} color={palette.accent} />
                                </View>
                                <Text style={{ ...type.section, color: palette.ink, marginBottom: 6, textAlign: 'center' }}>{copy.title}</Text>
                                <Text style={{ ...type.body, color: palette.muted, textAlign: 'center', marginBottom: copy.cta ? 22 : 0 }}>{copy.text}</Text>
                                {!!copy.cta && (
                                    <TouchableOpacity
                                        onPress={() => router.push(isCookMode ? '/(tabs)/profile' : '/(tabs)')}
                                        activeOpacity={0.85}
                                        accessibilityRole="button"
                                        style={{ backgroundColor: palette.accent, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 12 }}
                                    >
                                        <Text style={{ ...type.body, fontFamily: fonts.bold, color: 'white' }}>{copy.cta}</Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                        );
                    }}
                />
            )}
            </View>

            <ProcessLoader 
                visible={refreshing} 
                message="Updating Orders..."
            />
        </SafeAreaView>
    );
}
