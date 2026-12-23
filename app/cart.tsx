import React, { useState, useEffect, useRef } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Alert, ActivityIndicator, TextInput, Pressable } from 'react-native';
import { Image } from '@/components/AppImage';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { tapSelect, tapSuccess } from '@/lib/haptics';
import { ChevronLeft, ShoppingCart, CheckCircle, Home, MapPin, Receipt, ShieldCheck, Minus, Plus, Trash2, Smartphone, CreditCard, Tag, X, Check } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAppStore, itemCurrency } from '@/lib/store';
import { formatMoney } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { getLocalUser } from '@/lib/currentUser';
import { REQUIRE_ID_TO_BOOK, canBook, idVerificationHref, setAfterIdGate } from '@/lib/idVerification';
import { usePaystack } from 'react-native-paystack-webview';
import { getDishImage } from '@/constants/Images';
import ProcessLoader from '@/components/ProcessLoader';
import MessagesIcon from '@/components/MessagesIcon';
import { clipboardAvailable, pasteText } from '@/lib/clipboard';
import { palette, fonts } from '@/constants/theme';
import { FREE_RESERVATIONS, STRIPE_CHECKOUT, bookingOpenFor, BOOKING_OPENS_SOON_MESSAGE } from '@/lib/launchMode';
import { configForCurrency } from '@/lib/countries';
import * as WebBrowser from 'expo-web-browser';
import { askPromoOptInOnce } from '@/lib/engagement';

const DINE_IN_IMAGE = require('@/assets/images/dine_in_2.jpg');

// Cart item names carry their chosen dining option as a "Dish (Option)" suffix — split it out for display.
const splitItemName = (name: string): { title: string; option: string | null } => {
    const match = name.match(/^(.*)\s\(([^)]+)\)$/);
    if (!match) return { title: name, option: null };
    return { title: match[1], option: match[2] };
};

type PaymentMethod = 'momo' | 'card';

// Launch mode (free seats, no payment screen) is one shared switch in lib/launchMode.ts.

const describeCheckoutError = (code?: string) => {
    switch (code) {
        case 'sold_out': return 'One of the items in your cart has just sold out or has fewer portions left than you asked for.';
        case 'item_not_found': return 'One of the items in your cart is no longer available.';
        case 'not_taking_bookings': return 'The host has paused bookings for one of these dinners. Please remove it from your cart.';
        case 'event_cancelled': return 'One of these dinners has been cancelled by the host. Please remove it from your cart.';
        case 'booking_opens_soon': return BOOKING_OPENS_SOON_MESSAGE;
        case 'use_stripe_checkout': return 'Please update the app to pay for this event.';
        case 'booking_closed': return 'Booking for one of these tables has closed. Hosts prepare the night before, so seats close at 11:59 PM the night before the dinner.';
        case 'empty_cart': return 'No seats yet.';
        case 'promo_not_found': return 'Invalid or expired code';
        case 'promo_expired': return 'This code has expired';
        case 'promo_exhausted': return 'This code has reached its usage limit';
        case 'promo_already_used': return "You've already used this code";
        case 'amount_too_small': return 'This total is too small to pay by card. Please add another seat.';
        default: return 'Something is wrong with your cart. Please review it and try again.';
    }
};

const describePromoError = (reason: 'not_found' | 'inactive' | 'expired' | 'exhausted' | 'already_used') => {
    switch (reason) {
        case 'expired': return 'This code has expired';
        case 'exhausted': return 'This code has reached its usage limit';
        case 'already_used': return "You've already used this code";
        default: return 'Invalid or expired code';
    }
};

const PAYMENT_OPTIONS = [
    {
        id: 'momo' as PaymentMethod,
        name: 'Mobile Money',
        subtitle: 'MTN, Vodafone, or AirtelTigo',
        Icon: Smartphone,
        color: '#00A862',
        bgColor: 'bg-green-50',
    },
    {
        id: 'card' as PaymentMethod,
        name: 'Card / Apple Pay',
        subtitle: 'Visa, Mastercard, or Apple Pay — via Paystack',
        Icon: CreditCard,
        color: '#1A1F71',
        bgColor: 'bg-blue-50',
    },
];



// Fill for the places you type (promo code, note to the host), so they don't look like blank white boxes.
const TYPING_FILL = '#FDF0EA';

// supabase-js hides the reply of a failed function call behind "non-2xx status code": read what the server actually said.
const readFunctionReply = async (data: any, error: any) => {
    if (data) return data;
    const response = error?.context;
    if (response && typeof response.json === 'function') {
        try {
            return await response.json();
        } catch {
            // no readable reply
        }
    }
    return null;
};

export default function CartScreen() {
    const router = useRouter();
    const { cartItems, updateQuantity, removeFromCart, clearCart, getCartTotal, getCartCount } = useAppStore();
    const queryClient = useQueryClient();
    const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | null>(null);
    const [loading, setLoading] = useState(false);
    const [userEmail, setUserEmail] = useState<string | null>(null);
    const [promoInput, setPromoInput] = useState('');
    const [appliedPromo, setAppliedPromo] = useState<{ code: string; percent: number } | null>(null);
    const [promoError, setPromoError] = useState('');
    const promoInputRef = useRef<TextInput>(null);
    const scrollRef = useRef<ScrollView>(null);
    const noteInputRef = useRef<TextInput>(null);
    const [orderNotes, setOrderNotes] = useState('');
    const { popup } = usePaystack();
    const insets = useSafeAreaInsets();

    const handleBack = () => {
        if (router.canGoBack()) {
            router.back();
        } else {
            router.replace('/(tabs)');
        }
    };

    const subtotal = getCartTotal();
    const discount = appliedPromo ? subtotal * (appliedPromo.percent / 100) : 0;
    const total = subtotal - discount;
    // Every seat in the cart shares one currency (the store refuses to mix them), so the first one speaks for all.
    const cartCurrency = cartItems.length > 0 ? itemCurrency(cartItems[0]) : undefined;
    // £ and $ events are paid through Stripe's own page; cedi events through Paystack (or free during the launch).
    const usesStripe = STRIPE_CHECKOUT && configForCurrency(cartCurrency)?.checkout === 'stripe';
    const freeCheckout = FREE_RESERVATIONS && !usesStripe;
    // Ghana (cedi) events can't be booked until Paystack is live
    const opensSoon = cartItems.length > 0 && !bookingOpenFor(cartCurrency);

    // Where the event happens: the host's home, or a place they picked ("other", e.g. a hall or a park). The banner and the
    // bottom bar say which, so nobody expects someone's living room and finds a venue. Older events have no answer: neutral wording.
    const firstListingId = cartItems[0]?.id;
    const { data: eventPlace } = useQuery({
        queryKey: ['cart-event-place', firstListingId],
        queryFn: async () => {
            const { data } = await supabase.from('listings').select('location_method, location_text').eq('id', firstListingId!).maybeSingle();
            return data as { location_method: 'home' | 'other' | null; location_text: string | null } | null;
        },
        enabled: !!firstListingId,
        staleTime: 5 * 60 * 1000,
    });
    const placeMethod = eventPlace?.location_method ?? null;
    const placeArea = (eventPlace?.location_text || '').trim();

    const [checkingPromo, setCheckingPromo] = useState(false);

    const handleApplyPromo = async () => {
        const code = promoInput.trim().toUpperCase();
        if (!code) return;
        setCheckingPromo(true);
        setAppliedPromo(null);
        try {
            const { data: promo, error } = await supabase
                .from('promo_codes')
                .select('*')
                .eq('code', code)
                .eq('active', true)
                .maybeSingle();

            if (error || !promo) {
                setPromoError(describePromoError('not_found'));
                return;
            }
            if (promo.expires_at && new Date(promo.expires_at) < new Date()) {
                setPromoError(describePromoError('expired'));
                return;
            }
            if (promo.max_redemptions != null && promo.redemption_count >= promo.max_redemptions) {
                setPromoError(describePromoError('exhausted'));
                return;
            }

            const user = await getLocalUser();
            if (user) {
                const { data: existingRedemption } = await supabase
                    .from('promo_redemptions')
                    .select('id')
                    .eq('code', code)
                    .eq('user_id', user.id)
                    .maybeSingle();
                if (existingRedemption) {
                    setPromoError(describePromoError('already_used'));
                    return;
                }
            }

            setAppliedPromo({ code: promo.code, percent: promo.discount_percent });
            setPromoError('');
        } finally {
            setCheckingPromo(false);
        }
    };

    // Fill the box from the clipboard (codes are shown in capitals and without stray spaces)
    const handlePastePromo = async () => {
        const text = (await pasteText()).trim().toUpperCase().replace(/\s+/g, '');
        if (text) {
            setPromoInput(text);
            setPromoError('');
        }
        promoInputRef.current?.focus();
    };

    const handleRemovePromo = () => {
        setAppliedPromo(null);
        setPromoInput('');
        setPromoError('');
    };

    // Get user info for Paystack
    useEffect(() => {
        const fetchUserInfo = async () => {
            const user = await getLocalUser();
            if (user) {
                setUserEmail(user.email || `${user.id.slice(0, 8)}@yendidii.app`);
            }
        };
        fetchUserInfo();
    }, []);

    const canSubmit = !opensSoon && (freeCheckout || usesStripe || !!paymentMethod);

    // The booking is in: empty the cart and tell the guest.
    const completeBooking = (title: string, message: string) => {
        clearCart();
        queryClient.invalidateQueries({ queryKey: ['orders-tab'] }); // the new booking shows on the Orders tab at once
        handleRemovePromo();
        setOrderNotes('');
        tapSuccess();
        // Then, once ever, offer "Tips & new tables" (lib/engagement.ts)
        Alert.alert(title, message, [{ text: 'View Seats', onPress: () => { router.replace('/(tabs)/orders'); setTimeout(() => { askPromoOptInOnce(); }, 700); } }]);
    };

    // After Stripe's page closes (paid, backed out, or swiped away): the server asks Stripe itself whether the payment
    // went through and only then books the seats. Safe to repeat: one payment only ever makes one booking.
    const confirmStripePayment = async (sessionId: string, cameBackPaid: boolean) => {
        setLoading(true);
        try {
            const { data, error } = await supabase.functions.invoke('stripe-checkout', { body: { action: 'confirm', session_id: sessionId } });
            const reply = await readFunctionReply(data, error);
            if (reply?.ok) {
                const hosts = (reply.order_ids?.length || 1) > 1 ? 'hosts' : 'host';
                completeBooking('Seat reserved! 🎉', `Payment received. Your seats have been sent to the ${hosts}.`);
                return;
            }
            if (reply?.error === 'payment_not_confirmed' && !cameBackPaid) {
                Alert.alert('Payment cancelled', 'No charges were made. Your cart is still saved.');
                return;
            }
            if (reply?.refunded || reply?.error === 'payment_refunded') {
                Alert.alert('Payment refunded', `We couldn't book these seats (${describeCheckoutError(reply?.error)}). Your payment has been refunded in full.`);
                return;
            }
            throw new Error(reply?.error || error?.message || 'not confirmed yet');
        } catch {
            Alert.alert(
                'Checking your payment',
                "We couldn't confirm your payment yet. If you paid, your seat is safe and will show in your bookings shortly. You will not be charged twice.",
                [
                    { text: 'Check again', onPress: () => confirmStripePayment(sessionId, cameBackPaid) },
                    { text: 'Later', style: 'cancel' },
                ]
            );
        } finally {
            setLoading(false);
        }
    };

    // £ and $ events: the server prices the cart and opens Stripe's own payment page for exactly that amount.
    const payWithStripe = async (cartPayload: { listing_id: string; quantity: number }[], promoCode: string | null) => {
        setLoading(true);
        let started: any;
        try {
            const { data, error } = await supabase.functions.invoke('stripe-checkout', {
                body: { items: cartPayload, promo_code: promoCode, notes: orderNotes.trim() || null },
            });
            started = await readFunctionReply(data, error);
        } catch {
            started = null;
        }
        setLoading(false);
        if (!started?.ok || !started.url) {
            if (started?.error) Alert.alert('Cart needs attention', describeCheckoutError(started.error));
            else Alert.alert('Checkout unavailable', 'We could not open the payment page right now. You have not been charged. Please try again in a moment.');
            return;
        }
        // Ephemeral: no "wants to use … to sign in" prompt, and nothing from the payment page is kept afterwards.
        const result = await WebBrowser.openAuthSessionAsync(started.url, 'yendidii://stripe-return', { preferEphemeralSession: true });
        const cameBackPaid = result.type === 'success' && result.url.includes('status=success');
        await confirmStripePayment(started.session_id, cameBackPaid);
    };

    const handlePlaceOrder = async () => {
        if (opensSoon) {
            Alert.alert('Booking opens soon', BOOKING_OPENS_SOON_MESSAGE);
            return;
        }
        if (!freeCheckout && !usesStripe && !paymentMethod) {
            Alert.alert('Payment Required', 'Please select a payment method to continue.');
            return;
        }
        if (cartItems.length === 0) {
            Alert.alert('Cart Empty', 'Add some meals to your cart first!');
            return;
        }
        const user = await getLocalUser();
        if (!user) {
            router.push('/login');
            return;
        }
        // Same check again at payment, in case the cart was filled before verification was required.
        if (REQUIRE_ID_TO_BOOK && !(await canBook())) {
            setAfterIdGate(handlePlaceOrder); // "Maybe later" carries straight on to payment
            router.push(idVerificationHref('/cart'));
            return;
        }

        const selectedOption = PAYMENT_OPTIONS.find(p => p.id === paymentMethod);
        const cartPayload = cartItems.map(item => ({ listing_id: item.id, quantity: item.quantity }));
        const promoCode = appliedPromo?.code || null;

        // The server prices the cart: the phone never decides what is charged.
        setLoading(true);
        let quote: any;
        try {
            const { data, error } = await supabase.functions.invoke('place-order', { body: { preflight: true, items: cartPayload, promo_code: promoCode } });
            if (error) throw error;
            quote = data;
        } catch {
            setLoading(false);
            Alert.alert('Checkout unavailable', 'We could not check your cart right now. You have not been charged. Please try again in a moment.');
            return;
        }
        setLoading(false);
        if (!quote?.ok) {
            Alert.alert('Cart needs attention', describeCheckoutError(quote?.error));
            return;
        }
        if (Math.round(quote.total * 100) !== Math.round(total * 100)) {
            Alert.alert('Price updated', `The total is now ${formatMoney(quote.total, cartCurrency, 2)}. Please review your cart and try again.`);
            return;
        }

        if (usesStripe) {
            await payWithStripe(cartPayload, promoCode);
            return;
        }

        // The Paystack pop-up takes the amount in cedis (it converts to pesewas itself), so pass the price as it is. Passing pesewas here
        // charged 100 times too much. The server compares the amount Paystack actually took with its own price in pesewas.
        const amountInCedis = Math.round(quote.total * 100) / 100;
        const reference = `YD_${Date.now()}_${user.id.slice(0, 6)}`;
        const email = userEmail || `${user.id.slice(0, 8)}@yendidii.app`;

        // Creates the orders on the server once the payment is confirmed. Safe to repeat: the same reference only ever makes orders once.
        const placeOrders = async (paymentReference: string) => {
            const { data, error } = await supabase.functions.invoke('place-order', {
                body: { items: cartPayload, promo_code: promoCode, reference: paymentReference, payment_method: FREE_RESERVATIONS ? 'free' : paymentMethod, notes: orderNotes.trim() || null },
            });
            if (error || !data?.ok) {
                // supabase-js hides the reply of a failed call behind "non-2xx status code": read what the server actually said.
                let reason = data?.error as string | undefined;
                const response = (error as any)?.context;
                if (!reason && response && typeof response.json === 'function') {
                    try {
                        const body = await response.json();
                        reason = body?.error || body?.message;
                    } catch {
                        // keep the generic message
                    }
                }
                throw new Error(reason || error?.message || 'Could not create your order');
            }
            return data;
        };

        const finishOrder = async (paymentReference: string) => {
            setLoading(true);
            try {
                const placed = await placeOrders(paymentReference);
                completeBooking(
                    FREE_RESERVATIONS ? "Seat reserved! 🎉" : "Payment Successful! 🎉",
                    FREE_RESERVATIONS
                        ? `Your seats have been sent to the host${(placed.order_ids?.length || 1) > 1 ? 's' : ''}. No payment was needed.`
                        : `Your seats have been sent to the host${(placed.order_ids?.length || 1) > 1 ? 's' : ''}.\nPayment: ${selectedOption?.name}\nRef: ${paymentReference.slice(0, 15)}...`
                );
            } catch (err: any) {
                // The money was taken but the order could not be created: keep the reference and let them retry safely.
                Alert.alert(
                    "Order Error",
                    `Your payment went through but we couldn't create your order yet (${err.message}). You will not be charged again.\n\nReference: ${paymentReference}`,
                    [
                        { text: 'Try Again', onPress: () => finishOrder(paymentReference) },
                        { text: 'Later', style: 'cancel' },
                    ]
                );
            } finally {
                setLoading(false);
            }
        };

        // Free reservations skip Paystack altogether.
        if (FREE_RESERVATIONS) {
            await finishOrder(reference);
            return;
        }

        popup.checkout({
            email,
            amount: amountInCedis,
            reference,
            metadata: { payment_method: paymentMethod },
            onSuccess: async (response: any) => {
                await finishOrder(response.reference || reference);
            },
            onCancel: () => {
                Alert.alert("Payment Cancelled", "No charges were made. Your cart is still saved.");
            },
            onError: (error: any) => {
                Alert.alert("Payment Failed", error?.message || "Something went wrong with the payment. Please try again.");
            },
        } as any);
    };

    // Empty Cart
    if (cartItems.length === 0) {
        return (
            <SafeAreaView className="flex-1 bg-surface" edges={['top']}>
                <View className="flex-1 bg-warm-cream">
                <View className="flex-row items-center px-6 py-4 bg-surface border-b border-gray-100">
                    <TouchableOpacity onPress={() => handleBack()} className="mr-4">
                        <ChevronLeft size={28} color="#2D241E" />
                    </TouchableOpacity>
                    <Text className="text-xl font-bold text-text-main font-sans-bold">Secure Your Seat</Text>
                </View>
                <View className="flex-1 items-center justify-center px-8">
                    <ShoppingCart size={64} color="#D4D4D4" />
                    <Text className="text-xl font-bold text-text-main mt-6 mb-2 font-sans-bold">No seats yet</Text>
                    <Text className="text-text-sub text-center font-sans mb-8">Find a gathering you like and reserve a seat at the table.</Text>
                    <TouchableOpacity
                        className="bg-clay-primary px-8 py-4 rounded-2xl active:scale-95"
                        onPress={() => router.replace('/(tabs)')}
                    >
                        <Text className="text-white font-bold font-sans-bold">Browse Gatherings</Text>
                    </TouchableOpacity>
                </View>
                </View>
            </SafeAreaView>
        );
    }

    const hostName = cartItems[0]?.cookName?.trim();
    // The banner shows the gathering's own photo (the first one in the cart); the stock dine-in picture only fills in when there is none.
    const firstItem = cartItems[0];
    const bannerImage = firstItem?.image ? getDishImage(splitItemName(firstItem.name).title, firstItem.image) : DINE_IN_IMAGE;
    const seatCount = getCartCount();
    const CARD = { backgroundColor: palette.surface, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.22)', shadowColor: palette.ink, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.12, shadowRadius: 10, elevation: 3 } as const;
    const sectionTitle = { fontFamily: fonts.bold, fontSize: 18, color: palette.ink, marginBottom: 12 } as const;

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: palette.surface }} edges={['top']}>
            <View style={{ flex: 1, backgroundColor: palette.canvas }}>
            {/* Header */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: palette.surface, borderBottomWidth: 1, borderBottomColor: 'rgba(221,193,182,0.6)' }}>
                <TouchableOpacity onPress={() => handleBack()} style={{ padding: 8 }} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel="Back">
                    <ChevronLeft size={24} color={palette.accent} />
                </TouchableOpacity>
                <View style={{ alignItems: 'center' }}>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 18, color: palette.ink }}>Secure Your Seat</Text>
                    <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: palette.muted, marginTop: 1 }}>{seatCount} {seatCount === 1 ? 'seat' : 'seats'}{hostName ? ` · ${hostName}` : ''}</Text>
                </View>
                <View style={{ width: 40 }} />
            </View>

            <ScrollView
                ref={scrollRef}
                style={{ flex: 1 }}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="interactive"
                automaticallyAdjustKeyboardInsets
                contentContainerStyle={{ paddingBottom: 340 }}
            >

                {/* Where you will eat: the thing to be sure about before paying */}
                <View style={{ paddingHorizontal: 20, paddingTop: 20 }}>
                    <View style={{ ...CARD, height: 240, overflow: 'hidden' }}>
                        <Image source={bannerImage} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                        <LinearGradient
                            colors={['rgba(61,37,30,0)', 'rgba(61,37,30,0.85)']}
                            style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: '55%', justifyContent: 'flex-end', paddingHorizontal: 16, paddingBottom: 14, paddingTop: 10 }}
                        >
                            <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: palette.accent, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 9999, marginBottom: 6 }}>
                                {placeMethod === 'other' ? <MapPin size={12} color="#FFFFFF" /> : <Home size={12} color="#FFFFFF" />}
                                <Text style={{ fontFamily: fonts.bold, fontSize: 10, color: '#FFFFFF', letterSpacing: 0.8, textTransform: 'uppercase' }}>Dine-in</Text>
                            </View>
                            <Text style={{ fontFamily: fonts.extrabold, fontSize: 17, lineHeight: 22, color: '#FFFFFF' }}>
                                {placeMethod === 'home' ? "You'll eat at the host's home" : placeMethod === 'other' ? (placeArea ? `You'll eat together in ${placeArea}` : "You'll eat at the host's chosen spot") : "You'll eat at the host's table"}
                            </Text>
                            <Text style={{ fontFamily: fonts.medium, fontSize: 11.5, lineHeight: 16, color: 'rgba(255,255,255,0.9)', marginTop: 2 }}>
                                {placeMethod === 'other'
                                    ? "A shared table at a spot the host picked, not a delivery. You'll get the exact address once you've booked."
                                    : "A shared table, not a delivery. You'll get the address once you've booked."}
                            </Text>
                        </LinearGradient>
                    </View>
                </View>

                {/* Your seats */}
                <View style={{ paddingHorizontal: 20, marginTop: 24 }}>
                    <Text style={sectionTitle}>Your {seatCount === 1 ? 'seat' : 'seats'}</Text>
                    <View style={{ ...CARD, padding: 16 }}>
                        {cartItems.map((item, index) => {
                            const { title, option } = splitItemName(item.name);
                            return (
                                <View key={item.id} style={{ flexDirection: 'row', gap: 14, paddingVertical: 12, borderTopWidth: index > 0 ? 1 : 0, borderTopColor: 'rgba(221,193,182,0.6)' }}>
                                    <Image source={getDishImage(title, item.image)} style={{ width: 64, height: 64, borderRadius: 16 }} />
                                    <View style={{ flex: 1 }}>
                                        <Text style={{ fontFamily: fonts.bold, fontSize: 16, lineHeight: 21, color: palette.ink }} numberOfLines={2}>{title}</Text>
                                        <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: palette.muted, marginTop: 2 }}>
                                            {formatMoney(item.price, itemCurrency(item), 2)} per seat{option ? ` · ${option}` : ''}
                                        </Text>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: palette.canvas, borderRadius: 9999, padding: 4 }}>
                                                <TouchableOpacity
                                                    style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(194,83,39,0.3)' }}
                                                    onPress={() => { tapSelect(); updateQuantity(item.id, item.quantity - 1); }}
                                                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                                                    accessibilityLabel="Fewer seats"
                                                >
                                                    <Minus size={15} color={palette.ink} />
                                                </TouchableOpacity>
                                                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: palette.ink, minWidth: 26, textAlign: 'center' }}>{item.quantity}</Text>
                                                <TouchableOpacity
                                                    style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}
                                                    onPress={() => { tapSelect(); updateQuantity(item.id, item.quantity + 1); }}
                                                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                                                    accessibilityLabel="More seats"
                                                >
                                                    <Plus size={15} color="#FFFFFF" />
                                                </TouchableOpacity>
                                            </View>
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                                                <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: palette.ink }}>{formatMoney(item.price * item.quantity, itemCurrency(item), 2)}</Text>
                                                <TouchableOpacity onPress={() => removeFromCart(item.id)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="Remove">
                                                    <Trash2 size={18} color="#C62828" />
                                                </TouchableOpacity>
                                            </View>
                                        </View>
                                    </View>
                                </View>
                            );
                        })}
                    </View>
                </View>

                {/* Promo code and totals */}
                <View style={{ paddingHorizontal: 20, marginTop: 16 }}>
                    <View style={{ ...CARD, padding: 16 }}>
                        {appliedPromo ? (
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#F0FFF8', borderWidth: 1, borderColor: '#B2DFCC', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 14 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                                    <Check size={16} color="#007A33" />
                                    <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: '#007A33', flexShrink: 1 }}>{appliedPromo.code} applied · {appliedPromo.percent}% off</Text>
                                </View>
                                <TouchableOpacity onPress={handleRemovePromo} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="Remove promo code">
                                    <X size={16} color="#007A33" />
                                </TouchableOpacity>
                            </View>
                        ) : (
                            <View style={{ marginBottom: 14 }}>
                                <View style={{ flexDirection: 'row', gap: 8 }}>
                                    <Pressable
                                        onPress={() => promoInputRef.current?.focus()}
                                        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: TYPING_FILL, borderRadius: 14, paddingHorizontal: 12, borderWidth: 1, borderColor: 'rgba(194,83,39,0.35)' }}
                                    >
                                        <Tag size={16} color={palette.accent} />
                                        <TextInput
                                            ref={promoInputRef}
                                            placeholder="Promo code"
                                            placeholderTextColor="#7A5C53"
                                            autoCapitalize="characters"
                                            autoCorrect={false}
                                            autoComplete="off"
                                            spellCheck={false}
                                            returnKeyType="done"
                                            blurOnSubmit
                                            onSubmitEditing={handleApplyPromo}
                                            onFocus={() => setTimeout(() => scrollRef.current?.scrollTo({ y: 220, animated: true }), 250)}
                                            style={{ flex: 1, paddingVertical: 13, fontFamily: fonts.medium, fontSize: 14, color: palette.ink }}
                                            value={promoInput}
                                            onChangeText={(t) => { setPromoInput(t.toUpperCase().replace(/\s+/g, '')); setPromoError(''); }}
                                        />
                                        {!promoInput && clipboardAvailable() ? (
                                            <TouchableOpacity onPress={handlePastePromo} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="Paste promo code">
                                                <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: palette.accent }}>Paste</Text>
                                            </TouchableOpacity>
                                        ) : null}
                                    </Pressable>
                                    <TouchableOpacity
                                        onPress={handleApplyPromo}
                                        disabled={!promoInput.trim() || checkingPromo}
                                        style={{ paddingHorizontal: 20, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: promoInput.trim() ? palette.accent : '#E3CFC7' }}
                                    >
                                        {checkingPromo
                                            ? <ActivityIndicator size="small" color="white" />
                                            : <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: promoInput.trim() ? '#FFFFFF' : palette.muted }}>Apply</Text>}
                                    </TouchableOpacity>
                                </View>
                                {promoError ? <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: '#C62828', marginTop: 6 }}>{promoError}</Text> : null}
                            </View>
                        )}

                        <View style={{ gap: 8 }}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                <Text style={{ fontFamily: fonts.regular, fontSize: 14, color: palette.muted }}>Subtotal</Text>
                                <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: palette.ink }}>{formatMoney(subtotal, cartCurrency, 2)}</Text>
                            </View>
                            {appliedPromo ? (
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                    <Text style={{ fontFamily: fonts.regular, fontSize: 14, color: '#007A33' }}>Discount (-{appliedPromo.percent}%)</Text>
                                    <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: '#007A33' }}>-{formatMoney(discount, cartCurrency, 2)}</Text>
                                </View>
                            ) : null}
                        </View>
                        <View style={{ height: 1, backgroundColor: 'rgba(221,193,182,0.6)', marginVertical: 12 }} />
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                            <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: palette.ink }}>Total</Text>
                            <Text style={{ fontFamily: fonts.extrabold, fontSize: 24, color: palette.accent }}>{formatMoney(total, cartCurrency, 2)}</Text>
                        </View>
                    </View>
                </View>

                {/* Note for the host */}
                <View style={{ paddingHorizontal: 20, marginTop: 24 }}>
                    <Text style={sectionTitle}>Note for the host</Text>
                    <Text style={{ fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: palette.muted, marginTop: -6, marginBottom: 10 }}>
                        Allergies, dietary needs or anything the host should know before you arrive.
                    </Text>
                    <Pressable
                        onPress={() => noteInputRef.current?.focus()}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: TYPING_FILL, borderRadius: 18, paddingHorizontal: 16, borderWidth: 1, borderColor: 'rgba(194,83,39,0.35)' }}
                    >
                        <MessagesIcon size={20} />
                        <TextInput
                            ref={noteInputRef}
                            onFocus={() => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 250)}
                            placeholder="Type your note here (optional)"
                            placeholderTextColor="#7A5C53"
                            style={{ flex: 1, paddingVertical: 14, fontFamily: fonts.medium, fontSize: 14, color: palette.ink }}
                            value={orderNotes}
                            onChangeText={setOrderNotes}
                        />
                    </Pressable>
                </View>

                {/* £ and $ events: paid on Stripe's own secure page */}
                {usesStripe && (
                    <View style={{ paddingHorizontal: 20, marginTop: 28 }}>
                        <Text style={sectionTitle}>Payment</Text>
                        <View style={{ backgroundColor: '#FFF8F4', borderRadius: 22, borderWidth: 1.5, borderColor: 'rgba(194,83,39,0.3)', padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                            <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: 'rgba(194,83,39,0.18)', alignItems: 'center', justifyContent: 'center' }}>
                                <CreditCard size={21} color={palette.accent} />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: palette.ink }}>Card or Apple Pay</Text>
                                <Text style={{ fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: palette.muted, marginTop: 2 }}>You'll pay on the next screen, handled securely by Stripe. Your card details never touch YenDidii.</Text>
                            </View>
                        </View>
                    </View>
                )}

                {/* Free reservations: no payment to choose */}
                {freeCheckout && (
                    <View style={{ paddingHorizontal: 20, marginTop: 28 }}>
                        <View style={{ backgroundColor: '#FFF8F4', borderRadius: 22, borderWidth: 1.5, borderColor: 'rgba(194,83,39,0.3)', padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                            <ShieldCheck size={20} color="#007A33" />
                            <View style={{ flex: 1 }}>
                                <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: palette.ink }}>Free during our launch</Text>
                                <Text style={{ fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: palette.muted, marginTop: 2 }}>No payment is taken. Reserve your seat and the host will be notified.</Text>
                            </View>
                        </View>
                    </View>
                )}

                {/* Ghana (cedi) events while Paystack isn't live: nothing to pay with yet */}
                {opensSoon && (
                    <View style={{ paddingHorizontal: 20, marginTop: 28 }}>
                        <View style={{ backgroundColor: '#FFF8F4', borderRadius: 22, borderWidth: 1.5, borderColor: 'rgba(194,83,39,0.3)', padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                            <ShieldCheck size={20} color={palette.accent} />
                            <View style={{ flex: 1 }}>
                                <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: palette.ink }}>Booking opens soon</Text>
                                <Text style={{ fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: palette.muted, marginTop: 2 }}>{BOOKING_OPENS_SOON_MESSAGE}</Text>
                            </View>
                        </View>
                    </View>
                )}

                {/* Payment Method (Paystack, cedi events) */}
                {!freeCheckout && !usesStripe && !opensSoon && (
                <View style={{ paddingHorizontal: 20, marginTop: 28 }}>
                    <Text style={sectionTitle}>How would you like to pay?</Text>
                    {PAYMENT_OPTIONS.map((option) => {
                        const selected = paymentMethod === option.id;
                        const note = option.id === 'momo'
                            ? "You'll enter your Mobile Money number on the next screen, handled securely by Paystack."
                            : "You'll complete payment with your card or Apple Pay on the next screen, handled securely by Paystack.";
                        return (
                            <View
                                key={option.id}
                                style={{ backgroundColor: selected ? '#FFF8F4' : '#FFFDFC', borderRadius: 22, marginBottom: 12, borderWidth: selected ? 2 : 1.5, borderColor: selected ? palette.accent : 'rgba(194,83,39,0.3)', overflow: 'hidden' }}
                            >
                                <TouchableOpacity
                                    style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14 }}
                                    onPress={() => { tapSelect(); setPaymentMethod(selected ? null : option.id); }}
                                    activeOpacity={0.85}
                                    accessibilityRole="radio"
                                    accessibilityState={{ selected }}
                                >
                                    <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: 'rgba(194,83,39,0.18)', alignItems: 'center', justifyContent: 'center' }}>
                                        <option.Icon size={21} color={option.color} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: palette.ink }}>{option.name}</Text>
                                        <Text style={{ fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: palette.muted, marginTop: 1 }}>{option.subtitle}</Text>
                                    </View>
                                    {/* The radio: a dark ring when empty, solid terracotta with a tick when chosen */}
                                    <View
                                        style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: selected ? palette.accent : palette.muted, backgroundColor: selected ? palette.accent : '#FFFFFF' }}
                                    >
                                        {selected && <Check size={16} color="#FFFFFF" strokeWidth={3.5} />}
                                    </View>
                                </TouchableOpacity>

                                {selected && (
                                    <View style={{ paddingHorizontal: 16, paddingBottom: 14, paddingTop: 2, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                        <ShieldCheck size={15} color="#007A33" />
                                        <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 18, color: palette.bodyText, flex: 1 }}>{note}</Text>
                                    </View>
                                )}
                            </View>
                        );
                    })}
                </View>
                )}
            </ScrollView>

            {/* Bottom bar: the amount and the pay button */}
            <View
                style={{ position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: palette.surface, borderTopWidth: 1, borderTopColor: 'rgba(221,193,182,0.6)', paddingHorizontal: 20, paddingTop: 14, paddingBottom: insets.bottom + 14, shadowColor: palette.ink, shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.08, shadowRadius: 12, elevation: 12 }}
            >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                    {placeMethod === 'other' ? <MapPin size={15} color={palette.accent} /> : <Home size={15} color={palette.accent} />}
                    <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: palette.ink, flex: 1 }}>
                        {seatCount} {seatCount === 1 ? 'seat' : 'seats'} · {placeMethod === 'home' ? "dine-in at the host's home" : placeMethod === 'other' ? "dine-in at the host's chosen spot" : 'dine-in'}
                    </Text>
                    <Text style={{ fontFamily: fonts.extrabold, fontSize: 18, color: palette.accent }}>{freeCheckout ? 'Free' : formatMoney(total, cartCurrency, 2)}</Text>
                </View>
                <TouchableOpacity
                    style={{ height: 56, borderRadius: 9999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: loading || !canSubmit ? '#D9C3B9' : palette.accent, ...(!loading && canSubmit ? { shadowColor: palette.accent, shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.3, shadowRadius: 10, elevation: 5 } : {}) }}
                    onPress={handlePlaceOrder}
                    disabled={loading || !canSubmit}
                    activeOpacity={0.9}
                >
                    {loading ? (
                        <ActivityIndicator color="white" />
                    ) : (
                        <>
                            <Text style={{ fontFamily: fonts.bold, fontSize: 17, color: '#FFFFFF' }}>{opensSoon ? 'Booking opens soon' : freeCheckout ? 'Reserve seat' : usesStripe || paymentMethod ? `Pay ${formatMoney(total, cartCurrency, 2)}` : 'Choose how to pay'}</Text>
                            {canSubmit ? <CheckCircle size={18} color="white" /> : null}
                        </>
                    )}
                </TouchableOpacity>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 10 }}>
                    <ShieldCheck size={13} color={palette.muted} />
                    <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: palette.muted }}>{freeCheckout ? 'No payment needed' : 'Secure checkout, encrypted end-to-end'}</Text>
                </View>
            </View>
            </View>

            <ProcessLoader
                visible={loading}
                message={freeCheckout ? 'Reserving your seat...' : 'Processing Payment...'}
            />
        </SafeAreaView>
    );
}
