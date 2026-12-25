import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Pressable, ActivityIndicator, Dimensions, Share, StyleSheet, Modal, FlatList, Animated, Platform } from 'react-native';
import { Image } from '@/components/AppImage';
const { height } = Dimensions.get('window');
const width = CONTENT_W;
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
    ArrowLeft, Heart, Star, Plus, Minus, ChefHat, Flame,
    ShoppingCart, MapPin, Utensils, Navigation, Share2, Upload, Pencil, Flag,
    Sparkles, Shield, Check, BadgeCheck, Wifi, Music, Car, Droplet,
    Info, ChevronRight, CheckCircle2, Coffee, Users as UsersIcon, Leaf,
    Wheat, Soup, Apple, Fish, Cake, Sprout, X
} from 'lucide-react-native';

const CATEGORY_TAG_STYLES: { 
    [key: string]: { 
        bg: string; 
        border: string; 
        text: string; 
        iconBg: string; 
        iconColor: string; 
        icon: React.ComponentType<any> 
    } 
} = {
    'Rice Dishes': { bg: palette.surface, border: '#F2DFD7', text: palette.ink, iconBg: 'rgba(194, 83, 39,0.1)', iconColor: palette.accent, icon: Wheat },
    'Soups & Stews': { bg: palette.surface, border: '#F2DFD7', text: palette.ink, iconBg: 'rgba(194, 83, 39,0.1)', iconColor: palette.accent, icon: Soup },
    'Grills & Kebabs': { bg: palette.surface, border: '#F2DFD7', text: palette.ink, iconBg: 'rgba(194, 83, 39,0.1)', iconColor: palette.accent, icon: Flame },
    'Traditional Snacks': { bg: palette.surface, border: '#F2DFD7', text: palette.ink, iconBg: 'rgba(194, 83, 39,0.1)', iconColor: palette.accent, icon: Apple },
    'Seafood': { bg: '#EBF5FF', border: '#CCE5FF', text: palette.ink, iconBg: 'rgba(0,102,204,0.1)', iconColor: '#0066CC', icon: Fish },
    'Pastries': { bg: '#FFF0F5', border: '#FFD2E5', text: palette.ink, iconBg: 'rgba(194, 83, 39,0.1)', iconColor: palette.accent, icon: Cake },
    'Vegan': { bg: '#FFF1EC', border: 'rgba(194, 83, 39,0.3)', text: palette.ink, iconBg: 'rgba(194, 83, 39,0.12)', iconColor: palette.accent, icon: Leaf },
    'Vegetarian': { bg: '#FFF1EC', border: 'rgba(194, 83, 39,0.3)', text: palette.ink, iconBg: 'rgba(194, 83, 39,0.12)', iconColor: palette.accent, icon: Sprout }
};

const DEFAULT_TAG_STYLE = { bg: palette.surface, border: '#F2DFD7', text: palette.ink, iconBg: 'rgba(132,82,60,0.1)', iconColor: palette.muted, icon: Utensils };
import { LinearGradient } from 'expo-linear-gradient';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { getLocalUser } from '@/lib/currentUser';
import { useAppStore } from '@/lib/store';
import { confirmCartCurrency } from '@/lib/cartCurrency';
import { formatMoney } from '@/lib/money';
import { eventShareLink } from '@/lib/shareLink';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getDishImage } from '@/constants/Images';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { syncWatch } from '@/lib/engagement';
import MapView, { Marker, PROVIDER_DEFAULT } from 'react-native-maps';
import SeatStack from '@/components/SeatStack';
import ShimmerImage from '@/components/ShimmerImage';
import { SESSION_SERVING_CAP } from '@/lib/schedule';
import { formatPotCountdown } from '@/lib/countdown';
import TimeLocationCards from '@/components/TimeLocationCards';
import { palette, type, fonts, cardShadow } from '@/constants/theme';
import { FREE_RESERVATIONS, bookingOpenFor } from '@/lib/launchMode';
import { tapSelect } from '@/lib/haptics';
import { useKitchenLandmarkAccess } from '@/lib/useKitchenLandmarkAccess';
import KitchenMap from '@/components/KitchenMap';
import { bookingClosesAt } from '@/lib/eventTiming';
import { REQUIRE_ID_TO_BOOK, canBook, idVerificationHref, setAfterIdGate } from '@/lib/idVerification';
import SectionHeader from '@/components/SectionHeader';
import CourseList, { Course } from '@/components/CourseList';
import TableGuests from '@/components/TableGuests';
import { useListingGuests } from '@/lib/useListingGuests';
import GatheringNotes from '@/components/GatheringNotes';
import { servingStyleOf } from '@/constants/servingStyles';
import ReportSheet from '@/components/ReportSheet';
import { format } from 'date-fns';
import { CONTENT_W, IS_TABLET } from '@/lib/layout';

// iPad: the page reads as a centred column this wide; the cream card and the booking bar still span the screen.
const TABLET_COLUMN = 720;
// Side padding that centres that column. On a phone it's the usual 20.
const SIDE_PAD = IS_TABLET ? Math.max(20, (CONTENT_W - TABLET_COLUMN) / 2) : 20;


// Haversine formula → distance in km
function getDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number) {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function ListingDetailScreen() {
    const { id } = useLocalSearchParams();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const confirmedGuests = useListingGuests(Array.isArray(id) ? id[0] : (id as string | undefined));
    // The top bar fades in once the hero photo has scrolled away, so content never runs under the status bar and the floating buttons.
    // Photo slider height. iPad's screen is much wider, so a taller slider keeps the photos from being cropped into a thin strip.
    const HERO_HEIGHT = IS_TABLET ? 520 : 400;
    const TOP_BAR_HEIGHT = insets.top + 56;
    const scrollY = useRef(new Animated.Value(0)).current;
    const topBarOpacity = scrollY.interpolate({
        inputRange: [HERO_HEIGHT - TOP_BAR_HEIGHT - 70, HERO_HEIGHT - TOP_BAR_HEIGHT - 10],
        outputRange: [0, 1],
        extrapolate: 'clamp',
    });
    const { addToCart, removeFromCart, isCookMode, getCartCount } = useAppStore();
    const reserveLock = useRef(false);
    const [quantity, setQuantity] = useState(1);
    const [activeImageIndex, setActiveImageIndex] = useState(0);
    const [saved, setSaved] = useState(false);
    const [eaterLocation, setEaterLocation] = useState<{ lat: number; lng: number } | null>(null);
    const [selectedOption] = useState<'standard' | 'vip' | 'takeaway'>('standard');
    const [mapVisible, setMapVisible] = useState(false);
    const [photoTourVisible, setPhotoTourVisible] = useState(false);
    const [reportOpen, setReportOpen] = useState(false);
    const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
    const [now, setNow] = useState(() => Date.now());
    const photoTourScrollRef = useRef<ScrollView>(null);
    const heroSliderRef = useRef<ScrollView>(null);
    const lightboxRef = useRef<FlatList>(null);
    const FAVORITES_KEY = 'yendidii_favorites';

    // "Tap to confirm" on the date card. Deliberately not saved: leaving the page resets it, so guests confirm again on return.

    // Keep the pot countdown/seats card and the order-deadline gate live while
    // this screen stays open, instead of a snapshot frozen at first render.
    useEffect(() => {
        const interval = setInterval(() => setNow(Date.now()), 30000);
        return () => clearInterval(interval);
    }, []);

    // Load saved state from AsyncStorage
    useEffect(() => {
        AsyncStorage.getItem(FAVORITES_KEY).then(raw => {
            if (raw) {
                const ids: string[] = JSON.parse(raw);
                setSaved(ids.includes(id as string));
            }
        });
    }, [id]);

    const toggleSaved = async () => {
        try {
            const raw = await AsyncStorage.getItem(FAVORITES_KEY);
            const ids: string[] = raw ? JSON.parse(raw) : [];
            const isCurrentlySaved = ids.includes(id as string);
            const updated = isCurrentlySaved
                ? ids.filter(i => i !== id)
                : [...ids, id as string];
            await AsyncStorage.setItem(FAVORITES_KEY, JSON.stringify(updated));
            setSaved(!isCurrentlySaved);
            syncWatch(id as string, !isCurrentlySaved);
        } catch (_) {}
    };

    // Silently try to get eater's location for distance display
    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const { status } = await Location.requestForegroundPermissionsAsync();
                if (status !== 'granted' || cancelled) return;
                const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
                if (!cancelled) setEaterLocation({ lat: loc.coords.latitude, lng: loc.coords.longitude });
            } catch (_) {}
        })();
        return () => { cancelled = true; };
    }, []);

    // Fetch the listing + cook profile
    const { data: listing, isLoading, error } = useQuery({
        queryKey: ['listing', id],
        queryFn: async () => {
            const { data, error } = await supabase
                .from('listings')
                .select('*, profiles(id, full_name, kitchen_name, avatar_url, kitchen_image_url, rating, served_count, verified, location, location_description)')
                .eq('id', id as string)
                .single();
            if (error) throw error;
            return data;
        },
        enabled: !!id,
    });

    // "Join the Pot" — real count of seats already booked for this scheduled session.
    // `portions_available` already live-decrements as bookings come in (see cart.tsx),
    // so it IS the remaining-seats count; booked + remaining reconstructs total capacity.
    const { data: potBookedCount = 0 } = useQuery({
        queryKey: ['listing-order-count', id],
        queryFn: async () => {
            const { data, error } = await supabase
                .from('order_items')
                .select('quantity, orders!inner(status)')
                .eq('listing_id', id as string)
                .neq('orders.status', 'Cancelled');

            if (error) {
                console.error('Error fetching pot booked count:', error);
                return 0;
            }
            return (data || []).reduce((sum: number, item: any) => sum + item.quantity, 0);
        },
        enabled: !!id && !!listing && !!listing.order_deadline,
    });

    const canSeeLandmark = useKitchenLandmarkAccess(listing?.cook_id);

    // Fetch cook's application (bio, kitchen name, specialties, location)
    const { data: cookApp } = useQuery({
        queryKey: ['cook-application', listing?.cook_id],
        queryFn: async () => {
            const { data } = await supabase
                .from('cook_applications')
                .select('kitchen_name, bio, location, location_description, specialties, cooking_frequency, max_session_capacity')
                .eq('user_id', listing.cook_id)
                .eq('status', 'approved')
                .single();
            return data;
        },
        enabled: !!listing?.cook_id,
    });

    // Review count for the "★ rating · N reviews" line
    const { data: reviewCount } = useQuery({
        queryKey: ['cook-review-count', listing?.cook_id],
        queryFn: async () => {
            const { count } = await supabase
                .from('reviews')
                .select('id', { count: 'exact', head: true })
                .eq('cook_id', listing.cook_id);
            return count || 0;
        },
        enabled: !!listing?.cook_id,
    });

    // Check if current user is the owner of this listing
    const { data: currentUser } = useQuery({
        queryKey: ['current-user'],
        queryFn: async () => {
            return getLocalUser();
        }
    });

    const isOwner = currentUser?.id === listing?.cook_id;

    const dishImage = useMemo(() => {
        if (!listing) return { uri: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=800' };
        return getDishImage(listing.title, listing.image);
    }, [listing]);

    // The host's own photos for this listing, nothing else (no stock photos that would look like this table).
    // No photos uploaded: just the dish's fallback picture.
    const sliderImages = useMemo(() => {
        if (!listing) return [];
        const imgs = listing.image ? listing.image.split(',').map((s: string) => s.trim()).filter(Boolean) : [];
        if (imgs.length > 0) {
            return imgs.map((img: string) => getDishImage(listing.title, img));
        }
        return [getDishImage(listing.title, null)];
    }, [listing]);

    // Flat, swipeable sequence for the photo tour lightbox: the listing's own photos only
    const allPhotos = useMemo(() => sliderImages.map((img: any) => ({ image: img })), [sliderImages]);

    // Compute distance between eater and cook
    const distanceKm = useMemo(() => {
        if (eaterLocation && listing?.latitude && listing?.longitude) {
            return getDistanceKm(eaterLocation.lat, eaterLocation.lng, listing.latitude, listing.longitude);
        }
        return null;
    }, [eaterLocation, listing]);

    const distanceLabel = useMemo(() => {
        if (distanceKm != null) {
            return distanceKm < 1
                ? `${Math.round(distanceKm * 1000)} m away`
                : `${distanceKm.toFixed(1)} km away`;
        }
        return listing?.location_text || null;
    }, [distanceKm, listing]);

    // Pricing calculation
    const basePrice = useMemo(() => Number(listing?.price || 0), [listing]);

    const getOptionPrice = useCallback((option: 'standard' | 'vip' | 'takeaway') => {
        if (option === 'takeaway') {
            const discount = basePrice > 30 ? 15 : basePrice * 0.15;
            return Math.max(0, basePrice - discount);
        }
        return basePrice;
    }, [basePrice]);

    const currentPrice = getOptionPrice(selectedOption);

    const optionName = useMemo(() => {
        if (selectedOption === 'vip') return "Chef's Table VIP";
        if (selectedOption === 'takeaway') return "Takeaway / Express";
        return "Standard Dining Spot";
    }, [selectedOption]);

    const mapCoordinates = useMemo(() => {
        const lat = listing?.latitude || 5.6037;
        const lng = listing?.longitude || -0.1870;
        return {
            latitude: lat,
            longitude: lng,
            latitudeDelta: 0.008,
            longitudeDelta: 0.008,
        };
    }, [listing]);

    const deadlinePassed = !!listing?.order_deadline && new Date(listing.order_deadline).getTime() < now;
    // No booking on the dinner's day: it closes at 11:59 PM the night before (the host preps the night before)
    const bookingCloses = bookingClosesAt(listing?.order_deadline);
    const bookingClosed = deadlinePassed || (!!bookingCloses && bookingCloses.getTime() <= now);
    // The host paused new bookings, or cancelled the event (guests already booked can still open this page)
    const notTakingBookings = listing?.is_active === false || !!listing?.cancelled_at;
    // "Event started" only means something if the pot actually filled — a
    // deadline that passed with the session still mostly empty is a
    // different, more honest state, not a success worth the same copy.
    const potTotalSeats = (listing?.portions_available || 0) + potBookedCount;
    const potFilledEnough = potTotalSeats > 0 && potBookedCount >= potTotalSeats / 2;
    const potDidNotFill = deadlinePassed && !potFilledEnough;

    const handleAddToCart = async () => {
        if (!listing) return;
        if (bookingClosed || notTakingBookings) return;
        // A double tap must not run twice (it used to add the seats twice and open two checkouts).
        if (reserveLock.current) return;
        reserveLock.current = true;
        setTimeout(() => { reserveLock.current = false; }, 1500);
        // A cart is paid in one currency: if it holds seats in another, ask before replacing them.
        if (!(await confirmCartCurrency(listing.currency))) return;
        // Soft gate: browsing is free, but the first booking needs a verified ID (or "Maybe later" for now).
        if (REQUIRE_ID_TO_BOOK && !(await canBook())) {
            // After "Maybe later": add the seats and go straight to the cart to pay.
            setAfterIdGate(() => { addToCartNow(); router.push('/cart'); });
            router.push(idVerificationHref(`/listing/${listing.id}`));
            return;
        }
        // Straight to checkout: no holding step. If they back out, the seats wait under "To pay" in Seats.
        addToCartNow();
        router.push('/cart');
    };

    const addToCartNow = () => {
        if (!listing) return;
        // Replace this listing's seats instead of adding on top, so reserving again never grows the count.
        removeFromCart(listing.id);
        addToCart({
            id: listing.id, // Keep base listing.id to match backend validation constraints
            name: `${listing.title} (${optionName})`,
            image: listing.image || '',
            price: currentPrice,
            cookId: listing.cook_id,
            cookName: listing.profiles?.kitchen_name || cookApp?.kitchen_name || listing.profiles?.full_name || 'Host',
            currency: listing.currency,
        }, quantity);
    };

    const handleShare = async () => {
        if (!listing) return;
        try {
            // A web link (not yendidii://) so it is tappable in every chat app, and its page carries the event photo,
            // date and price, which WhatsApp, iMessage and Instagram show as the link preview.
            const link = eventShareLink(listing);
            const host = listing.profiles?.kitchen_name || cookApp?.kitchen_name || listing.profiles?.full_name;
            const text = `Come with me to "${(listing.title || '').trim()}"${host ? ` by ${host}` : ''} on YenDidii! 🍲`;
            // iOS builds the rich preview from `url`; Android only sends `message`, so the link goes in the text there.
            await Share.share(
                Platform.OS === 'ios'
                    ? { message: text, url: link }
                    : { title: `${listing.title} on YenDidii`, message: `${text}\n\n${link}` },
            );
        } catch (error) {
            console.error('Error sharing:', error);
        }
    };


    if (isLoading) {
        return (
            <View className="flex-1 items-center justify-center bg-surface">
                <ActivityIndicator size="large" color="#D65A31" />
            </View>
        );
    }

    if (error || !listing) {
        return (
            <View className="flex-1 items-center justify-center bg-surface px-6">
                <Text className="text-lg text-text-sub font-sans text-center mb-4">
                    Sorry, we couldn't find that listing.
                </Text>
                <TouchableOpacity onPress={() => router.back()}>
                    <Text className="text-clay-primary font-bold font-sans-bold">Go Back</Text>
                </TouchableOpacity>
            </View>
        );
    }

    return (
        <View style={{ flex: 1, backgroundColor: palette.canvas }}>
            {/* Top bar: fades in on scroll. A soft, nearly solid cream (a real blur would need the expo-blur native module). */}
            <Animated.View
                pointerEvents="none"
                style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    height: TOP_BAR_HEIGHT,
                    zIndex: 15,
                    opacity: topBarOpacity,
                    backgroundColor: palette.surface,
                    borderBottomWidth: 1,
                    borderBottomColor: 'rgba(194, 83, 39, 0.18)',
                    justifyContent: 'flex-end',
                    paddingBottom: 18,
                    paddingHorizontal: 20,
                }}
            >
                <Text numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 16, color: palette.ink, textAlign: 'left', marginLeft: 56, marginRight: 150 }}>
                    {listing.title || listing.name}
                </Text>
            </Animated.View>

            {/* Floating Top Navigation Overlay */}
            <View
                style={{
                    position: 'absolute',
                    left: 20,
                    right: 20,
                    top: insets.top + 8,
                    zIndex: 20,
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center'
                }}
            >
                <TouchableOpacity
                    style={{
                        width: 40,
                        height: 40,
                        borderRadius: 20,
                        backgroundColor: 'rgba(0,0,0,0.35)',
                        alignItems: 'center',
                        justifyContent: 'center',
                        shadowColor: palette.ink,
                        shadowOffset: { width: 0, height: 3 },
                        shadowOpacity: 0.18,
                        shadowRadius: 6,
                        elevation: 4
                    }}
                    onPress={() => router.back()}
                >
                    <ArrowLeft size={20} color="white" />
                </TouchableOpacity>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                    <TouchableOpacity
                        style={{
                            width: 40,
                            height: 40,
                            borderRadius: 20,
                            backgroundColor: 'rgba(0,0,0,0.35)',
                            alignItems: 'center',
                            justifyContent: 'center',
                            shadowColor: palette.ink,
                            shadowOffset: { width: 0, height: 3 },
                            shadowOpacity: 0.18,
                            shadowRadius: 6,
                            elevation: 4
                        }}
                        onPress={handleShare}
                    >
                        <Share2 size={18} color="white" />
                    </TouchableOpacity>
                    {!isOwner && (
                        <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel="Report this event"
                            style={{
                                width: 40,
                                height: 40,
                                borderRadius: 20,
                                backgroundColor: 'rgba(0,0,0,0.35)',
                                alignItems: 'center',
                                justifyContent: 'center',
                                shadowColor: palette.ink,
                                shadowOffset: { width: 0, height: 3 },
                                shadowOpacity: 0.18,
                                shadowRadius: 6,
                                elevation: 4
                            }}
                            onPress={() => setReportOpen(true)}
                        >
                            <Flag size={18} color="white" />
                        </TouchableOpacity>
                    )}
                    <TouchableOpacity
                        style={{
                            width: 40,
                            height: 40,
                            borderRadius: 20,
                            backgroundColor: 'rgba(0,0,0,0.35)',
                            alignItems: 'center',
                            justifyContent: 'center',
                            shadowColor: palette.ink,
                            shadowOffset: { width: 0, height: 3 },
                            shadowOpacity: 0.18,
                            shadowRadius: 6,
                            elevation: 4
                        }}
                        onPress={toggleSaved}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                        <Heart size={18} color={saved ? palette.accent : 'white'} fill={saved ? palette.accent : 'transparent'} />
                    </TouchableOpacity>
                </View>
            </View>

            <Animated.ScrollView
                style={{ flex: 1 }}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: 130 }}
                scrollEventThrottle={16}
                onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
            >
                {/* Hero Image Slider — curved bottom layout */}
                <View style={{ height: HERO_HEIGHT, width: '100%', position: 'relative' }}>
                    <ScrollView
                        ref={heroSliderRef}
                        horizontal
                        pagingEnabled
                        directionalLockEnabled
                        nestedScrollEnabled
                        showsHorizontalScrollIndicator={false}
                        onScroll={(e) => {
                            const contentOffset = e.nativeEvent.contentOffset.x;
                            const index = Math.round(contentOffset / width);
                            setActiveImageIndex(index);
                        }}
                        onMomentumScrollEnd={(e) => {
                            const index = Math.round(e.nativeEvent.contentOffset.x / width);
                            setActiveImageIndex(index);
                        }}
                        scrollEventThrottle={16}
                        style={{ width: '100%', height: '100%' }}
                    >
                        {sliderImages.map((img: any, index: number) => (
                            <Pressable
                                key={index}
                                style={{ width, height: '100%' }}
                                onPress={() => setPhotoTourVisible(true)}
                            >
                                <ShimmerImage source={img} style={{ width, height: '100%' }} />
                            </Pressable>
                        ))}
                    </ScrollView>

                    {/* Pagination dots indicator */}
                    {sliderImages.length > 1 && (
                        <View
                            style={{
                                position: 'absolute',
                                bottom: 48,
                                left: 0,
                                right: 0,
                                flexDirection: 'row',
                                justifyContent: 'center',
                                alignItems: 'center',
                                gap: 6,
                                zIndex: 10
                            }}
                        >
                            {sliderImages.map((_: any, idx: number) => (
                                <View
                                    key={idx}
                                    style={{
                                        width: idx === activeImageIndex ? 16 : 8,
                                        height: 8,
                                        borderRadius: 4,
                                        backgroundColor: idx === activeImageIndex ? 'white' : 'rgba(255, 255, 255, 0.5)'
                                    }}
                                />
                            ))}
                        </View>
                    )}

                </View>

                {/* White Content Card curving over the image */}
                <View
                    style={{
                        backgroundColor: palette.canvas,
                        borderTopLeftRadius: 36,
                        borderTopRightRadius: 36,
                        marginTop: -32,
                        paddingHorizontal: SIDE_PAD,
                        paddingTop: 40,
                        shadowColor: palette.ink,
                        shadowOffset: { width: 0, height: -4 },
                        shadowOpacity: 0.07,
                        shadowRadius: 12,
                        elevation: 2
                    }}
                >
                    {/* Title */}
                    <Text style={{ ...type.hero, color: palette.ink, lineHeight: 32, textAlign: 'left', marginBottom: 12 }}>
                        {listing.title}
                    </Text>

                    {/* Food description */}
                    {!!listing.description?.trim() && (
                        <Text style={{ ...type.body, fontFamily: fonts.medium, color: palette.bodyText, lineHeight: 22, textAlign: 'left', marginBottom: 20 }}>
                            {listing.description.trim()}
                        </Text>
                    )}

                    {/* Host: photo (opens their profile), name, and their reviews */}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 20 }}>
                        {/* Tapping the host's photo opens their profile */}
                        <TouchableOpacity
                            onPress={() => router.push(`/cook/${listing.cook_id}`)}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                            accessibilityLabel="Open the host's profile"
                            style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: 'rgba(194, 83, 39,0.35)', alignItems: 'center', justifyContent: 'center' }}
                        >
                            {(listing.profiles?.kitchen_image_url || listing.profiles?.avatar_url) ? (
                                <Image
                                    source={{ uri: listing.profiles?.kitchen_image_url || listing.profiles?.avatar_url }}
                                    style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: '#F2DFD7' }}
                                />
                            ) : (
                                <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: '#F2DFD7', alignItems: 'center', justifyContent: 'center' }}>
                                    <Text style={{ fontFamily: 'PlusJakartaSans_700Bold', fontSize: 21, color: '#944421' }}>
                                        {(listing.profiles?.kitchen_name || cookApp?.kitchen_name || listing.profiles?.full_name || 'H').trim().charAt(0).toUpperCase()}
                                    </Text>
                                </View>
                            )}
                            {/* Verified seal: accent-filled, white check (same seal as Kitchen Settings) */}
                            <View style={{ position: 'absolute', bottom: -2, right: -2 }}>
                                <BadgeCheck size={24} color="#FFFFFF" fill={palette.accent} strokeWidth={2} />
                            </View>
                        </TouchableOpacity>
                        <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={{ ...type.cardTitleSmall, color: palette.ink, textAlign: 'left' }} numberOfLines={1}>
                                Hosted by {listing.profiles?.kitchen_name || cookApp?.kitchen_name || listing.profiles?.full_name || 'the host'}
                            </Text>
                            {/* "Great Host" and the review count (underlined, opens the host's profile where the reviews are) */}
                            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 2 }}>
                                <Text style={{ ...type.meta, color: palette.bodyText }}>Great Host · </Text>
                                <TouchableOpacity onPress={() => router.push(`/cook/${listing.cook_id}`)} hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }} accessibilityRole="link">
                                    <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: palette.ink, textDecorationLine: 'underline' }}>
                                        {(reviewCount ?? 0) > 0 ? `${reviewCount} review${reviewCount === 1 ? '' : 's'}` : 'No reviews yet'}
                                    </Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </View>

                    {/* Thin Divider */}
                    <View style={{ height: 1, backgroundColor: 'rgba(86,66,59,0.15)', marginBottom: 20 }} />

                    {/* Highlights — three boxes, all from the event's real details */}
                    {(() => {
                        const where = (listing.location_text || cookApp?.location || listing.profiles?.location || '').split(',')[0].trim();
                        const courseCount = [listing.drinks, listing.starter, listing.main_dish, listing.sides_dessert].filter((v) => (v || '').trim()).length;
                        // The serving style, when the host picked one, replaces the generic line under the menu box
                        const serving = servingStyleOf(listing.serving_style);
                        const highlights = [
                            { icon: <MapPin size={16} color={palette.accent} />, title: where || 'Local gathering', sub: 'In their home' },
                            { icon: <Utensils size={16} color={palette.accent} />, title: courseCount > 0 ? `${courseCount}-Course Menu` : 'Home-cooked', sub: serving ? serving.label : courseCount > 0 ? 'Set by host' : 'By your host' },
                            { icon: <Shield size={16} color={palette.accent} />, title: 'Verified Host', sub: 'Checked by us' },
                        ];
                        return (
                            <View style={{ flexDirection: 'row', gap: 6, marginBottom: 16 }}>
                                {highlights.map((h) => (
                                    <View key={h.title} style={{ ...cardShadow, flex: 1, backgroundColor: '#FDFAF8', borderRadius: 12, paddingVertical: 8, paddingHorizontal: 6, alignItems: 'center', gap: 4 }}>
                                        {h.icon}
                                        <View style={{ alignItems: 'center' }}>
                                            <Text style={{ ...type.meta, fontFamily: 'PlusJakartaSans_600SemiBold', color: palette.ink, textAlign: 'center' }} numberOfLines={1}>{h.title}</Text>
                                            <Text style={{ ...type.micro, fontFamily: 'PlusJakartaSans_500Medium', color: palette.bodyText, textAlign: 'center' }} numberOfLines={1}>{h.sub}</Text>
                                        </View>
                                    </View>
                                ))}
                            </View>
                        );
                    })()}

                    {/* Hearth experience, host highlight, time & location */}
                    {(() => {
                        const start = listing.order_deadline ? new Date(listing.order_deadline) : null;
                        const scheduled = !!start && !isNaN(start.getTime());
                        // Placeholder date until sessions have real dates; swap in the booking's date when it exists.
                        const hostLocation = listing.location_text || cookApp?.location || listing.profiles?.location || 'Ghana';
                        // Nearby landmark line: the host's own "Nearby Landmark" (Kitchen settings). No landmark means no line.
                        const landmark = (cookApp?.location_description || listing.profiles?.location_description || '').trim();
                        // Hosts often type "Located behind the bus station"; drop that lead-in so it reads "Near the bus station".
                        const SMALL_WORDS = new Set(['of', 'the', 'and', 'at', 'on', 'in', 'to', 'by', 'near', 'behind', 'opposite', 'beside', 'next', 'close', 'across', 'off', 'along']);
                        const landmarkClean = landmark
                            .replace(/^(located|situated)\s+/i, '')
                            .replace(/(\p{L})-(\p{L})/gu, '$1 $2')
                            .split(/\s+/)
                            .map((w: string, i: number) => (i > 0 && SMALL_WORDS.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1)))
                            .join(' ');
                        const nearby = !canSeeLandmark && landmark ? 'Shared after booking' : landmark ? (/^(near|behind|opposite|next to|beside|close to|across|off|along|by)\b/i.test(landmarkClean) ? landmarkClean.charAt(0).toUpperCase() + landmarkClean.slice(1) : `Near ${landmarkClean}`) : '';

                        return (
                            <>
                            <View style={{ marginBottom: 20 }}>
                                <TimeLocationCards
                                    dateTitle={scheduled ? format(start as Date, 'EEEE, MMM d') : 'Saturday, Nov 14'}
                                    timeLine={scheduled ? format(start as Date, 'h:mm a') : '6:00 PM'}
                                    locationTitle={hostLocation}
                                    locationTag="Private Residence"
                                    locationLine={nearby}
                                />
                            </View>
                            {/* Where you'll be: the kitchen on a map, as its own section. Only when the listing has real coordinates (no made-up pin) */}
                            {!!listing.latitude && !!listing.longitude && !!listing.cook_id && (
                                <View style={{ marginBottom: 20 }}>
                                    <View style={{ height: 1, backgroundColor: 'rgba(86,66,59,0.15)', marginBottom: 12 }} />
                                    <KitchenMap
                                        hostId={listing.cook_id}
                                        listingId={String(listing.id)}
                                        latitude={Number(listing.latitude)}
                                        longitude={Number(listing.longitude)}
                                        publicPointMoved={!!listing.location_method}
                                        distanceLabel={distanceKm != null ? distanceLabel : null}
                                        fallbackArea={hostLocation}
                                    />
                                </View>
                            )}
                            </>
                        );
                    })()}

                    {/* Courses come only from what the host entered. No main dish entered means no Main Course card. */}
                    {(() => {
                        const drinks = (listing.drinks || '').trim();
                        const starter = (listing.starter || '').trim();
                        const mainDish = (listing.main_dish || '').trim();
                        const sides = (listing.sides_dessert || '').trim();
                        const cats = listing.category ? listing.category.split(',').map((c: string) => c.trim()).filter(Boolean) : [];
                        const courses: Course[] = [
                            ...(drinks ? [{ title: drinks, tag: 'Drinks' }] : []),
                            ...(starter ? [{ title: starter, tag: 'Starter' }] : []),
                            ...(mainDish ? [{
                                title: mainDish,
                                tag: 'Main Course',
                                highlight: true,
                                chips: cats.length > 0 ? cats : undefined,
                            }] : []),
                            ...(sides ? [{ title: sides, tag: 'Sides & Dessert' }] : []),
                        ];
                        // No courses entered yet: still show the menu section, so guests (and App Review) always find it,
                        // with a plain note instead of an empty gap.
                        if (courses.length === 0) {
                            return (
                                <>
                                    <View style={{ height: 1, backgroundColor: 'rgba(86,66,59,0.15)', marginBottom: 12 }} />
                                    <SectionHeader inset={false} title="On the Table" subtitle="The menu for this gathering" extraBottom={12} />
                                    <View style={{ ...cardShadow, backgroundColor: '#FDFAF8', borderRadius: 16, padding: 16, marginBottom: 20 }}>
                                        <Text style={{ ...type.body, fontFamily: fonts.medium, color: palette.bodyText, lineHeight: 21 }}>
                                            The host hasn't shared the menu yet. You can ask them once you've booked.
                                        </Text>
                                    </View>
                                </>
                            );
                        }
                        // A short teaser for the heading: the main dish without its quantity or "with ..." details, kept to one line.
                        const mainCore = mainDish.replace(/^\d+\s+/, '').split(/\s+(?:with|served|in|on)\s+|[,.;(]/i)[0].trim();
                        const mainShort = mainCore.length > 42 ? `${mainCore.slice(0, 40).trim()}…` : mainCore;
                        return (
                            <>
                                {/* Thin Divider */}
                                <View style={{ height: 1, backgroundColor: 'rgba(86,66,59,0.15)', marginBottom: 12 }} />
                                <SectionHeader
                                    inset={false}
                                    title="On the Table"
                                    subtitle={mainShort ? (courses.length === 1 ? mainShort : `${courses.length} courses · ${mainShort}`) : `${courses.length} ${courses.length === 1 ? 'course' : 'courses'} from the host`}
                                    badge={courses.length > 1 ? `${courses.length} Courses` : undefined}
                                    extraBottom={12}
                                />
                                <View style={{ marginBottom: 20 }}>
                                    <CourseList courses={courses} />
                                </View>
                            </>
                        );
                    })()}

                    {/* Thin Divider */}
                    <View style={{ height: 1, backgroundColor: 'rgba(86,66,59,0.15)', marginBottom: 12 }} />

                    {/* Who's at the table: the guests whose booking the host has confirmed */}
                    {(() => {
                        const totalSeats = SESSION_SERVING_CAP;
                        const spacesWaiting = Math.max(0, listing.portions_available ?? totalSeats);
                        const seatsClaimed = Math.max(0, totalSeats - spacesWaiting);
                        return (
                            <>
                                <SectionHeader
                                    inset={false}
                                    title="Who's at the Table"
                                    subtitle={`${seatsClaimed} seat${seatsClaimed === 1 ? '' : 's'} claimed • ${spacesWaiting} space${spacesWaiting === 1 ? '' : 's'} waiting`}
                                    extraBottom={12}
                                />
                                <View style={{ marginBottom: 20 }}>
                                    {confirmedGuests.length > 0 ? (
                                        <TableGuests
                                            showHeader={false}
                                            seatsClaimed={seatsClaimed}
                                            spacesWaiting={spacesWaiting}
                                            awaitingSeats={Math.max(0, seatsClaimed - confirmedGuests.reduce((n, g) => n + g.seats, 0))}
                                            guests={confirmedGuests.slice(0, 5).map((g) => ({ name: g.name, avatarUrl: g.avatarUrl, role: `${g.seats} seat${g.seats === 1 ? '' : 's'}` }))}
                                        />
                                    ) : (
                                        <View style={{ ...cardShadow, backgroundColor: '#FDFAF8', borderRadius: 16, padding: 16 }}>
                                            <Text style={{ ...type.body, fontFamily: fonts.medium, color: palette.bodyText, lineHeight: 21 }}>
                                                {seatsClaimed > 0
                                                    ? 'Guests appear here once the host has confirmed their booking.'
                                                    : 'No one has booked yet. Be the first to claim a seat.'}
                                            </Text>
                                        </View>
                                    )}
                                </View>
                            </>
                        );
                    })()}

                    {/* Gathering notes: the atmosphere and dietary tags the host picked. Hidden when none. */}
                    {(() => {
                        const atmosphere: string[] = listing.atmosphere_tags || [];
                        const dietary: string[] = listing.dietary_tags || [];
                        return (
                            <>
                                {/* Thin Divider */}
                                <View style={{ height: 1, backgroundColor: 'rgba(86,66,59,0.15)', marginBottom: 12 }} />
                                <SectionHeader
                                    inset={false}
                                    title="Gathering Notes"
                                    subtitle="How it's served, extras and dietary details to know before you come"
                                    extraBottom={12}
                                />
                                <View style={{ marginBottom: 20 }}>
                                    <GatheringNotes atmosphere={atmosphere} dietary={dietary} servingStyle={listing.serving_style} />
                                </View>
                            </>
                        );
                    })()}

                    {/* Thin Divider */}
                    <View style={{ height: 1, backgroundColor: 'rgba(86,66,59,0.15)', marginBottom: 12 }} />

                    {/* The host's own photos. Heading is the drinks they included; hidden when they added no photos. */}
                    {(() => {
                        const hostPhotos: string[] = listing.image ? listing.image.split(',').map((x: string) => x.trim()).filter(Boolean) : [];
                        if (hostPhotos.length === 0) return null;
                        const drinks = (listing.drinks || '').trim();
                        return (
                            <View style={{ marginBottom: 20 }}>
                                <SectionHeader
                                    inset={false}
                                    title={drinks || 'Step Into the Hearth'}
                                    subtitle="See what dining at this home looks and feels like"
                                    extraBottom={12}
                                />
                                <ScrollView
                                    horizontal
                                    showsHorizontalScrollIndicator={false}
                                    contentContainerStyle={{ gap: 12, paddingRight: 20 }}
                                >
                                    {hostPhotos.map((img, i) => (
                                        <View key={`${img}-${i}`} style={{ width: 220, height: 140, borderRadius: 18, overflow: 'hidden', shadowColor: palette.ink, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.14, shadowRadius: 8, elevation: 3 }}>
                                            <Image
                                                source={getDishImage(listing.title, img)}
                                                style={{ width: '100%', height: '100%' }}
                                                contentFit="cover"
                                            />
                                        </View>
                                    ))}
                                </ScrollView>
                            </View>
                        );
                    })()}


                </View>
            </Animated.ScrollView>

            {/* Bottom sticky checkout bar */}
            <View
                style={{
                    position: 'absolute',
                    bottom: 0,
                    left: 0,
                    right: 0,
                    backgroundColor: palette.surface,
                    borderTopWidth: 1.5,
                    borderTopColor: '#F2DFD7',
                    // iPad: the bar spans the screen but its buttons line up with the content column above
                    paddingHorizontal: SIDE_PAD,
                    paddingTop: 16,
                    paddingBottom: insets.bottom + 12,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    zIndex: 30
                }}
            >
                {isOwner && isCookMode ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flex: 1 }}>
                        <View style={{ flex: 1, marginRight: 16 }}>
                            <Text style={{ ...type.cardTitleSmall, color: palette.ink }}>Preview Mode</Text>
                            <Text style={{ ...type.meta, fontFamily: fonts.regular, color: palette.muted, marginTop: 2 }}>This is how eaters see your dining experience.</Text>
                        </View>
                        <TouchableOpacity
                            style={{
                                backgroundColor: palette.accent,
                                borderRadius: 16,
                                paddingVertical: 12,
                                paddingHorizontal: 20,
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 8,
                                shadowColor: palette.accent,
                                shadowOffset: { width: 0, height: 4 },
                                shadowOpacity: 0.25,
                                shadowRadius: 10,
                                elevation: 5
                            }}
                            onPress={() => router.push(`/(tabs)/cook?edit_id=${listing.id}`)}
                            activeOpacity={0.9}
                        >
                            <Pencil size={16} color="white" />
                            <Text style={{ ...type.cardTitleSmall, color: 'white' }}>Edit Event</Text>
                        </TouchableOpacity>
                    </View>
                ) : (
                    <>
                        {/* Quantity Counter */}
                        <View style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 14,
                            backgroundColor: palette.canvas,
                            borderRadius: 16,
                            paddingHorizontal: 12,
                            paddingVertical: 6,
                            borderWidth: 1,
                            borderColor: '#F2DFD7',
                            height: 52
                        }}>
                            <TouchableOpacity
                                onPress={() => { tapSelect(); setQuantity(q => Math.max(1, q - 1)); }}
                                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                style={{
                                    width: 36,
                                    height: 36,
                                    borderRadius: 10,
                                    backgroundColor: palette.surface,
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                }}
                            >
                                <Minus size={16} color={palette.accent} strokeWidth={2.5} />
                            </TouchableOpacity>
                            <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink, minWidth: 16, textAlign: 'center' }}>
                                {quantity}
                            </Text>
                            <TouchableOpacity
                                onPress={() => { tapSelect(); setQuantity(q => q + 1); }}
                                style={{
                                    width: 36,
                                    height: 36,
                                    borderRadius: 10,
                                    backgroundColor: palette.accent,
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                }}
                            >
                                <Plus size={16} color="white" strokeWidth={2.5} />
                            </TouchableOpacity>
                        </View>

                        {/* Booking CTA button */}
                        <TouchableOpacity
                            style={{
                                flex: 1,
                                backgroundColor: palette.accent,
                                borderRadius: 16,
                                height: 52,
                                flexDirection: 'column',
                                alignItems: 'center',
                                justifyContent: 'center',
                                shadowColor: palette.accent,
                                shadowOffset: { width: 0, height: 4 },
                                shadowOpacity: 0.25,
                                shadowRadius: 10,
                                elevation: 5
                            }}
                            onPress={handleAddToCart}
                            disabled={!listing.available || bookingClosed || notTakingBookings || listing.portions_available === 0 || !bookingOpenFor(listing.currency)}
                            activeOpacity={0.9}
                        >
                            <Text style={{ ...type.card, fontFamily: fonts.extrabold, color: 'white' }}>
                                {listing.cancelled_at ? 'Event cancelled' : deadlinePassed ? 'Orders Closed' : !bookingOpenFor(listing.currency) ? 'Booking opens soon' : listing.is_active === false ? 'Not taking bookings' : bookingClosed ? 'Booking closed' : listing.portions_available === 0 ? 'Fully booked' : 'Reserve seats'}
                            </Text>
                            <Text style={{ ...type.micro, color: 'rgba(255,255,255,0.85)', marginTop: 2 }}>
                                {FREE_RESERVATIONS ? 'Free during launch' : !bookingOpenFor(listing.currency) ? 'Save it with the heart for now' : `Total ${formatMoney(currentPrice * quantity, listing.currency, 2)}`}
                            </Text>
                        </TouchableOpacity>
                    </>
                )}
            </View>

            <ReportSheet
                visible={reportOpen}
                onClose={() => setReportOpen(false)}
                kind="listing"
                targetId={String(id)}
                ownerId={listing?.cook_id}
                ownerName={listing?.profiles?.kitchen_name || listing?.profiles?.full_name}
                onBlocked={() => router.back()}
            />

            {/* Photo tour */}
            <Modal visible={photoTourVisible} animationType="slide" onRequestClose={() => setPhotoTourVisible(false)}>
                <View style={{ flex: 1, backgroundColor: palette.surface, paddingTop: insets.top }}>
                    {/* Header */}
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 }}>
                        <TouchableOpacity onPress={() => setPhotoTourVisible(false)} style={{ padding: 8 }} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                            <ArrowLeft size={22} color={palette.ink} />
                        </TouchableOpacity>
                        <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink }}>Photo tour</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
                            <TouchableOpacity onPress={handleShare} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                                <Share2 size={19} color={palette.ink} />
                            </TouchableOpacity>
                            <TouchableOpacity onPress={toggleSaved} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                                <Heart size={19} color={saved ? palette.accent : palette.ink} fill={saved ? palette.accent : 'transparent'} />
                            </TouchableOpacity>
                        </View>
                    </View>


                    {/* Full photo list */}
                    <ScrollView ref={photoTourScrollRef} style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: 20, paddingBottom: insets.bottom + 32 }}>
                        {sliderImages.map((img: any, index: number) => (
                            <TouchableOpacity key={index} activeOpacity={0.9} onPress={() => setLightboxIndex(index)} style={{ paddingHorizontal: 20, marginBottom: 16 }}>
                                <Image source={img} style={{ width: '100%', height: 300, borderRadius: 24 }} contentFit="cover" />
                            </TouchableOpacity>
                        ))}
                    </ScrollView>

                    {/* Swipeable lightbox */}
                    {lightboxIndex !== null && (
                        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: palette.surface, zIndex: 100 }}>
                            <FlatList
                                ref={lightboxRef}
                                data={allPhotos}
                                keyExtractor={(_, i) => String(i)}
                                horizontal
                                pagingEnabled
                                showsHorizontalScrollIndicator={false}
                                initialScrollIndex={lightboxIndex}
                                getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
                                onMomentumScrollEnd={(e) => {
                                    const idx = Math.round(e.nativeEvent.contentOffset.x / width);
                                    setLightboxIndex(idx);
                                }}
                                renderItem={({ item }) => (
                                    <View style={{ width, height, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 }}>
                                        <Image
                                            source={item.image}
                                            style={{ width: width - 32, height: height * 0.7, borderRadius: 24 }}
                                            contentFit="contain"
                                        />
                                    </View>
                                )}
                            />

                            {/* Top controls */}
                            <View style={{ position: 'absolute', top: insets.top + 12, left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                <TouchableOpacity
                                    onPress={() => setLightboxIndex(null)}
                                    style={{
                                        width: 40,
                                        height: 40,
                                        borderRadius: 20,
                                        backgroundColor: palette.surface,
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        shadowColor: palette.ink,
                                        shadowOffset: { width: 0, height: 3 },
                                        shadowOpacity: 0.18,
                                        shadowRadius: 6,
                                        elevation: 4
                                    }}
                                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                >
                                    <X size={20} color={palette.ink} />
                                </TouchableOpacity>
                                <View
                                    style={{
                                        backgroundColor: palette.surface,
                                        paddingHorizontal: 12,
                                        paddingVertical: 8,
                                        borderRadius: 9999,
                                        shadowColor: palette.ink,
                                        shadowOffset: { width: 0, height: 3 },
                                        shadowOpacity: 0.18,
                                        shadowRadius: 6,
                                        elevation: 4
                                    }}
                                >
                                    <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: palette.ink }}>
                                        {lightboxIndex + 1} / {allPhotos.length}
                                    </Text>
                                </View>
                            </View>

                        </View>
                    )}
                </View>
            </Modal>
        </View>
    );
}
