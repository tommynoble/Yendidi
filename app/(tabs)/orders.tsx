import React, { useEffect, useState, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { View, Text, FlatList, TouchableOpacity, ActivityIndicator, RefreshControl, Alert } from 'react-native';
import { Image } from '@/components/AppImage';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '@/lib/supabase';
import { getLocalUser } from '@/lib/currentUser';
import { useRouter, useFocusEffect } from 'expo-router';
import { MessageCircle, Clock, CheckCircle, ChefHat, ShoppingBag, ChevronRight, XCircle, Flame, Utensils, Check, X, CookingPot, User, Star } from 'lucide-react-native';
import { useAppStore } from '@/lib/store';
import { getDishImage } from '@/constants/Images';
import ProcessLoader from '@/components/ProcessLoader';
import { palette, type, fonts } from '@/constants/theme';
import { openConversationWithGuest } from '@/lib/messaging';
import { parseEventAt, bookingTiming, formatEventShort, formatEventHero, countdownLabel } from '@/lib/booking';
import { format, formatDistanceToNow } from 'date-fns';
import ScreenHeader from '@/components/ScreenHeader';
import KitchenPotIcon from '@/components/KitchenPotIcon';
import ReviewReminderCard from '@/components/ReviewReminderCard';
import { usePendingReviews } from '@/lib/usePendingReviews';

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

const NEXT_STATUS: Record<string, string> = {
    'Accepted': 'Cooking',
    'Cooking': 'Ready',
    'Ready': 'Completed',
};

export default function OrdersScreen() {
    const router = useRouter();
    const { isCookMode, cartItems } = useAppStore();
    // Seats a guest reserved but hasn't paid for yet (they closed checkout, or left the listing page).
    const waitingSeats = cartItems.reduce((n, i) => n + (i.quantity || 1), 0);
    const waitingTotal = cartItems.reduce((sum, i) => sum + i.price * (i.quantity || 1), 0);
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
    const hostConfirmedCount = orders.filter(o => ['Accepted', 'Cooking', 'Ready'].includes(o.status)).length;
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
        Alert.alert('Accept Booking', 'Confirm these seats and start preparing?', [
            { text: 'Not Yet', style: 'cancel' },
            { text: 'Accept', onPress: () => updateOrderStatus(orderId, 'Accepted') },
        ]);
    };

    const handleReject = (orderId: string) => {
        Alert.alert('Decline Booking', 'This booking is already paid. Declining cancels it, and the guest is not refunded automatically yet, so message them to sort it out. Decline anyway?', [
            { text: 'Keep', style: 'cancel' },
            { text: 'Decline', style: 'destructive', onPress: () => updateOrderStatus(orderId, 'Cancelled') },
        ]);
    };

    const handleAdvance = (orderId: string, currentStatus: string, eventAt?: Date | null) => {
        const next = NEXT_STATUS[currentStatus];
        if (!next) return;

        if (next === 'Completed' && eventAt && eventAt.getTime() > Date.now()) {
            Alert.alert('Not yet', `This gathering is on ${formatEventShort(eventAt)}. You can complete the booking once it has started.`);
            return;
        }

        // A gathering that is still days away: "ready" would tell the guest to come now, so check first.
        const farOff = !!eventAt && !bookingTiming(eventAt).comeNow;
        const messages: Record<string, string> = {
            'Cooking': farOff
                ? `This gathering is on ${formatEventShort(eventAt as Date)}. Start cooking now?`
                : 'Mark this order as cooking?',
            'Ready': farOff
                ? `This gathering is on ${formatEventShort(eventAt as Date)}. Marking it ready tells your guest their table is set. Do it on the day, or only if you're sure.`
                : 'Let your guest know their table is ready?',
            'Completed': 'Mark this order as completed?',
        };

        Alert.alert('Update Status', messages[next] || `Move to "${next}"?`, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Confirm', onPress: () => updateOrderStatus(orderId, next) },
        ]);
    };

    const filteredOrders = orders.filter(order => {
        if (activeTab === 'pending') return order.status === 'New';
        if (activeTab === 'confirmed') return ['Accepted', 'Cooking', 'Ready'].includes(order.status);
        if (activeTab === 'topay') return false; // unpaid seats live in the cart, not in the orders list
        if (activeTab === 'passes') return ['New', 'Accepted', 'Cooking', 'Ready'].includes(order.status);
        return ['Completed', 'Cancelled'].includes(order.status);
    });

    const getStatusColor = (status: string) => {
        switch (status) {
            case 'New': return 'bg-blue-100 text-blue-800';
            case 'Accepted': return 'bg-yellow-100 text-yellow-800';
            case 'Cooking': return 'bg-orange-100 text-orange-800';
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
            case 'Cooking': return <Flame size={14} color="#9A3412" />;
            case 'Ready': return <Utensils size={14} color="#166534" />;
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
    const bookingLook = (status: string) => {
        switch (status) {
            case 'New': return { label: 'Needs your reply', bg: '#FFF4E0', border: '#F2D9A8', color: '#9A5B00' };
            case 'Accepted': return { label: 'Confirmed', bg: '#FFF1EC', border: 'rgba(194, 83, 39,0.35)', color: palette.accent };
            case 'Cooking': return { label: 'Cooking', bg: '#FFF1EC', border: 'rgba(194, 83, 39,0.35)', color: palette.accent };
            case 'Ready': return { label: 'Ready', bg: '#F0FFF8', border: '#B2DFCC', color: '#006A3C' };
            case 'Completed': return { label: 'Completed', bg: '#F0FFF8', border: '#B2DFCC', color: '#006A3C' };
            case 'Cancelled': return { label: 'Declined', bg: '#FDEDED', border: '#F2C2C2', color: '#B3261E' };
            default: return { label: status, bg: palette.surface, border: palette.skeleton, color: palette.muted };
        }
    };

    const renderCookOrderItem = useCallback(({ item }: { item: Order }) => {
        const isUpdating = updatingId === item.id;
        const look = bookingLook(item.status);
        const first = item.order_items[0];
        const listing = first?.listings;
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
                    <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.accent }}>{item.payment_method === 'free' ? 'Free' : `₵${Number(item.total).toFixed(2)}`}</Text>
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
                        Waiting for your reply · booked {formatDistanceToNow(new Date(item.created_at))} ago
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

                {/* Next step once confirmed */}
                {['Accepted', 'Cooking', 'Ready'].includes(item.status) && (
                    <TouchableOpacity
                        onPress={() => handleAdvance(item.id, item.status, parseEventAt(listing?.order_deadline))}
                        disabled={isUpdating}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        style={{ marginTop: 14, paddingVertical: 13, borderRadius: 12, backgroundColor: palette.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: isUpdating ? 0.7 : 1 }}
                    >
                        {isUpdating ? (
                            <ActivityIndicator size="small" color="white" />
                        ) : (
                            <>
                                {item.status === 'Accepted' && <><CookingPot size={18} color="white" /><Text style={{ ...type.body, fontFamily: fonts.bold, color: 'white' }}>Start Cooking</Text></>}
                                {item.status === 'Cooking' && <><CheckCircle size={18} color="white" /><Text style={{ ...type.body, fontFamily: fonts.bold, color: 'white' }}>Mark Ready</Text></>}
                                {item.status === 'Ready' && <><Check size={18} color="white" /><Text style={{ ...type.body, fontFamily: fonts.bold, color: 'white' }}>Complete Booking</Text></>}
                            </>
                        )}
                    </TouchableOpacity>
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
    }, [updatingId, handleReject, handleAccept, handleAdvance, handleMessageGuest]);

    // ---- EATER MODE ORDER CARD ----
    const renderEaterOrderItem = useCallback(({ item }: { item: Order }) => {
        const firstItem = item.order_items[0];
        const listing = firstItem?.listings;
        const cook = listing?.profiles;
        const otherItemsCount = item.order_items.length - 1;
        const eventAt = parseEventAt(listing?.order_deadline);
        const eventTiming = bookingTiming(eventAt);
        // Booked for a day that is still some way off: it's "confirmed", whether or not the host has started preparing.
        const confirmedForLater = !!eventAt && eventTiming.scheduled && !eventTiming.comeNow && ['Accepted', 'Cooking', 'Ready'].includes(item.status);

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

                    <View className={`px-2.5 py-1 rounded-full flex-row items-center gap-1 ${getStatusColor(item.status).split(' ')[0]}`}>
                        {getStatusIcon(item.status)}
                        <Text className={`text-xs font-bold font-sans-bold ${getStatusColor(item.status).split(' ')[1]}`}>
                            {item.status}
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
                            {item.payment_method === 'free' ? 'Free' : `₵${item.total.toFixed(2)}`}
                        </Text>
                        {item.payment_status === 'success' && (
                            <View className="flex-row items-center gap-1 mt-1">
                                <CheckCircle size={12} color="#9B8B84" />
                                <Text className="text-[10px] font-bold font-sans-bold" style={{ color: '#9B8B84' }}>{item.payment_method === 'free' ? 'No payment needed' : 'Paid'}</Text>
                            </View>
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
                                    {eventAt ? `Waiting for host to confirm • ${formatEventShort(eventAt)}` : 'Waiting for cook to accept...'}
                                </Text>
                            </>
                        )}
                        {confirmedForLater && (
                            <>
                                <Check size={16} color={palette.accent} />
                                <Text className="text-xs font-bold font-sans-bold flex-1" style={{ color: palette.ink }}>
                                    Confirmed • {formatEventShort(eventAt as Date)}
                                </Text>
                            </>
                        )}
                        {!confirmedForLater && item.status === 'Accepted' && (
                            <>
                                <KitchenPotIcon size={18} color="#854D0E" />
                                <Text className="text-yellow-700 text-xs font-bold font-sans-bold flex-1">
                                    Your host accepted your booking!
                                </Text>
                            </>
                        )}
                        {!confirmedForLater && item.status === 'Cooking' && (
                            <>
                                <Flame size={16} color="#D65A31" />
                                <Text className="text-clay-primary text-xs font-bold font-sans-bold flex-1">
                                    Your food is being prepared!
                                </Text>
                            </>
                        )}
                        {!confirmedForLater && item.status === 'Ready' && (
                            <>
                                <Utensils size={16} color={palette.accent} />
                                <Text className="text-xs font-bold font-sans-bold flex-1" style={{ color: palette.ink }}>
                                    Your table is ready · Tap for directions
                                </Text>
                            </>
                        )}
                        {!!eventAt && eventTiming.isFuture && ['New', 'Accepted', 'Cooking', 'Ready'].includes(item.status) && (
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
            { key: 'confirmed', label: 'Confirmed', count: orders.filter(o => ['Accepted', 'Cooking', 'Ready'].includes(o.status)).length },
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
                    ListHeaderComponent={isCookMode ? null : (
                        <>
                        {/* Finished tables live under History, so the "How was it?" reminder sits there too */}
                        {activeTab === 'history' && pendingReviews.length > 0 && (
                            <ReviewReminderCard
                                item={pendingReviews[0]}
                                more={pendingReviews.length - 1}
                                onDismiss={() => dismissReview(pendingReviews[0].orderId)}
                            />
                        )}
                        {activeTab === 'topay' && waitingSeats > 0 && (
                        <TouchableOpacity
                            onPress={() => router.push('/cart')}
                            activeOpacity={0.85}
                            accessibilityRole="button"
                            accessibilityLabel={`Complete payment for ${waitingSeats} seat${waitingSeats === 1 ? '' : 's'}`}
                            style={{ marginHorizontal: 20, marginBottom: 16, padding: 16, borderRadius: 16, backgroundColor: 'rgba(194, 83, 39, 0.08)', borderWidth: 1.5, borderColor: palette.accent, flexDirection: 'row', alignItems: 'center', gap: 12 }}
                        >
                            <View style={{ flex: 1 }}>
                                <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink }}>Complete your payment</Text>
                                <Text style={{ ...type.body, color: palette.inkSoft, marginTop: 2 }} numberOfLines={1}>
                                    {waitingSeats} seat{waitingSeats === 1 ? '' : 's'} waiting · GHS {waitingTotal.toFixed(2)}
                                </Text>
                            </View>
                            <View style={{ backgroundColor: palette.accent, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12 }}>
                                <Text style={{ ...type.body, fontFamily: fonts.bold, color: 'white' }}>Pay now</Text>
                            </View>
                        </TouchableOpacity>
                        )}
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
