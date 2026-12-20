import React, { useState, useEffect, useRef } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, Alert, Linking, Modal, TextInput, Animated, Easing, Pressable, KeyboardAvoidingView, Platform } from 'react-native';
import { Image } from '@/components/AppImage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowLeft, MessageCircle, Phone, MapPin, Clock, Star, Check, ChefHat, Navigation, ShieldCheck, CreditCard, Package, Receipt, X, Utensils, Info, Flame, BadgeCheck, Calendar, CalendarCheck, DoorOpen, Ticket, ChevronDown, ChevronUp, ChevronRight, Share2 } from 'lucide-react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { loadEventSpot } from '@/lib/eventLocation';
import { getLocalUser } from '@/lib/currentUser';
import { getDishImage } from '@/constants/Images';
import { palette, type, fonts } from '@/constants/theme';
import KitchenPotIcon from '@/components/KitchenPotIcon';
import { shareReceipt, type ReceiptData } from '@/lib/receiptPdf';
import PaperReceipt from '@/components/PaperReceipt';
import * as WebBrowser from 'expo-web-browser';
import { format } from 'date-fns';
import { openConversationWithHost } from '@/lib/messaging';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { REVIEW_DRAFT_PREFIX } from '@/lib/usePendingReviews';
import { formatMoney } from '@/lib/money';
import PassQr from '@/components/PassQr';
import { checkinUrl, passCodeOf } from '@/lib/checkin';
import { earliestEventAt, bookingTiming, displayStatusFor, tableReadyNow, hasStarted, autoCompletesAt, replyBy, replyByLabel, refundLine, formatEventHero, formatEventTime, formatEventSentence, countdownLabel } from '@/lib/booking';

// Placed -> Confirmed (the host's one tap) -> Doors open (by the clock, on the day) -> Completed (by itself after the dinner).
// See lib/booking.ts. Older bookings that say Cooking or Ready are shown on these same steps.
const STATUS_STEPS = [
    { key: 'New', label: 'Booking placed', icon: Ticket },
    { key: 'Accepted', label: 'Booking confirmed', icon: KitchenPotIcon },
    { key: 'Ready', label: 'Doors open', icon: DoorOpen },
    { key: 'Completed', label: 'Enjoyed & completed', icon: Star },
];

const STATUS_ORDER = ['New', 'Accepted', 'Ready', 'Completed'];

// Same look as the other pages we've built: warm cards with a soft orange outline, peach icon tiles, light field fills.
const CARD_BORDER = 'rgba(194, 83, 39, 0.22)';
const FIELD_FILL = '#FFF8F5';
const FIELD_BORDER = 'rgba(194, 83, 39, 0.14)';
const PEACH = '#FFDBCD';
const JOURNEY_GREEN = '#2F6B54';

function Card({ children, compact }: { children: React.ReactNode; compact?: boolean }) {
    return (
        <View style={{ backgroundColor: palette.surface, borderRadius: 24, borderWidth: 1, borderColor: CARD_BORDER, padding: compact ? 16 : 20, marginHorizontal: 20, marginTop: compact ? 12 : 16, shadowColor: palette.ink, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 10, elevation: 2 }}>
            {children}
        </View>
    );
}

const STEP_CIRCLE = 30;

// A soft ring that swells and fades around a timeline icon, over and over: a quiet cue that there is more to open here.
function PulseRing({ color, size = STEP_CIRCLE }: { color: string; size?: number }) {
    const t = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        const loop = Animated.loop(
            Animated.timing(t, { toValue: 1, duration: 1500, easing: Easing.out(Easing.quad), useNativeDriver: true })
        );
        loop.start();
        return () => loop.stop();
    }, [t]);
    return (
        <Animated.View
            pointerEvents="none"
            style={{
                position: 'absolute', top: 0, left: 0, width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: color,
                opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }),
                transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, 1.9] }) }],
            }}
        />
    );
}

// One line of the booking & payment summary: label on the left, value on the right (or underneath for long text).
function SummaryRow({ label, value, chip, small, stacked, last, big }: { label: string; value: string; chip?: boolean; small?: boolean; stacked?: boolean; last?: boolean; big?: boolean }) {
    return (
        <View
            style={[
                { paddingVertical: 10 },
                !last && { borderBottomWidth: 1, borderBottomColor: 'rgba(194, 83, 39, 0.12)' },
                stacked ? undefined : { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
            ]}
        >
            <Text style={{ fontFamily: fonts.regular, fontSize: 13.5, color: palette.muted, marginBottom: stacked ? 4 : 0 }}>{label}</Text>
            {chip ? (
                <View style={{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: 9999, backgroundColor: '#E9F7EE' }}>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: '#007A33' }}>{value}</Text>
                </View>
            ) : (
                <Text
                    numberOfLines={small ? 1 : undefined}
                    style={{ flexShrink: 1, fontFamily: small ? fonts.medium : fonts.bold, fontSize: big ? 18 : small ? 12 : 14.5, lineHeight: stacked ? 21 : undefined, color: big ? palette.accent : palette.ink, textAlign: stacked ? 'left' : 'right' }}
                >
                    {value}
                </Text>
            )}
        </View>
    );
}

function CardTitle({ icon: Icon, title, right, compact }: { icon?: any; title: string; right?: React.ReactNode; compact?: boolean }) {
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: compact ? 12 : 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {!!Icon && (
                    <View style={{ width: 34, height: 34, borderRadius: 12, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}>
                        <Icon size={18} color={palette.surface} />
                    </View>
                )}
                <Text style={{ fontFamily: fonts.bold, fontSize: 17, color: palette.ink }}>{title}</Text>
            </View>
            {right}
        </View>
    );
}

export default function OrderDetailScreen() {
    const router = useRouter();
    const { id, rate, steps } = useLocalSearchParams<{ id: string; rate?: string; steps?: string }>();
    const queryClient = useQueryClient();
    const [reviewModalVisible, setReviewModalVisible] = useState(false);
    // The review sheet has three steps: 1 = the stars, 2 = the public written review, 3 = an optional private note to the host
    const [reviewStep, setReviewStep] = useState<1 | 2 | 3>(1);
    const [reviewRating, setReviewRating] = useState(0);
    const [reviewComment, setReviewComment] = useState('');
    const [hostNote, setHostNote] = useState('');
    const [submittingReview, setSubmittingReview] = useState(false);
    const [openingChat, setOpeningChat] = useState(false);
    // Opened from an event reminder (?steps=open): show the whole timeline straight away, not just the current step
    const [showAllSteps, setShowAllSteps] = useState(steps === 'open');
    const [receiptOpen, setReceiptOpen] = useState(false);
    const [passOpen, setPassOpen] = useState(false);
    const [policyOpen, setPolicyOpen] = useState(false);

    // Fetch real order data from Supabase
    const { data: order, isLoading, error, refetch } = useQuery({
        queryKey: ['order-detail', id],
        queryFn: async () => {
            const { data, error } = await supabase
                .from('orders')
                .select(`
                    *,
                    order_items (
                        id,
                        quantity,
                        price_at_purchase,
                        listings (
                            id,
                            session_id,
                            title,
                            image,
                            location_text,
                            portions_available,
                            order_deadline,
                            currency,
                            profiles (
                                id,
                                full_name,
                                avatar_url,
                                kitchen_image_url,
                                phone,
                                rating,
                                served_count,
                                location,
                                kitchen_name,
                                id_verified,
                                location_description,
                                latitude,
                                longitude
                            )
                        )
                    )
                `)
                .eq('id', id as string)
                .single();

            if (error) throw error;
            return data;
        },
        enabled: !!id,
    });

    // Your review of this event: one per event, so a review left on another booking of the same event counts too
    const reviewListingId: string | undefined = order?.order_items?.[0]?.listings?.id;
    const { data: existingReview } = useQuery({
        queryKey: ['order-review', id, reviewListingId],
        queryFn: async () => {
            const user = await getLocalUser();
            if (!user) return null;
            const match = reviewListingId ? `order_id.eq.${id},listing_id.eq.${reviewListingId}` : `order_id.eq.${id}`;
            const { data } = await supabase
                .from('reviews')
                .select('*')
                .eq('user_id', user.id)
                .or(match)
                .order('created_at', { ascending: true })
                .limit(1);
            return (data && data[0]) || null;
        },
        enabled: !!id && !!order,
    });

    // Opened from the "How was it?" reminder on the Seats tab (?rate=N): show the review sheet with those stars picked,
    // once, and only for a finished booking that has no review yet.
    const rateHandled = useRef(false);
    useEffect(() => {
        if (rateHandled.current || !rate || !order || existingReview === undefined) return;
        rateHandled.current = true;
        const n = Math.min(5, Math.max(1, Number(rate) || 0));
        if (order.status === 'Completed' && !order.no_show && !existingReview && n > 0) {
            setReviewRating(n);
            setReviewModalVisible(true);
        }
    }, [rate, order, existingReview]);

    // The guest's name for the pass (the person who booked).
    const { data: guestName } = useQuery({
        queryKey: ['order-guest-name', order?.user_id],
        queryFn: async () => {
            const { data } = await supabase.from('profiles').select('full_name').eq('id', order!.user_id).maybeSingle();
            return (data?.full_name as string | null) ?? null;
        },
        enabled: !!order?.user_id,
    });

    // The day and time exactly as the host set them on their host day (cook_sessions), e.g. "2026-12-27T15:00:00".
    // That's the clock at the event, so a guest whose phone is in another time zone still sees 3:00 PM, not their own
    // clock's 8:00 PM. Older listings with no date of their own also read their date from here.
    const sessionId = order?.order_items?.[0]?.listings?.session_id as string | undefined;
    const { data: hostClock } = useQuery({
        queryKey: ['order-session-clock', sessionId],
        queryFn: async () => {
            const { data } = await supabase.from('cook_sessions').select('session_date, start_time').eq('id', sessionId as string).maybeSingle();
            if (!data) return null;
            const clock = `${data.session_date}T${String(data.start_time).slice(0, 8)}`;
            return isNaN(new Date(clock).getTime()) ? null : clock;
        },
        enabled: !!sessionId,
    });

    // Directions go to the event's exact spot (private: readable once the seat is confirmed). Older events, and events
    // whose spot isn't readable, fall back to the host's own pin below.
    const orderListingId = order?.order_items?.[0]?.listings?.id as string | undefined;
    const { data: eventSpot } = useQuery({
        queryKey: ['event-exact-spot-order', orderListingId],
        queryFn: () => loadEventSpot(orderListingId as string),
        enabled: !!orderListingId,
        staleTime: 5 * 60 * 1000,
    });

    // An unfinished review is kept on the phone (stars, words, note and step), so it picks up where it was left,
    // even after closing the app or signing in again. It's deleted once the review is posted.
    // While the guest holds their pass open at the door, look for the host's scan every few seconds, so the QR flips to
    // CHECKED IN by itself and can't be shown again as if it were unused.
    const watchForScan = passOpen && !!order && ['Accepted', 'Cooking', 'Ready'].includes(order.status) && !order.checked_in_at;
    useEffect(() => {
        if (!watchForScan) return;
        const timer = setInterval(() => { refetch(); }, 4000);
        return () => clearInterval(timer);
    }, [watchForScan, refetch]);

    const draftKey = `${REVIEW_DRAFT_PREFIX}${id}`;
    const draftLoaded = useRef(false);
    useEffect(() => {
        if (!id || draftLoaded.current) return;
        draftLoaded.current = true;
        AsyncStorage.getItem(draftKey).then((raw) => {
            if (!raw) return;
            const d = JSON.parse(raw);
            if (d.rating) setReviewRating((r) => r || d.rating);
            if (d.comment) setReviewComment(d.comment);
            if (d.note) setHostNote(d.note);
            if (d.step) setReviewStep(d.step);
        }).catch(() => {});
    }, [id, draftKey]);
    useEffect(() => {
        if (!id || !draftLoaded.current || existingReview) return;
        if (!reviewRating && !reviewComment && !hostNote) return;
        AsyncStorage.setItem(draftKey, JSON.stringify({ rating: reviewRating, comment: reviewComment, note: hostNote, step: reviewStep })).catch(() => {});
    }, [id, draftKey, reviewRating, reviewComment, hostNote, reviewStep, existingReview]);

    const handleSubmitReview = async () => {
        if (reviewRating === 0 || !order || submittingReview) return;
        setSubmittingReview(true);
        try {
            const user = await getLocalUser();
            if (!user) throw new Error('Not signed in');
            const cookId = order.order_items?.[0]?.listings?.profiles?.id;
            const listingId = order.order_items?.[0]?.listings?.id;
            if (!cookId) throw new Error('Could not find the cook for this order');

            // One review per event: if one is already there (another booking of it, another phone, a double tap), stop here
            const { count: already } = await supabase
                .from('reviews')
                .select('id', { count: 'exact', head: true })
                .eq('user_id', user.id)
                .or(listingId ? `order_id.eq.${order.id},listing_id.eq.${listingId}` : `order_id.eq.${order.id}`);
            if ((already || 0) > 0) {
                await AsyncStorage.removeItem(draftKey).catch(() => {});
                setReviewModalVisible(false);
                queryClient.invalidateQueries({ queryKey: ['order-review', id] });
                queryClient.invalidateQueries({ queryKey: ['pending-reviews'] });
                Alert.alert('Already rated', "You've already rated this event. Thank you!");
                return;
            }

            const { error } = await supabase.from('reviews').insert({
                order_id: order.id,
                user_id: user.id,
                cook_id: cookId,
                listing_id: listingId,
                rating: reviewRating,
                comment: reviewComment.trim() || null,
            });
            // 23505 = the database's one-review-per-booking rule caught a second one
            if (error && error.code !== '23505') throw error;

            // The private note goes to the host's messages once, together with the review. It never appears in public.
            const note = hostNote.trim();
            let noteFailed = false;
            if (note && !error) {
                try {
                    const conversationId = await openConversationWithHost(cookId);
                    const { error: msgError } = await supabase.from('messages').insert({ conversation_id: conversationId, sender_id: user.id, body: note.slice(0, 2000) });
                    if (msgError) noteFailed = true;
                } catch {
                    noteFailed = true;
                }
            }

            await AsyncStorage.removeItem(draftKey).catch(() => {});
            setReviewModalVisible(false);
            queryClient.invalidateQueries({ queryKey: ['order-review', id] });
            // the Seats tab reminder and its dot go away
            queryClient.invalidateQueries({ queryKey: ['pending-reviews'] });
            if (noteFailed) Alert.alert('Review posted', "Your review is up, but the private note couldn't be sent. You can message the host from this booking.");
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Could not submit your review');
        } finally {
            setSubmittingReview(false);
        }
    };

    const getStatusColor = (status: string) => {
        switch (status) {
            case 'New': return '#84523C';
            case 'Accepted': return palette.accent;
            case 'Cooking': return '#D97706';
            case 'Ready': return '#007A33';
            case 'Completed': return '#007A33';
            case 'Cancelled': return '#B3261E';
            default: return palette.muted;
        }
    };

    const getPaymentLabel = (method: string | null) => {
        switch (method) {
            case 'momo': return 'Mobile Money';
            case 'momo_mtn': return 'MTN MoMo';
            case 'momo_voda': return 'Vodafone Cash';
            case 'momo_airtel': return 'AirtelTigo';
            case 'card': return 'Card';
        case 'free': return 'Free reservation';
            default: return method || 'Unknown';
        }
    };

    const formatDate = (dateStr: string) => {
        const date = new Date(dateStr);
        return date.toLocaleDateString('en-GB', {
            day: 'numeric', month: 'short', year: 'numeric'
        }) + ' at ' + date.toLocaleTimeString('en-US', {
            hour: 'numeric', minute: '2-digit', hour12: true
        });
    };

    const formatClock = (dateStr: string) =>
        new Date(dateStr).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
    // A time on its own only makes sense for today; anything older also says the day ("2 Nov, 12:54 AM")
    const formatWhen = (dateStr: string) => {
        const d = new Date(dateStr);
        return d.toDateString() === new Date().toDateString() ? formatClock(dateStr) : `${format(d, 'd MMM')}, ${formatClock(dateStr)}`;
    };

    const handleCancelOrder = () => {
        if (!order || order.status === 'Cancelled' || order.status === 'Completed') return;
        Alert.alert(
            'Cancel Seats',
            'Are you sure you want to cancel these seats? This cannot be undone.',
            [
                { text: 'Keep Seats', style: 'cancel' },
                {
                    text: 'Cancel Seats', style: 'destructive', onPress: async () => {
                        const { error } = await supabase
                            .from('orders')
                            .update({ status: 'Cancelled' })
                            .eq('id', order.id);
                        if (error) {
                            Alert.alert('Error', 'Could not cancel order. Please try again.');
                        } else {
                            refetch();
                            // The Seats list keeps a saved copy; tell it so the cancelled booking moves to History at once.
                            queryClient.invalidateQueries({ queryKey: ['orders-tab'] });
                        }
                    }
                },
            ]
        );
    };

    // Loading
    if (isLoading) {
        return (
            <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas, alignItems: 'center', justifyContent: 'center' }} edges={['top']}>
                <ActivityIndicator size="large" color={palette.accent} />
                <Text style={{ fontFamily: fonts.regular, color: palette.muted, marginTop: 12 }}>Loading order...</Text>
            </SafeAreaView>
        );
    }

    // Error or not found
    if (error || !order) {
        return (
            <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }} edges={['top']}>
                <Text style={{ fontFamily: fonts.regular, fontSize: 17, color: palette.muted, textAlign: 'center', marginBottom: 16 }}>
                    Sorry, we couldn't find that order.
                </Text>
                <TouchableOpacity onPress={() => router.back()}>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: palette.accent }}>Go back</Text>
                </TouchableOpacity>
            </SafeAreaView>
        );
    }

    const cook = order.order_items?.[0]?.listings?.profiles;
    // What the chef typed on the listing comes first; the host's profile location is only a fallback.
    const cookLocation = order.order_items?.[0]?.listings?.location_text?.trim() || cook?.location || null;
    const cookLandmark = cook?.location_description || null;
    const cookKitchenName = cook?.kitchen_name || null;
    const hostName = cookKitchenName || cook?.full_name || 'Your host';
    const cookLat = eventSpot?.latitude ?? cook?.latitude;
    const cookLng = eventSpot?.longitude ?? cook?.longitude;
    // When is the gathering? Until it's close, the guest is simply "confirmed": Cooking/Ready only mean the host is preparing.
    const hostClockAt = hostClock ? new Date(hostClock) : null;
    // eventAt is the real moment (countdowns, reply deadline, doors open, calendar). shownAt is what we print: the host's own day and time.
    const eventAt = earliestEventAt(order.order_items) ?? hostClockAt;
    const shownAt = hostClockAt ?? eventAt;
    const timing = bookingTiming(eventAt);
    const displayStatus = displayStatusFor(order.status, eventAt);
    const readyNow = tableReadyNow(order.status, eventAt);
    const statusChipLabel =
        order.status === 'New' ? 'Awaiting host'
        : displayStatus === 'Accepted' && timing.scheduled ? 'Confirmed'
        : readyNow ? 'Doors open'
        : order.status === 'Completed' && order.no_show ? 'Missed'
        : order.status;
    const currentStepIndex = STATUS_ORDER.indexOf(displayStatus);
    // Where the timeline's dot sits. Once the host confirms, "Booking confirmed" is done (a tick) and the dot moves on to
    // "Doors open", the next thing the guest is waiting for. Otherwise the dot is on the step the booking is at.
    const markerIndex = displayStatus === 'Accepted' && currentStepIndex >= 0 ? currentStepIndex + 1 : currentStepIndex;
    // The step shown while the timeline is collapsed: where the booking is now (the last step once completed).
    // The booking's currency (a US event is in dollars): the one saved on the booking, else its event's.
    const cur: string | null = order.currency || order.order_items?.[0]?.listings?.currency || null;
    const shownStepIndex = order.status === 'Completed' ? STATUS_STEPS.length - 1 : Math.max(0, currentStepIndex);
    const seatCount = (order.order_items || []).reduce((sum: number, i: any) => sum + (Number(i.quantity) || 0), 0) || 1;
    const isActive = ['New', 'Accepted', 'Cooking', 'Ready'].includes(order.status);
    const journeyDone = order.status === 'Completed' ? STATUS_STEPS.length : Math.max(0, markerIndex);

    // The receipt's contents: shown in the View receipt popup and used for the shared PDF.
    const buildReceiptData = (): ReceiptData => {
        const items = (order.order_items?.length || 0) > 1
            ? order.order_items.map((i: any) => ({ title: i.listings?.title || 'Meal', seats: Number(i.quantity) || 1, amount: formatMoney(i.price_at_purchase * i.quantity, cur, 2) }))
            : [{ title: firstItemTitle, seats: seatCount, amount: formatMoney((order.order_items?.[0]?.price_at_purchase ?? 0) * seatCount || order.total || 0, cur, 2) }];
        const discount = Number(order.discount_amount) > 0
            ? { label: order.promo_code ? `Promo ${order.promo_code}` : 'Discount', amount: formatMoney(-Number(order.discount_amount), cur, 2) }
            : null;
        const isFree = order.payment_method === 'free';
        const paid = order.payment_status === 'success' && !isFree;
        const notes = [order.delivery_address ? `Address: ${order.delivery_address}` : '', order.notes ? `Note: ${order.notes}` : ''].filter(Boolean).join('\n') || null;
        return {
            hostName,
            gathering: shownAt ? formatEventHero(shownAt) : null,
            items,
            discount,
            total: isFree ? 'Free' : formatMoney(order.total || 0, cur, 2),
            method: getPaymentLabel(order.payment_method),
            paid,
            statusText: isFree ? 'NO PAYMENT NEEDED' : paid ? 'PAID' : String(order.payment_status || 'Pending').toUpperCase(),
            booked: formatDate(order.created_at),
            reference: order.payment_reference ? String(order.payment_reference) : null,
            notes,
        };
    };

    // Shared as a PDF in the paper till-slip design (see lib/receiptPdf.ts). A build without the print module shares plain text instead.
    const handleShareReceipt = () => {
        const data = buildReceiptData();
        const { items, discount, paid } = data;
        const lines: string[] = ['YenDidii receipt', `Host: ${data.hostName}`];
        if (data.gathering) lines.push(`Gathering: ${data.gathering}`);
        lines.push('');
        items.forEach((i) => lines.push(`${i.title}: ${i.seats} ${i.seats === 1 ? 'seat' : 'seats'} (${i.amount})`));
        if (discount) lines.push(`${discount.label}: ${discount.amount}`);
        lines.push(`Total: ${data.total}`, `Method: ${data.method}`, `Payment: ${paid ? 'Paid' : data.statusText}`);
        if (data.reference) lines.push(`Reference: ${data.reference}`);
        lines.push(`Booked: ${data.booked}`);
        shareReceipt(data, lines.join('\n'));
    };

    // The guest pass ticket. `large` is the full-screen version: a bigger, darker code.
    const renderPass = (large: boolean) => (
            <View style={{ borderRadius: 24, overflow: 'hidden', backgroundColor: palette.surface, borderWidth: 1, borderColor: CARD_BORDER, shadowColor: palette.ink, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 10, elevation: 2 }}>
                {/* Header */}
                <View style={{ backgroundColor: passVoid ? palette.muted : palette.accent, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 20 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={{ fontFamily: fonts.extrabold, fontSize: 15, color: palette.surface }}>YenDidii</Text>
                        <Text style={{ fontFamily: fonts.extrabold, fontSize: 12, letterSpacing: 1.5, color: palette.surface }}>{passVoid ? `PASS ${passVoidLabel}` : 'GUEST PASS'}</Text>
                    </View>
                    <Text style={{ fontFamily: fonts.extrabold, fontSize: 24, lineHeight: 30, color: palette.surface, marginTop: 18 }} numberOfLines={3}>
                        {firstItemTitle}
                    </Text>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: palette.surface, marginTop: 8 }}>Hosted by {hostName}</Text>
                </View>

                {/* Details */}
                <View style={{ paddingHorizontal: 20, paddingTop: 18, paddingBottom: 20 }}>
                    <View style={{ flexDirection: 'row', gap: 12 }}>
                        <View style={{ flex: 1.3 }}>
                            <Text style={{ fontFamily: fonts.extrabold, fontSize: 11, letterSpacing: 1, color: palette.muted }}>DATE</Text>
                            <Text style={{ fontFamily: fonts.extrabold, fontSize: 16, color: palette.ink, marginTop: 2 }}>{shownAt ? format(shownAt, 'EEE, MMM d') : 'To be set'}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={{ fontFamily: fonts.extrabold, fontSize: 11, letterSpacing: 1, color: palette.muted }}>TIME</Text>
                            <Text style={{ fontFamily: fonts.extrabold, fontSize: 16, color: palette.ink, marginTop: 2 }}>{shownAt ? format(shownAt, 'h:mm a') : '-'}</Text>
                        </View>
                        <View style={{ flex: 0.8 }}>
                            <Text style={{ fontFamily: fonts.extrabold, fontSize: 11, letterSpacing: 1, color: palette.muted }}>{seatCount === 1 ? 'SEAT' : 'SEATS'}</Text>
                            <Text style={{ fontFamily: fonts.extrabold, fontSize: 16, color: palette.ink, marginTop: 2 }}>{seatCount}</Text>
                        </View>
                    </View>

                    {(!!cookLocation || !!guestName) && (
                        <View style={{ marginTop: 16, flexDirection: 'row', gap: 12 }}>
                            {!!cookLocation && (
                                <View style={{ flex: 1.6 }}>
                                    <Text style={{ fontFamily: fonts.extrabold, fontSize: 11, letterSpacing: 1, color: palette.muted }}>LOCATION</Text>
                                    <Text style={{ fontFamily: fonts.extrabold, fontSize: 16, lineHeight: 22, color: palette.ink, marginTop: 2 }}>{cookLocation}</Text>
                                </View>
                            )}
                            {!!guestName && (
                                <View style={{ flex: 1 }}>
                                    <Text style={{ fontFamily: fonts.extrabold, fontSize: 11, letterSpacing: 1, color: palette.muted }}>GUEST</Text>
                                    <Text style={{ fontFamily: fonts.extrabold, fontSize: 16, lineHeight: 22, color: palette.ink, marginTop: 2 }}>{guestName}</Text>
                                </View>
                            )}
                        </View>
                    )}
                </View>

                {/* Tear-off line with a notch cut into each side */}
                <View style={{ height: 22, justifyContent: 'center' }}>
                    <View style={{ marginHorizontal: 22, height: 1, overflow: 'hidden' }}>
                        <View style={{ height: 3, borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(194, 83, 39, 0.4)', borderRadius: 0 }} />
                    </View>
                    <View style={{ position: 'absolute', left: -11, top: 0, width: 22, height: 22, borderRadius: 11, backgroundColor: palette.canvas }} />
                    <View style={{ position: 'absolute', right: -11, top: 0, width: 22, height: 22, borderRadius: 11, backgroundColor: palette.canvas }} />
                </View>

                {/* Pass code: a QR code the host scans with their phone camera to check the guest in (lib/checkin.ts),
                    with the booking code written underneath */}
                <View style={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: 20 }}>
                    <View style={{ alignItems: 'center' }}>
                        <PassQr value={checkinUrl(String(order.id))} size={large ? 210 : 120} faded={passVoid || passUsed} />
                        {/* Stamped across the code so it can't be used at the door again */}
                        {(passVoid || passUsed) && (
                            <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' }}>
                                <View style={{ paddingHorizontal: 14, paddingVertical: 4, borderRadius: 8, borderWidth: 2.5, borderColor: palette.accent, transform: [{ rotate: '-6deg' }], backgroundColor: palette.surface }}>
                                    <Text style={{ fontFamily: fonts.extrabold, fontSize: large ? 22 : 14, letterSpacing: 3, color: palette.accent }}>{passVoid ? passVoidLabel : 'CHECKED IN'}</Text>
                                </View>
                            </View>
                        )}
                    </View>
                    <Text style={{ fontFamily: fonts.bold, fontSize: large ? 16 : 12, letterSpacing: 2, color: large ? palette.ink : palette.muted, textAlign: 'center', marginTop: 8 }}>{passCode}</Text>

                    {passVoid && (
                        <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: palette.muted, textAlign: 'center', marginTop: 10 }}>
                            {isCancelled ? 'This booking was cancelled, so the pass no longer works.' : 'This table is over, so the pass no longer works.'}
                        </Text>
                    )}
                    {passUsed && !passVoid && (
                        <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: palette.muted, textAlign: 'center', marginTop: 10 }}>
                            {`Checked in at ${format(checkedInAt as Date, 'h:mm a')}. Enjoy your table!`}
                        </Text>
                    )}
                    {!!eventAt && !passVoid && (
                        <TouchableOpacity
                            onPress={() => Linking.openURL(calendarUrl)}
                            activeOpacity={0.85}
                            accessibilityRole="button"
                            accessibilityLabel="Add to calendar"
                            style={{ marginTop: 18, height: 52, borderRadius: 26, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}
                        >
                            <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: palette.surface }}>Add to calendar</Text>
                        </TouchableOpacity>
                    )}
                </View>
            </View>

    );

    const handleMessageHost = async () => {
        if (!cook?.id || openingChat) return;
        setOpeningChat(true);
        try {
            const conversationId = await openConversationWithHost(cook.id);
            router.push(`/messages/${conversationId}`);
        } catch (e: any) {
            // The chat service refuses a chat with yourself, which happens when one account books its own kitchen (e.g. while testing).
            if (/yourself/i.test(String(e?.message || ''))) {
                Alert.alert('This is your own kitchen', 'You booked a seat at your own kitchen, so there is nobody else to message. Chats open between a host and a different account.');
            } else {
                Alert.alert("Couldn't open the chat", 'Please check your connection and try again.');
            }
        } finally {
            setOpeningChat(false);
        }
    };
    const isCompleted = order.status === 'Completed';
    const isCancelled = order.status === 'Cancelled';
    // A pass stops working once the table is over (completed, cancelled, or six hours after the start), so an old pass
    // can't be shown at the door again.
    const passVoid = isCancelled || isCompleted || (!!eventAt && eventAt.getTime() + 6 * 60 * 60 * 1000 < Date.now());
    const passVoidLabel = isCancelled ? 'CANCELLED' : 'VOID';
    // The pass only exists once the host accepts the booking; until then the guest sees that it's on its way.
    const passPending = order.status === 'New';
    // Scanned at the door already: each pass works once.
    const checkedInAt = order.checked_in_at ? new Date(order.checked_in_at) : null;
    const passUsed = !!checkedInAt && !isNaN(checkedInAt.getTime());

    const firstItem = order.order_items?.[0];
    const firstItemTitle = firstItem?.listings?.title || 'Meal';

    // Guest pass: a short code from the booking id, bars drawn from it, and the add-to-calendar / directions links.
    const passCode = passCodeOf(String(order.id));
    const calendarUrl = (() => {
        if (!eventAt) return '';
        const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
        const end = new Date(eventAt.getTime() + 3 * 60 * 60 * 1000);
        return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(`${firstItemTitle} (YenDidii)`)}&dates=${stamp(eventAt)}/${stamp(end)}&details=${encodeURIComponent(`Hosted by ${hostName}. Pass ${passCode}.`)}&location=${encodeURIComponent(cookLocation || '')}`;
    })();


    const extraItemsCount = (order.order_items?.length || 1) - 1;

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: palette.surface }} edges={['top']}>
            <View style={{ flex: 1, backgroundColor: palette.canvas }}>
            {/* Header */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14, backgroundColor: palette.surface, borderBottomWidth: 1, borderBottomColor: 'rgba(221, 193, 182, 0.6)' }}>
                <TouchableOpacity onPress={() => router.back()} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center', marginLeft: -8 }} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel="Back">
                    <ArrowLeft size={24} color="#2D241E" />
                </TouchableOpacity>
                <Text style={{ fontFamily: fonts.bold, fontSize: 18, color: palette.ink }}>Seat details</Text>
                <View style={{ width: 40 }} />
            </View>

            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>

                {/* Hero: the photo darkened, with status and price on top, then when, the title and the host */}
                <View style={{ paddingHorizontal: 20, paddingTop: 16 }}>
                    <View style={{ height: 224, borderRadius: 24, overflow: 'hidden', position: 'relative', borderWidth: 1.5, borderColor: 'rgba(194, 83, 39, 0.35)' }}>
                        <Image source={getDishImage(firstItemTitle, firstItem?.listings?.image)} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                        {/* A deep brown wash over the whole photo that gets darker toward the bottom, so the white text always reads */}
                        <LinearGradient
                            colors={['rgba(61, 37, 30, 0.4)', 'rgba(61, 37, 30, 0.62)', 'rgba(40, 22, 17, 0.93)']}
                            locations={[0, 0.5, 1]}
                            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
                        />

                        {/* Top: status on the left, price and seats on the right */}
                        <View style={{ position: 'absolute', top: 12, left: 14, right: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 9999, backgroundColor: palette.surface }}>
                                <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: statusChipLabel === 'Confirmed' ? '#007A33' : getStatusColor(displayStatus) }} />
                                <Text style={{ fontFamily: fonts.extrabold, fontSize: 12.5, color: statusChipLabel === 'Confirmed' ? '#007A33' : getStatusColor(displayStatus) }}>{statusChipLabel}</Text>
                            </View>
                            <View style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 9999, backgroundColor: 'rgba(61, 37, 30, 0.45)' }}>
                                <Text style={{ fontFamily: fonts.extrabold, fontSize: 13, color: palette.surface }}>
                                    {formatMoney(order.total || 0, cur, 0)} · {seatCount} {seatCount === 1 ? 'seat' : 'seats'}
                                </Text>
                            </View>
                        </View>

                        {/* Bottom: when, the title, and who is hosting */}
                        <View style={{ position: 'absolute', left: 16, right: 16, bottom: 14 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                                {!!eventAt && isActive && timing.isFuture && (
                                    <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 9999, backgroundColor: palette.accent }}>
                                        <Text style={{ fontFamily: fonts.extrabold, fontSize: 12, color: palette.surface }}>{countdownLabel(eventAt)}</Text>
                                    </View>
                                )}
                                <Text style={{ fontFamily: fonts.extrabold, fontSize: 12.5, color: palette.surface }}>
                                    {shownAt ? formatEventHero(shownAt) : `Ordered ${formatDate(order.created_at)}`}
                                </Text>
                            </View>
                            <Text style={{ fontFamily: fonts.extrabold, fontSize: 19, lineHeight: 25, color: palette.surface, marginTop: 8 }} numberOfLines={2}>
                                {firstItemTitle}{extraItemsCount > 0 ? ` +${extraItemsCount} more` : ''}
                            </Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
                                <View style={{ width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: palette.surface, overflow: 'hidden', backgroundColor: 'rgba(194, 83, 39, 0.5)', alignItems: 'center', justifyContent: 'center' }}>
                                    {cook?.kitchen_image_url || cook?.avatar_url ? (
                                        <Image source={{ uri: cook.kitchen_image_url || cook.avatar_url }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                                    ) : (
                                        <KitchenPotIcon size={14} color={palette.surface} />
                                    )}
                                </View>
                                <Text style={{ flexShrink: 1, fontFamily: fonts.extrabold, fontSize: 13, color: palette.surface }} numberOfLines={1}>Hosted by {hostName}</Text>
                            </View>
                        </View>
                    </View>
                </View>

                {/* Timeline: just where you are now, with the rest one tap away */}
                <Card compact>
                    {isCancelled ? (
                        <CardTitle compact icon={Ticket} title="Order status" />
                    ) : (
                        <CardTitle
                            compact
                            icon={CalendarCheck}
                            title="Your booking"
                            right={
                                <View style={{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: 9999, backgroundColor: '#E9F7EE' }}>
                                    <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: '#007A33' }}>{journeyDone} of {STATUS_STEPS.length} done</Text>
                                </View>
                            }
                        />
                    )}

                    {!isCancelled && (
                        <View style={{ height: 1, backgroundColor: 'rgba(194, 83, 39, 0.18)', marginBottom: 14 }} />
                    )}

                    {!isCancelled && (
                        <>
                            <View>
                                {STATUS_STEPS.map((step, index) => {
                                    if (!showAllSteps && index !== shownStepIndex) return null;
                                    const isDone = isCompleted || index < markerIndex;
                                    const isCurrent = !isCompleted && index === markerIndex;
                                    const isLast = !showAllSteps || index === STATUS_STEPS.length - 1;
                                    const StepIcon = step.icon;
                                    const dishTitle = firstItemTitle;

                                    // Only times we actually know: when it was placed, when the current step started, and the gathering day.
                                    // (A finished booking shows the gathering's date, not "last changed": linking a payout also changes a
                                    // booking, which used to show a "completed" time hours before the dinner had even started.)
                                    let time: string | null = null;
                                    if (index === 0) time = formatWhen(order.created_at);
                                    else if (isCompleted && index === STATUS_STEPS.length - 1) time = shownAt ? format(shownAt, 'd MMM') : null;
                                    // Doors open and Completed follow the clock, so they show the dinner's time, not when the booking last changed
                                    else if (step.key === 'Ready' && shownAt) time = isDone ? format(shownAt, 'd MMM') : formatEventTime(shownAt);
                                    else if (step.key === 'Completed' && shownAt && !isDone) time = format(autoCompletesAt(shownAt), 'h:mm a');
                                    else if (!isCompleted && index === currentStepIndex) time = formatWhen(order.updated_at || order.created_at);

                                    const label = step.key === 'Completed' && isCompleted && order.no_show ? 'Marked as a no-show' : step.label;

                                    const description = (() => {
                                        switch (step.key) {
                                            case 'New': return `Your booking with ${hostName} has been placed.`;
                                            case 'Accepted':
                                                if (!(isDone || isCurrent)) return `${hostName} has until ${replyByLabel(replyBy(order.created_at, eventAt))} to confirm your booking. If they don't, it's cancelled and you get a full refund.`;
                                                return shownAt ? `${hostName} confirmed your spot for ${formatEventSentence(shownAt)}.` : `${hostName} confirmed your booking.`;
                                            case 'Ready':
                                                if (isDone) return shownAt ? `${hostName} welcomed guests for ${dishTitle} on ${formatEventSentence(shownAt)}.` : `${hostName} welcomed guests for ${dishTitle}.`;
                                                if (isCurrent && displayStatus === 'Ready') return hasStarted(eventAt) ? `Doors are open. Head over to ${hostName} now.` : `Doors open soon. Head over for ${shownAt ? formatEventTime(shownAt) : 'the start'}.`;
                                                return shownAt ? `Head over on ${formatEventSentence(shownAt)}. Directions open on the day.` : 'Head over on the day.';
                                            default:
                                                if (isCompleted && order.no_show) return `${hostName} marked you as not making it to this table. Think that's wrong? Message ${hostName} or email hello@yendidii.com.`;
                                                return isDone || isCurrent ? `You dined with ${hostName}. Thanks for coming!` : 'This finishes by itself after the dinner. Then you can leave a review.';
                                        }
                                    })();

                                    // Collapsed: just the current step, in the original compact style. Expanded: the full timeline style.
                                    const compact = !showAllSteps;
                                    const size = compact ? 28 : STEP_CIRCLE;
                                    // Right-hand note: a time we know, otherwise (expanded only) a short hint for what comes next
                                    const isNext = !isCompleted && !isDone && !isCurrent && index === markerIndex + 1;
                                    const rightNote = time || (compact ? null : isNext ? 'Up next' : index === STATUS_STEPS.length - 1 && !isDone && !isCurrent ? 'After the meal' : null);

                                    return (
                                        <View key={step.key} style={{ flexDirection: 'row', gap: compact ? 12 : 14 }}>
                                            {/* circle + the line down to the next step */}
                                            <View style={{ width: size, alignItems: 'center' }}>
                                                {(isCurrent || (compact && index === shownStepIndex && !isDone)) && <PulseRing color={palette.accent} size={size} />}
                                                {compact ? (
                                                    <View
                                                        style={{
                                                            width: 28,
                                                            height: 28,
                                                            borderRadius: 14,
                                                            alignItems: 'center',
                                                            justifyContent: 'center',
                                                            backgroundColor: isDone ? palette.accent : isCurrent ? '#9C3F12' : '#F6E9E3',
                                                            borderWidth: isCurrent || isDone ? 0 : 1,
                                                            borderColor: 'rgba(194, 83, 39, 0.15)',
                                                            ...(isCurrent ? { shadowColor: '#9C3F12', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.35, shadowRadius: 8, elevation: 4 } : {}),
                                                        }}
                                                    >
                                                        <Check size={13} color={isDone || isCurrent ? '#FFFFFF' : '#D9C3B9'} strokeWidth={3} />
                                                    </View>
                                                ) : (
                                                    <View
                                                        style={{
                                                            width: STEP_CIRCLE,
                                                            height: STEP_CIRCLE,
                                                            borderRadius: STEP_CIRCLE / 2,
                                                            alignItems: 'center',
                                                            justifyContent: 'center',
                                                            backgroundColor: isDone ? palette.accent : isCurrent ? palette.surface : 'rgba(194, 83, 39, 0.1)',
                                                            borderWidth: isDone ? 0 : isCurrent ? 2 : 1,
                                                            borderColor: isCurrent ? palette.accent : 'rgba(194, 83, 39, 0.25)',
                                                        }}
                                                    >
                                                        {isDone ? (
                                                            <Check size={15} color="#FFFFFF" strokeWidth={3} />
                                                        ) : isCurrent ? (
                                                            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: palette.accent }} />
                                                        ) : (
                                                            <StepIcon size={14} color={palette.ink} />
                                                        )}
                                                    </View>
                                                )}
                                                {!isLast && <View style={{ flex: 1, minHeight: 10, width: 2, marginTop: 3, marginBottom: 3, borderRadius: 1, backgroundColor: isDone ? 'rgba(194, 83, 39, 0.6)' : 'rgba(194, 83, 39, 0.22)' }} />}
                                            </View>

                                            <View style={{ flex: 1, paddingBottom: isLast ? 0 : compact ? 16 : 18, minHeight: size, justifyContent: 'center' }}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                                    <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: compact ? 14.5 : 16, color: compact && isCurrent ? '#9C3F12' : palette.ink }}>
                                                        {label}
                                                    </Text>
                                                    {compact && isCurrent && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#9C3F12' }} />}
                                                    <View style={{ flex: 1 }} />
                                                    {!!rightNote && (
                                                        <Text style={{ fontFamily: fonts.bold, fontSize: compact ? 12 : 12.5, color: compact && isCurrent ? '#9C3F12' : palette.ink }}>{rightNote}</Text>
                                                    )}
                                                </View>
                                                <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 17, color: palette.ink, marginTop: 2 }}>
                                                    {description}
                                                </Text>
                                            </View>
                                        </View>
                                    );
                                })}
                            </View>

                            <TouchableOpacity
                                onPress={() => setShowAllSteps((v) => !v)}
                                activeOpacity={0.7}
                                accessibilityRole="button"
                                accessibilityLabel={showAllSteps ? 'Hide steps' : 'Show all steps'}
                                style={{ marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: 'rgba(194, 83, 39, 0.14)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }}
                            >
                                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: palette.accent }}>{showAllSteps ? 'Hide steps' : 'Show all steps'}</Text>
                                {showAllSteps ? <ChevronUp size={16} color={palette.accent} /> : <ChevronDown size={16} color={palette.accent} />}
                            </TouchableOpacity>
                        </>
                    )}

                    {isCancelled && (
                        <>
                        <View style={{ backgroundColor: '#FDEDED', borderRadius: 16, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: 'rgba(179, 38, 30, 0.2)' }}>
                            <Text style={{ fontSize: 24 }}>❌</Text>
                            <View style={{ flex: 1 }}>
                                <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: '#B3261E' }}>
                                    {order.cancellation_reason === 'host_no_reply' ? 'Booking expired' : order.cancellation_reason === 'host_declined' ? 'Booking declined' : order.cancellation_reason === 'host_cancelled_event' ? 'Event cancelled' : 'Booking cancelled'}
                                </Text>
                                <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: '#B3261E', marginTop: 2 }}>
                                    {order.cancellation_reason === 'host_no_reply'
                                        ? `${hostName} didn't confirm your seat in time.`
                                        : order.cancellation_reason === 'host_declined'
                                            ? `${hostName} couldn't host you this time.`
                                            : order.cancellation_reason === 'host_cancelled_event'
                                                ? `${hostName} cancelled this event.`
                                                : 'This booking was cancelled.'}
                                </Text>
                                {!!refundLine(order.refund_status, order.refund_amount ?? order.total, cur) && (
                                    <Text style={{ fontFamily: fonts.bold, fontSize: 12.5, color: palette.ink, marginTop: 6 }}>{refundLine(order.refund_status, order.refund_amount ?? order.total, cur)}</Text>
                                )}
                            </View>
                        </View>
                        {/* There's nowhere to go now, so the address card is hidden; the guest can still ask the host about it */}
                        {cook && (
                            <TouchableOpacity
                                onPress={handleMessageHost}
                                disabled={openingChat}
                                activeOpacity={0.85}
                                accessibilityRole="button"
                                accessibilityLabel={`Message ${cookKitchenName || cook.full_name || 'host'}`}
                                style={{ marginTop: 12, height: 46, borderRadius: 23, borderWidth: 1.5, borderColor: palette.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: openingChat ? 0.6 : 1 }}
                            >
                                {openingChat ? <ActivityIndicator size="small" color={palette.accent} /> : <MessageCircle size={17} color={palette.accent} />}
                                <Text style={{ fontFamily: fonts.bold, fontSize: 14.5, color: palette.accent }}>Message host</Text>
                            </TouchableOpacity>
                        )}
                        </>
                    )}
                </Card>

                {/* Where to go (the host's details now live in the hero card above). Not for a cancelled booking: there is no
                    event to go to, and the exact address is only for guests with a booking. */}
                {cook && !isCancelled && (
                    <Card compact>
                        {/* Where to go: the address, how to arrive, and one tap to directions */}
                        {(cookLocation || cookLandmark) && (
                            <View>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                    <View style={{ width: 34, height: 34, borderRadius: 12, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}>
                                        <MapPin size={18} color={palette.surface} />
                                    </View>
                                    <Text style={{ fontFamily: fonts.bold, fontSize: 17, color: palette.ink }}>Where to go</Text>
                                </View>
                                <View style={{ height: 1, backgroundColor: 'rgba(194, 83, 39, 0.18)', marginTop: 14 }} />

                                {!!cookLocation && (
                                    <View style={{ marginTop: 14 }}>
                                        <Text style={{ fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1, color: palette.ink }}>ADDRESS</Text>
                                        <Text style={{ fontFamily: fonts.bold, fontSize: 18, lineHeight: 24, color: palette.ink, marginTop: 4 }}>{cookLocation}</Text>
                                    </View>
                                )}
                                {!!cookLandmark && (
                                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 8 }}>
                                        <MapPin size={16} color={palette.accent} style={{ marginTop: 2 }} />
                                        <Text style={{ flex: 1, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: palette.ink }}>{cookLandmark}</Text>
                                    </View>
                                )}

                                {isActive && (
                                    <>
                                        <View style={{ height: 1, backgroundColor: 'rgba(194, 83, 39, 0.14)', marginVertical: 16 }} />
                                        <Text style={{ fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1, color: palette.ink }}>BEFORE YOU ARRIVE</Text>
                                        <View style={{ marginTop: 10, gap: 10 }}>
                                            {[
                                                timing.scheduled && !timing.comeNow ? 'Arrive on time, a few minutes early is perfect' : 'Head to the address',
                                            ].map((step, i) => (
                                                <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                                                    <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(194, 83, 39, 0.12)', alignItems: 'center', justifyContent: 'center' }}>
                                                        <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: palette.accent }}>{i + 1}</Text>
                                                    </View>
                                                    <Text style={{ flex: 1, fontFamily: fonts.regular, fontSize: 14, lineHeight: 22, color: palette.ink, paddingTop: 2 }}>{step}</Text>
                                                </View>
                                            ))}
                                            <TouchableOpacity onPress={handleMessageHost} disabled={openingChat} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Message the host about dietary needs" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                                                <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(194, 83, 39, 0.12)', alignItems: 'center', justifyContent: 'center' }}>
                                                    <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: palette.accent }}>2</Text>
                                                </View>
                                                <Text style={{ flex: 1, fontFamily: fonts.regular, fontSize: 14, lineHeight: 22, color: palette.ink, paddingTop: 2 }}>
                                                    Any allergies or dietary needs? <Text style={{ fontFamily: fonts.bold, color: palette.accent }}>Tell {hostName} in chat</Text>
                                                </Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity onPress={handleMessageHost} disabled={openingChat} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Message the host for directions" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                                                <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(194, 83, 39, 0.12)', alignItems: 'center', justifyContent: 'center' }}>
                                                    <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: palette.accent }}>3</Text>
                                                </View>
                                                <Text style={{ flex: 1, fontFamily: fonts.regular, fontSize: 14, lineHeight: 22, color: palette.ink, paddingTop: 2 }}>
                                                    Need the gate or a landmark? <Text style={{ fontFamily: fonts.bold, color: palette.accent }}>Message your host</Text>
                                                </Text>
                                            </TouchableOpacity>
                                        </View>
                                    </>
                                )}
                            </View>
                        )}

                        {!!eventAt && isActive && (
                            <TouchableOpacity
                                onPress={() => Linking.openURL(calendarUrl)}
                                activeOpacity={0.9}
                                accessibilityRole="button"
                                accessibilityLabel="Add to calendar"
                                style={{ marginTop: 18, height: 52, borderRadius: 26, backgroundColor: palette.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}
                            >
                                <Calendar size={18} color={palette.surface} />
                                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: palette.surface }}>Add to calendar</Text>
                            </TouchableOpacity>
                        )}

                        {cookLat && cookLng && (
                            <TouchableOpacity
                                onPress={() => Linking.openURL(`https://maps.apple.com/?daddr=${cookLat},${cookLng}`)}
                                activeOpacity={0.9}
                                accessibilityRole="button"
                                accessibilityLabel="Get directions"
                                style={{ marginTop: 18, height: 52, borderRadius: 26, backgroundColor: palette.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}
                            >
                                <Navigation size={18} color={palette.surface} />
                                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: palette.surface }}>Get directions</Text>
                            </TouchableOpacity>
                        )}

                        <TouchableOpacity
                            onPress={handleMessageHost}
                            disabled={openingChat}
                            activeOpacity={0.85}
                            accessibilityRole="button"
                            accessibilityLabel={`Message ${cookKitchenName || cook.full_name || 'host'}`}
                            style={{ marginTop: 10, height: 50, borderRadius: 25, borderWidth: 1.5, borderColor: palette.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: openingChat ? 0.6 : 1 }}
                        >
                            {openingChat ? <ActivityIndicator size="small" color={palette.accent} /> : <MessageCircle size={18} color={palette.accent} />}
                            <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: palette.accent }}>Message host</Text>
                        </TouchableOpacity>
                    </Card>
                )}

                {/* Receipt: seats, total and payment in one place */}
                <Card compact>
                    <CardTitle
                        compact
                        icon={Receipt}
                        title="Receipt"
                        right={<Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: palette.muted }}>Ordered {formatDate(order.created_at)}</Text>}
                    />

                    {(order.order_items?.length || 0) > 1 ? (
                        order.order_items.map((item: any, index: number) => (
                            <SummaryRow
                                key={item.id || index}
                                label={`${item.listings?.title || 'Meal'} × ${item.quantity}`}
                                value={formatMoney(item.price_at_purchase * item.quantity, cur, 2)}
                            />
                        ))
                    ) : (
                        <SummaryRow label="Seats" value={`${seatCount} ${seatCount === 1 ? 'seat' : 'seats'}`} />
                    )}
                    {Number(order.discount_amount) > 0 && (
                        <SummaryRow label={order.promo_code ? `Promo ${order.promo_code}` : 'Discount'} value={formatMoney(-Number(order.discount_amount), cur, 2)} />
                    )}
                    <SummaryRow label="Total" value={order.payment_method === 'free' ? 'Free' : formatMoney(order.total, cur, 2)} big />
                    <SummaryRow label="Method" value={getPaymentLabel(order.payment_method)} />
                    <SummaryRow
                        label="Payment"
                        value={order.payment_method === 'free' ? 'No payment needed' : order.payment_status === 'success' ? 'Paid ✓' : order.payment_status || 'Pending'}
                        chip={order.payment_status === 'success' && order.payment_method !== 'free'}
                    />
                    <SummaryRow label="Reference" value={String(order.payment_reference || '-')} small last={!order.notes && !order.delivery_address} />

                    <TouchableOpacity
                        onPress={() => setReceiptOpen(true)}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel="View receipt"
                        style={{ marginTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: palette.accent }}
                    >
                        <Receipt size={16} color={palette.accent} />
                        <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: palette.accent }}>View receipt</Text>
                    </TouchableOpacity>

                    {(order.notes || order.delivery_address) && (
                        <Text style={{ fontFamily: fonts.regular, fontSize: 12, lineHeight: 17, color: palette.muted, paddingTop: 10 }}>
                            {order.delivery_address ? `Address: ${order.delivery_address}${order.notes ? '\n' : ''}` : ''}
                            {order.notes ? `Note: ${order.notes}` : ''}
                        </Text>
                    )}
                </Card>

                {/* Passes: a short line about your pass; tap it to open the pass itself */}
                <View style={{ marginHorizontal: 20, marginTop: 16 }}>
                    <CardTitle compact icon={Ticket} title="Passes" />
                    <TouchableOpacity
                        onPress={() => setPassOpen(true)}
                        disabled={passPending}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        accessibilityLabel={passPending ? 'Your guest pass appears once the host confirms your booking' : 'View your guest pass'}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 20, backgroundColor: palette.surface, borderWidth: 1, borderColor: CARD_BORDER, shadowColor: palette.ink, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 10, elevation: 2 }}
                    >
                        <View style={{ flex: 1 }}>
                            <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: palette.ink }}>{passVoid ? `Guest pass · ${isCancelled ? 'Cancelled' : 'Void'}` : passPending ? 'Your pass is on its way' : passUsed ? 'Guest pass · Checked in' : 'Your guest pass'}</Text>
                            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: palette.muted, marginTop: 2 }}>
                                {passVoid
                                    ? (isCancelled ? 'The booking was cancelled' : 'Used: the table is over')
                                    : passPending
                                        ? `It appears here once ${hostName === 'Your host' ? 'your host' : hostName} confirms your booking`
                                        : `${seatCount} ${seatCount === 1 ? 'seat' : 'seats'}${shownAt ? ` · ${format(shownAt, 'EEE d MMM')} · ${format(shownAt, 'h:mm a')}` : ''}`}
                            </Text>
                        </View>
                        {!passPending && <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: palette.accent }}>View pass</Text>}
                        {!passPending && <ChevronRight size={18} color={palette.accent} />}
                    </TouchableOpacity>
                </View>

                {/* Cancellation policy: a one-line summary and a Read more link that opens the full policy */}
                {!isCancelled && (
                    <Card compact>
                        <CardTitle compact icon={Info} title="Cancellation policy" />
                        <View style={{ height: 1, backgroundColor: 'rgba(194, 83, 39, 0.18)', marginBottom: 12 }} />
                        <Text style={{ fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: palette.ink }}>This reservation is non-refundable.</Text>
                        <TouchableOpacity onPress={() => setPolicyOpen(true)} activeOpacity={0.7} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Read more about the cancellation policy" style={{ alignSelf: 'flex-start', marginTop: 8 }}>
                            <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: palette.ink, textDecorationLine: 'underline' }}>Read more</Text>
                        </TouchableOpacity>
                    </Card>
                )}

                {/* Leave a Review — only once the order is Completed, and not for a guest the host marked as a no-show */}
                {isCompleted && cook && !order.no_show && (
                    <Card>
                        {existingReview ? (
                            <View>
                                <Text style={{ fontFamily: fonts.bold, fontSize: 17, color: palette.ink, marginBottom: 8 }}>Your review</Text>
                                <View style={{ flexDirection: 'row', gap: 4, marginBottom: 8 }}>
                                    {[1, 2, 3, 4, 5].map((n) => (
                                        <Star key={n} size={18} color="#FFCD00" fill={n <= existingReview.rating ? '#FFCD00' : 'transparent'} />
                                    ))}
                                </View>
                                {existingReview.comment && (
                                    <Text style={{ fontFamily: fonts.regular, fontSize: 14, lineHeight: 21, color: '#56423B' }}>{existingReview.comment}</Text>
                                )}
                            </View>
                        ) : (
                            <TouchableOpacity
                                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
                                onPress={() => setReviewModalVisible(true)}
                                activeOpacity={0.8}
                            >
                                <View style={{ flex: 1 }}>
                                    <Text style={{ fontFamily: fonts.bold, fontSize: 17, color: palette.ink }}>Rate your experience</Text>
                                    <Text style={{ fontFamily: fonts.regular, fontSize: 13.5, color: palette.muted, marginTop: 2 }}>Let {cookKitchenName || cook.full_name || 'the host'} know how it went</Text>
                                </View>
                                <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: PEACH, alignItems: 'center', justifyContent: 'center' }}>
                                    <Star size={22} color={palette.accent} />
                                </View>
                            </TouchableOpacity>
                        )}
                    </Card>
                )}

                {/* Cancel Order — only for active orders */}
                {isActive && order.status === 'New' && (
                    <TouchableOpacity
                        onPress={handleCancelOrder}
                        activeOpacity={0.8}
                        style={{ marginHorizontal: 20, marginTop: 20, height: 50, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(179, 38, 30, 0.35)', alignItems: 'center', justifyContent: 'center' }}
                    >
                        <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: '#B3261E' }}>Cancel order</Text>
                    </TouchableOpacity>
                )}

                <View style={{ height: 32 }} />
            </ScrollView>
            </View>

            {/* Cancellation policy popup: slides up from the bottom, with a Close button */}
            <Modal visible={policyOpen} transparent animationType="slide" onRequestClose={() => setPolicyOpen(false)}>
                <View style={{ flex: 1, backgroundColor: 'rgba(61, 37, 30, 0.5)', justifyContent: 'flex-end' }}>
                    <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={() => setPolicyOpen(false)} accessibilityLabel="Close policy" />
                    <View style={{ maxHeight: '85%', backgroundColor: palette.canvas, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden' }}>
                        <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 26, paddingBottom: 12 }} showsVerticalScrollIndicator={false}>
                            <Text style={{ fontFamily: fonts.bold, fontSize: 20, lineHeight: 26, color: palette.ink }}>Cancellation Policy</Text>
                            <View style={{ height: 1, backgroundColor: 'rgba(194, 83, 39, 0.18)', marginVertical: 14 }} />
                            {[
                                ['Final sale', 'Because YenDidii hosts source fresh, local ingredients and curate intimate seating based on confirmed headcounts, all guest seat bookings are final and non-refundable.'],
                                ['Host cancellations', 'If a host cancels or an event does not go ahead, guests are refunded.'],
                                ['No-shows', 'Seats that are not used, and bookings you cancel yourself, are not refunded.'],
                            ].map(([head, body]) => (
                                <View key={head} style={{ marginBottom: 14 }}>
                                    <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: palette.ink }}>{head}</Text>
                                    <Text style={{ fontFamily: fonts.regular, fontSize: 14, lineHeight: 21, color: palette.ink, marginTop: 3 }}>{body}</Text>
                                </View>
                            ))}
                            <TouchableOpacity onPress={() => WebBrowser.openBrowserAsync('https://yendidii.com/terms', { controlsColor: palette.accent, toolbarColor: palette.canvas })} activeOpacity={0.7} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="link" accessibilityLabel="Read the full Terms of Service" style={{ alignSelf: 'flex-start', marginTop: 2, marginBottom: 8 }}>
                                <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: palette.accent, textDecorationLine: 'underline' }}>Read the full Terms of Service</Text>
                            </TouchableOpacity>
                        </ScrollView>
                        <View style={{ paddingHorizontal: 24, paddingTop: 8, paddingBottom: 28 }}>
                            <TouchableOpacity onPress={() => setPolicyOpen(false)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Close" style={{ height: 52, borderRadius: 26, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}>
                                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: palette.surface }}>Close</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>

            {/* Full-screen pass: the same ticket, larger. A sheet on iPhone, so it can also be swiped down; Close buttons at the top and the bottom. */}
            <Modal visible={passOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setPassOpen(false)}>
                <View style={{ flex: 1, backgroundColor: palette.canvas }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 20, paddingBottom: 12 }}>
                        <TouchableOpacity onPress={() => setPassOpen(false)} activeOpacity={0.8} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel="Close pass" style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' }}>
                            <X size={20} color={palette.accent} />
                        </TouchableOpacity>
                        <Text style={{ fontFamily: fonts.bold, fontSize: 17, color: palette.ink }}>Guest pass</Text>
                        <View style={{ width: 44 }} />
                    </View>
                    <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
                        {passOpen && !passPending && renderPass(true)}
                        <TouchableOpacity onPress={() => setPassOpen(false)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Close" style={{ marginTop: 18, height: 50, borderRadius: 25, borderWidth: 1.5, borderColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}>
                            <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: palette.accent }}>Close</Text>
                        </TouchableOpacity>
                    </ScrollView>
                </View>
            </Modal>

            {/* Digital receipt popup: the paper slip, with Close and Share along the top */}
            <Modal visible={receiptOpen} transparent animationType="slide" onRequestClose={() => setReceiptOpen(false)}>
                <View style={{ flex: 1, backgroundColor: 'rgba(61, 37, 30, 0.5)', justifyContent: 'flex-end' }}>
                    <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={() => setReceiptOpen(false)} accessibilityLabel="Close receipt" />
                    <View style={{ height: '88%', backgroundColor: palette.canvas, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden' }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 18, paddingBottom: 12 }}>
                            <TouchableOpacity onPress={() => setReceiptOpen(false)} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Close" style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' }}>
                                <X size={20} color={palette.accent} />
                            </TouchableOpacity>
                            <Text style={{ fontFamily: fonts.bold, fontSize: 17, color: palette.ink }}>Receipt</Text>
                            <TouchableOpacity onPress={handleShareReceipt} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Share receipt" style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' }}>
                                <Share2 size={19} color={palette.accent} />
                            </TouchableOpacity>
                        </View>
                        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 48 }} showsVerticalScrollIndicator={false}>
                            {receiptOpen && <PaperReceipt {...buildReceiptData()} />}
                        </ScrollView>
                    </View>
                </View>
            </Modal>

            <Modal visible={reviewModalVisible} transparent animationType="slide" onRequestClose={() => setReviewModalVisible(false)}>
                <View style={{ flex: 1, backgroundColor: 'rgba(35, 25, 21, 0.45)', justifyContent: 'flex-end' }}>
                    <TouchableOpacity
                        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
                        activeOpacity={1}
                        onPress={() => setReviewModalVisible(false)}
                    />
                    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                    <View style={{ backgroundColor: palette.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, paddingBottom: 36, borderTopWidth: 1, borderColor: CARD_BORDER }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                            <Text style={{ ...type.micro, fontFamily: fonts.bold, color: palette.accent, letterSpacing: 0.8 }}>STEP {reviewStep} OF 3</Text>
                            <TouchableOpacity onPress={() => setReviewModalVisible(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel="Close">
                                <X size={22} color={palette.muted} />
                            </TouchableOpacity>
                        </View>

                        {reviewStep === 1 ? (
                            <>
                                {/* Step 1: just the stars */}
                                <Text style={{ fontFamily: fonts.bold, fontSize: 20, lineHeight: 26, color: palette.ink }}>How was your table?</Text>
                                <Text style={{ fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: palette.muted, marginTop: 4 }}>Tap the stars to rate {cookKitchenName || cook?.full_name || 'the host'}.</Text>
                                <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 10, marginTop: 24, marginBottom: 28 }}>
                                    {[1, 2, 3, 4, 5].map((n) => (
                                        <TouchableOpacity key={n} onPress={() => setReviewRating(n)} hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }} accessibilityRole="button" accessibilityLabel={`${n} star${n === 1 ? '' : 's'}`}>
                                            <Star size={42} color={palette.accent} strokeWidth={1.75} fill={n <= reviewRating ? palette.accent : 'transparent'} />
                                        </TouchableOpacity>
                                    ))}
                                </View>
                                <TouchableOpacity
                                    onPress={() => setReviewStep(2)}
                                    disabled={reviewRating === 0}
                                    style={{ height: 54, borderRadius: 16, backgroundColor: palette.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: reviewRating === 0 ? 0.5 : 1 }}
                                >
                                    <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: '#FFFFFF' }}>Next: write a public review</Text>
                                    <ChevronRight size={18} color="white" />
                                </TouchableOpacity>
                            </>
                        ) : reviewStep === 2 ? (
                            <>
                                {/* Step 2: the written review, which everyone can read */}
                                <Text style={{ fontFamily: fonts.bold, fontSize: 20, lineHeight: 26, color: palette.ink }}>Write a public review</Text>
                                <Text style={{ fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: palette.muted, marginTop: 4 }}>
                                    It shows on {cookKitchenName || 'the host'}'s kitchen page and on your profile, so keep it about the food, the table and the welcome.
                                </Text>
                                <TouchableOpacity onPress={() => setReviewStep(1)} accessibilityRole="button" accessibilityLabel="Change your stars" style={{ flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 14, marginBottom: 12, alignSelf: 'flex-start' }}>
                                    {[1, 2, 3, 4, 5].map((n) => (
                                        <Star key={n} size={18} color={palette.accent} fill={n <= reviewRating ? palette.accent : 'transparent'} />
                                    ))}
                                    <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: palette.accent, marginLeft: 8, textDecorationLine: 'underline' }}>Change</Text>
                                </TouchableOpacity>
                                <TextInput
                                    placeholder="What made the night? (optional)"
                                    placeholderTextColor={palette.muted}
                                    value={reviewComment}
                                    onChangeText={setReviewComment}
                                    multiline
                                    autoFocus
                                    textAlignVertical="top"
                                    style={{ minHeight: 110, backgroundColor: FIELD_FILL, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14, fontFamily: fonts.regular, fontSize: 15, color: palette.ink, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.25)', marginBottom: 16 }}
                                />
                                <TouchableOpacity
                                    onPress={() => setReviewStep(3)}
                                    style={{ height: 54, borderRadius: 16, backgroundColor: palette.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}
                                >
                                    <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: '#FFFFFF' }}>Next</Text>
                                    <ChevronRight size={18} color="white" />
                                </TouchableOpacity>
                            </>
                        ) : (
                            <>
                                {/* Step 3: an optional private note, sent once to the host's messages with the review */}
                                <Text style={{ fontFamily: fonts.bold, fontSize: 20, lineHeight: 26, color: palette.ink }}>A private note to {cookKitchenName || cook?.full_name?.split(' ')[0] || 'your host'}</Text>
                                <Text style={{ fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: palette.muted, marginTop: 4, marginBottom: 14 }}>
                                    Optional. Only the host sees this, in your messages. Say thank you or share a tip for next time.
                                </Text>
                                <TextInput
                                    placeholder="Thank you for having us... (optional)"
                                    placeholderTextColor={palette.muted}
                                    value={hostNote}
                                    onChangeText={setHostNote}
                                    multiline
                                    autoFocus
                                    maxLength={2000}
                                    textAlignVertical="top"
                                    style={{ minHeight: 100, backgroundColor: FIELD_FILL, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14, fontFamily: fonts.regular, fontSize: 15, color: palette.ink, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.25)', marginBottom: 16 }}
                                />
                                <TouchableOpacity
                                    onPress={handleSubmitReview}
                                    disabled={reviewRating === 0 || submittingReview}
                                    style={{ height: 54, borderRadius: 16, backgroundColor: palette.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: reviewRating === 0 || submittingReview ? 0.5 : 1, shadowColor: palette.accent, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 4 }}
                                >
                                    {submittingReview
                                        ? <ActivityIndicator size="small" color="white" />
                                        : <><Check size={18} color="white" /><Text style={{ fontFamily: fonts.bold, fontSize: 16, color: '#FFFFFF' }}>{hostNote.trim() ? 'Post review & send note' : 'Post review'}</Text></>}
                                </TouchableOpacity>
                                <TouchableOpacity onPress={() => setReviewStep(2)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={{ alignSelf: 'center', marginTop: 14 }}>
                                    <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: palette.muted, textDecorationLine: 'underline' }}>Back to your review</Text>
                                </TouchableOpacity>
                            </>
                        )}
                    </View>
                    </KeyboardAvoidingView>
                </View>
            </Modal>
        </SafeAreaView>
    );
}
