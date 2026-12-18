import React, { useState, useEffect } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, Share as RNShare, Alert } from 'react-native';
import { Image } from '@/components/AppImage';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, MessageCircle, Share2, Heart, BadgeCheck, MapPin, Star, ChefHat, Clock, Users, CheckCircle2, ChevronDown, ChevronUp, ArrowRight, Sun, Moon, Calendar, Utensils, Hourglass, Flag } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useQuery } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { formatDistanceToNow, format } from 'date-fns';
import { palette, type, fonts } from '@/constants/theme';
import { formatCardPrice } from '@/lib/money';
import SectionHeader from '@/components/SectionHeader';
import ReportSheet from '@/components/ReportSheet';
import { openConversationWithHost } from '@/lib/messaging';
import { useCurrentUserId } from '@/lib/useCurrentUserId';
import { useKitchenLandmarkAccess } from '@/lib/useKitchenLandmarkAccess';
import { HOST_DAY_SELECT, forGuests } from '@/lib/eventTiming';

const FAVORITE_COOKS_KEY = 'yendidii_favorite_cooks';

export default function CookProfileScreen() {
    const { id } = useLocalSearchParams();
    const router = useRouter();
    const [bioExpanded, setBioExpanded] = useState(false);
    const [showAllReviews, setShowAllReviews] = useState(false);
    const [reportReview, setReportReview] = useState<{ id: string; userId: string | null; name: string } | null>(null);
    const [isFavorite, setIsFavorite] = useState(false);
    const [openingChat, setOpeningChat] = useState(false);
    const me = useCurrentUserId();
    const canSeeLandmark = useKitchenLandmarkAccess(id as string);

    useEffect(() => {
        if (!id) return;
        AsyncStorage.getItem(FAVORITE_COOKS_KEY).then(raw => {
            if (raw) setIsFavorite(JSON.parse(raw).includes(id));
        });
    }, [id]);

    const toggleFavorite = async () => {
        const raw = await AsyncStorage.getItem(FAVORITE_COOKS_KEY);
        const current: string[] = raw ? JSON.parse(raw) : [];
        const updated = current.includes(id as string) ? current.filter(c => c !== id) : [...current, id as string];
        await AsyncStorage.setItem(FAVORITE_COOKS_KEY, JSON.stringify(updated));
        setIsFavorite(updated.includes(id as string));
    };

    const { data: cook, isLoading: isCookLoading } = useQuery({
        queryKey: ['cook', id],
        queryFn: async () => {
            const { data, error } = await supabase
                .from('profiles')
                .select('*, kitchen_image_url')
                .eq('id', id)
                .single();
            if (error) throw error;
            return data;
        },
        enabled: !!id,
    });

    const { data: meals, isLoading: isMealsLoading } = useQuery({
        queryKey: ['cook-meals', id],
        queryFn: async () => {
            const { data, error } = await supabase
                .from('listings')
                .select(`*, profiles(full_name, avatar_url), ${HOST_DAY_SELECT}`)
                .eq('cook_id', id)
                .eq('available', true);
            if (error) throw error;
            // Guests see the host's upcoming events only, bookable ones first.
            return forGuests(data);
        },
        enabled: !!id,
    });

    // Fetch cook application for extra details
    const { data: cookApp } = useQuery({
        queryKey: ['cook-application', id],
        queryFn: async () => {
            const { data } = await supabase
                .from('cook_applications')
                .select('kitchen_name, bio, location, location_description, specialties, cooking_frequency, max_session_capacity')
                .eq('user_id', id)
                .eq('status', 'approved')
                .single();
            return data;
        },
        enabled: !!id,
    });

    const { data: reviews, isLoading: isReviewsLoading } = useQuery({
        queryKey: ['cook-reviews', id],
        queryFn: async () => {
            const { data, error } = await supabase
                .from('reviews')
                .select('*, profiles:user_id (full_name, avatar_url)')
                .eq('cook_id', id)
                .order('created_at', { ascending: false });
            if (error) throw error;
            return data;
        },
        enabled: !!id,
    });

    // Upcoming gatherings = "Join the Pot" listings whose session hasn't started yet.
    const now = Date.now();
    const gatherings = (meals || [])
        .filter((m: any) => m.order_deadline && new Date(m.order_deadline).getTime() > now)
        .sort((a: any, b: any) => new Date(a.order_deadline).getTime() - new Date(b.order_deadline).getTime());
    const gatheringIds = gatherings.map((g: any) => g.id);

    // Seats already booked per gathering. `portions_available` is the live remaining
    // count, so booked + remaining reconstructs total capacity (same as listing/[id]).
    const { data: bookedByListing = {} } = useQuery({
        queryKey: ['cook-gathering-booked', id, gatheringIds.join(',')],
        queryFn: async () => {
            const { data, error } = await supabase
                .from('order_items')
                .select('listing_id, quantity, orders!inner(status)')
                .in('listing_id', gatheringIds)
                .neq('orders.status', 'Cancelled');
            if (error) return {} as Record<string, number>;
            const totals: Record<string, number> = {};
            (data || []).forEach((item: any) => {
                totals[item.listing_id] = (totals[item.listing_id] || 0) + item.quantity;
            });
            return totals;
        },
        enabled: gatheringIds.length > 0,
    });

    // Public track record (guests hosted, bookings done) from a database function, since visitors can't read a host's orders.
    // Null until that function exists in the database, then the tiles fall back to what the profile already has.
    const { data: hostStats } = useQuery({
        queryKey: ['host-public-stats', id],
        queryFn: async () => {
            const { data, error } = await supabase.rpc('host_public_stats', { p_cook_id: id as string });
            if (error) return null;
            const row = Array.isArray(data) ? data[0] : data;
            return row ? { bookingsDone: Number(row.bookings_done) || 0, guestsHosted: Number(row.guests_hosted) || 0 } : null;
        },
        enabled: !!id,
        staleTime: 5 * 60 * 1000,
    });

    const isLoading = isCookLoading || isMealsLoading;

    if (isLoading) {
        return (
            <View className="flex-1 items-center justify-center bg-brand-canvas">
                <ActivityIndicator size="large" color={palette.accent} />
            </View>
        );
    }

    if (!cook) {
        return (
            <View className="flex-1 items-center justify-center bg-brand-canvas px-6">
                <Text className="text-card text-brand-muted font-sans text-center">Host not found.</Text>
                <TouchableOpacity onPress={() => router.back()} className="mt-4">
                    <Text className="text-brand-accent font-bold font-sans-bold">Go Back</Text>
                </TouchableOpacity>
            </View>
        );
    }

    const kitchenName = cook.kitchen_name || cookApp?.kitchen_name;
    const cookBio = cook.bio || cookApp?.bio;
    const cookLocation = cook.location || cookApp?.location;
    const cookLandmark = cook.location_description || cookApp?.location_description;
    const specialties = cook.specialties || cookApp?.specialties || [];
    const capacity = cookApp?.max_session_capacity;
    const frequencyLabel = cookApp?.cooking_frequency
        ? cookApp.cooking_frequency.replace(/_/g, ' ').replace(/^./, (c: string) => c.toUpperCase())
        : null;
    const joinedDate = new Date(cook.created_at || cook.updated_at);

    const visibleReviews = showAllReviews ? reviews : reviews?.slice(0, 2);
    // The kitchen's own photos come first; the dish photos only fill in for kitchens that haven't added any.
    const kitchenPhotos: string[] = cook.kitchen_photos?.length ? cook.kitchen_photos : cook.kitchen_image_url ? [cook.kitchen_image_url] : [];
    const photos = Array.from(new Set(
        [...kitchenPhotos, ...((meals || []).flatMap((m: any) => (m.image ? m.image.split(',').map((s: string) => s.trim()) : [])))]
            .filter(Boolean)
    ));

    const handleMessage = async () => {
        if (openingChat) return;
        if (!me) {
            router.push('/login');
            return;
        }
        setOpeningChat(true);
        try {
            const conversationId = await openConversationWithHost(id as string);
            router.push(`/messages/${conversationId}`);
        } catch (e) {
            Alert.alert("Couldn't open the chat", 'Please check your connection and try again.');
        } finally {
            setOpeningChat(false);
        }
    };

    const handleShare = () => {
        RNShare.share({ message: `Check out ${kitchenName || cook.full_name || 'this kitchen'} on YenDidii!` });
    };

    return (
        <View className="flex-1 bg-brand-canvas">
            <ScrollView className="flex-1" showsVerticalScrollIndicator={false}>
                {/* Cover Hero & Action Bar */}
                <View className="h-72 w-full relative overflow-hidden">
                    <Image
                        source={{ uri: cook.kitchen_image_url || cook.avatar_url || 'https://media.screensdesign.com/gasset/175f3a6c-2804-4b82-9c4b-fd2a6a232277.png' }}
                        className="w-full h-full object-cover"
                    />
                    {/* Warm ambient gradient overlay */}
                    <LinearGradient
                        colors={['transparent', 'rgba(35,25,21,0.25)', 'rgba(35,25,21,0.8)']}
                        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
                    />

                    {/* Floating top nav */}
                    <View className="absolute top-12 left-0 right-0 px-5 flex-row items-center justify-between">
                        <TouchableOpacity
                            className="w-10 h-10 rounded-full bg-surface/85 items-center justify-center shadow-md active:scale-95"
                            onPress={() => router.back()}
                        >
                            <ArrowLeft size={20} color={palette.ink} />
                        </TouchableOpacity>
                        <View className="flex-row items-center gap-2">
                            <TouchableOpacity
                                className="w-10 h-10 rounded-full bg-surface/85 items-center justify-center shadow-md active:scale-95"
                                onPress={handleShare}
                            >
                                <Share2 size={18} color={palette.ink} />
                            </TouchableOpacity>
                            <TouchableOpacity
                                className="w-10 h-10 rounded-full bg-surface/85 items-center justify-center shadow-md active:scale-95"
                                onPress={toggleFavorite}
                            >
                                <Heart size={18} color={palette.accent} fill={isFavorite ? palette.accent : 'transparent'} />
                            </TouchableOpacity>
                        </View>
                    </View>

                </View>

                {/* Content sheet curving over the photo, same as the event page */}
                <View style={{ backgroundColor: palette.canvas, borderTopLeftRadius: 36, borderTopRightRadius: 36, marginTop: -32, paddingHorizontal: 20, paddingTop: 36, paddingBottom: 40, shadowColor: palette.ink, shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.07, shadowRadius: 12, elevation: 2 }}>
                    {/* Kitchen photo, name and verified seal (approved hosts: the application only loads when approved) */}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                        <Image
                            source={{ uri: cook.kitchen_image_url || cook.avatar_url || 'https://media.screensdesign.com/gasset/7b8349e8-337a-47c1-9718-f6066ab6fd1f.png' }}
                            style={{ width: 52, height: 52, borderRadius: 14, backgroundColor: '#F2DFD7', borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.35)' }}
                        />
                        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Text style={{ ...type.hero, color: palette.ink, lineHeight: 32, flexShrink: 1 }} numberOfLines={2}>
                                {kitchenName || cook.full_name || 'Cook'}
                            </Text>
                            {(cook.verified || !!cookApp) && <BadgeCheck size={24} color="#FFFFFF" fill={palette.accent} strokeWidth={2} />}
                        </View>
                    </View>

                    {/* About the kitchen, like the event description */}
                    {!!cookBio && (
                        <View style={{ marginBottom: 20 }}>
                            <Text style={{ ...type.body, fontFamily: fonts.medium, color: palette.bodyText, lineHeight: 22 }} numberOfLines={bioExpanded ? undefined : 3}>
                                {cookBio}
                            </Text>
                            {cookBio.length > 140 && (
                                <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', marginTop: 6 }} onPress={() => setBioExpanded(!bioExpanded)}>
                                    <Text style={{ ...type.body, fontFamily: fonts.bold, color: palette.accent }}>{bioExpanded ? 'Read less' : 'Read more'}</Text>
                                    {bioExpanded ? <ChevronUp size={14} color={palette.accent} /> : <ChevronDown size={14} color={palette.accent} />}
                                </TouchableOpacity>
                            )}
                        </View>
                    )}

                    {/* Host row, same as on the event page */}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 20 }}>
                        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(194, 83, 39,0.35)', alignItems: 'center', justifyContent: 'center' }}>
                            <Image
                                source={{ uri: cook.avatar_url || cook.kitchen_image_url || 'https://media.screensdesign.com/gasset/7b8349e8-337a-47c1-9718-f6066ab6fd1f.png' }}
                                style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#F2DFD7' }}
                            />
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={{ ...type.cardTitleSmall, color: palette.ink }} numberOfLines={1}>
                                Hosted by {cook.full_name || kitchenName || 'the host'}
                            </Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4, marginTop: 2 }}>
                                {!!cook.rating && <Star size={12} color={palette.accent} fill={palette.accent} />}
                                {!!cook.rating && <Text style={{ ...type.meta, fontFamily: fonts.bold, color: palette.ink }}>{cook.rating}</Text>}
                                <Text style={{ ...type.meta, color: palette.bodyText }}>
                                    {cook.rating ? '· ' : ''}Great Host · {(reviews?.length || 0) > 0 ? `${reviews?.length} ${reviews?.length === 1 ? 'review' : 'reviews'}` : 'No reviews yet'}
                                </Text>
                            </View>
                        </View>
                    </View>

                    <View style={{ height: 1, backgroundColor: 'rgba(86,66,59,0.15)', marginBottom: 20 }} />

                    {/* Three tiles, same as the event page */}
                    {(() => {
                        // Track record first: guests hosted and bookings done (real counts), then how often they host.
                        const bookings = hostStats ? hostStats.bookingsDone : (cook.served_count || 0);
                        const tiles = [
                            hostStats ? { icon: <Users size={16} color={palette.accent} />, title: hostStats.guestsHosted > 0 ? `${hostStats.guestsHosted} ${hostStats.guestsHosted === 1 ? 'Guest' : 'Guests'}` : 'No guests yet', sub: 'Hosted' } : null,
                            { icon: <CheckCircle2 size={16} color={palette.accent} />, title: bookings > 0 ? `${bookings} ${bookings === 1 ? 'Booking' : 'Bookings'}` : 'New Host', sub: bookings > 0 ? 'Completed' : 'First table soon' },
                            frequencyLabel ? { icon: <Clock size={16} color={palette.accent} />, title: frequencyLabel, sub: 'Hosting rhythm' } : null,
                        ].filter(Boolean) as { icon: React.ReactNode; title: string; sub: string }[];
                        return (
                            <View style={{ flexDirection: 'row', gap: 6, marginBottom: 16 }}>
                                {tiles.map((t) => (
                                    <View key={t.title} style={{ flex: 1, backgroundColor: palette.card, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 6, alignItems: 'center', gap: 4 }}>
                                        {t.icon}
                                        <View style={{ alignItems: 'center' }}>
                                            <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: palette.ink, textAlign: 'center' }} numberOfLines={1}>{t.title}</Text>
                                            <Text style={{ ...type.micro, fontFamily: fonts.medium, color: palette.bodyText, textAlign: 'center' }} numberOfLines={1}>{t.sub}</Text>
                                        </View>
                                    </View>
                                ))}
                            </View>
                        );
                    })()}

                    {/* Where / cooks / joined, in the same card style as When & Where on the event page */}
                    {(() => {
                        const iconBox = { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(194, 83, 39,0.12)' } as const;
                        const eyebrow = { ...type.micro, fontFamily: fonts.bold, color: palette.accent, letterSpacing: 0.8, marginBottom: 2 } as const;
                        const divider = <View style={{ height: 1, marginLeft: 52, backgroundColor: 'rgba(194, 83, 39,0.15)' }} />;
                        // Hosts often type "Located behind ..."; drop that lead-in so it reads "Behind ...".
                        const landmark = cookLandmark ? (() => { const t = String(cookLandmark).trim().replace(/^(located|situated)\s+/i, ''); return t.charAt(0).toUpperCase() + t.slice(1); })() : '';
                        const rows: { icon: React.ReactNode; label: string; title: string; line?: string }[] = [
                            { icon: <MapPin size={18} color={palette.accent} strokeWidth={2.25} />, label: 'WHERE', title: cookLocation || 'Ghana', line: cookLandmark ? (canSeeLandmark ? landmark : 'Exact spot shared once your booking is confirmed') : undefined },
                            ...(specialties.length > 0 ? [{ icon: <Utensils size={18} color={palette.accent} strokeWidth={2.25} />, label: 'COOKS', title: specialties.join(' · ') }] : []),
                            ...(!isNaN(joinedDate.getTime()) ? [{ icon: <Calendar size={18} color={palette.accent} strokeWidth={2.25} />, label: 'ON YENDIDII', title: `Joined ${format(joinedDate, 'MMMM yyyy')}` }] : []),
                        ];
                        return (
                            <View style={{ backgroundColor: palette.card, borderRadius: 16, paddingHorizontal: 14, marginBottom: 20 }}>
                                {rows.map((r, i) => (
                                    <React.Fragment key={r.label}>
                                        {i > 0 && divider}
                                        <View style={{ paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                                            <View style={iconBox}>{r.icon}</View>
                                            <View style={{ flex: 1 }}>
                                                <Text style={eyebrow}>{r.label}</Text>
                                                <Text style={{ ...type.cardTitleSmall, color: palette.ink }}>{r.title}</Text>
                                                {!!r.line && <Text style={{ ...type.meta, fontFamily: fonts.medium, color: palette.bodyText }}>{r.line}</Text>}
                                            </View>
                                        </View>
                                    </React.Fragment>
                                ))}
                            </View>
                        );
                    })()}

                    {/* Ask the host a question (not shown on your own kitchen) */}
                    {me !== id && (
                        <TouchableOpacity
                            onPress={handleMessage}
                            disabled={openingChat}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: palette.card, borderRadius: 16, paddingVertical: 14, borderWidth: 1, borderColor: palette.accent, marginBottom: 20, opacity: openingChat ? 0.6 : 1 }}
                        >
                            {openingChat ? <ActivityIndicator color={palette.accent} /> : <MessageCircle size={18} color={palette.accent} />}
                            <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.accent }}>
                                Message {kitchenName || cook.full_name || 'the host'}
                            </Text>
                        </TouchableOpacity>
                    )}

                    {/* Upcoming Gatherings */}
                    {gatherings.length > 0 && (
                        <>
                        <View style={{ height: 1, backgroundColor: 'rgba(86,66,59,0.15)', marginBottom: 20 }} />
                        <View style={{ gap: 16, marginBottom: 20 }}>
                            <SectionHeader inset={false} spacing={0} title="Upcoming Gatherings" subtitle="Join the table" badge={`${gatherings.length} Active`} />

                            {gatherings.map((g: any, idx: number) => {
                                const start = new Date(g.order_deadline);
                                const hour = start.getHours();
                                const partOfDay = hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
                                const remaining = g.portions_available || 0;
                                const booked = bookedByListing[g.id] || 0;
                                const total = remaining + booked;
                                const almostFull = remaining > 0 && remaining <= Math.max(2, Math.ceil(total * 0.25));
                                const soldOut = remaining === 0;
                                const accent = palette.accent;
                                const accentText = 'text-brand-accent';

                                return (
                                    <View key={g.id} className="rounded-2xl p-5 gap-4 overflow-hidden" style={{ backgroundColor: palette.card }}>

                                        <View className="flex-row items-start justify-between gap-3">
                                            <View className="flex-1 gap-0.5">
                                                <View className="flex-row items-center gap-2">
                                                    <View className="flex-row items-center gap-1">
                                                        {hour < 17 ? <Sun size={14} color={accent} /> : <Moon size={14} color={accent} />}
                                                        <Text className={`text-micro font-bold uppercase tracking-wider font-sans-bold ${accentText}`}>{partOfDay} Gathering</Text>
                                                    </View>
                                                    {almostFull && (
                                                        <View className="bg-error-container px-2 rounded-full">
                                                            <Text className="text-micro font-bold text-error-on-container font-sans-bold">Almost Full</Text>
                                                        </View>
                                                    )}
                                                </View>
                                                <Text className="text-card font-bold text-brand-ink font-sans-bold">{g.title}</Text>
                                                {/* Same date pill as the home feed cards */}
                                                <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 9999, backgroundColor: '#FFF1EC', borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.35)' }}>
                                                    <Calendar size={14} color={palette.accent} strokeWidth={2.25} />
                                                    <Text style={{ ...type.body, fontSize: 13, lineHeight: 18, fontFamily: fonts.medium, color: palette.ink }}>{format(start, "EEE, MMM d '•' h:mm a")}</Text>
                                                </View>
                                            </View>
                                            <View className="items-end">
                                                <Text className="text-section font-bold text-brand-accent font-sans-bold">{formatCardPrice(g.price, g.currency)}</Text>
                                                <Text className="text-micro text-brand-muted font-sans">per seat</Text>
                                            </View>
                                        </View>

                                        {/* Menu highlights */}
                                        {g.description ? (
                                            <View className="rounded-xl p-3 gap-1.5" style={{ backgroundColor: palette.surface }}>
                                                <Text style={{ ...type.micro, fontFamily: fonts.bold, color: palette.accent, letterSpacing: 0.8 }}>MENU HIGHLIGHTS</Text>
                                                <Text className="text-body text-brand-ink leading-snug font-sans" numberOfLines={4}>{g.description}</Text>
                                            </View>
                                        ) : null}

                                        {/* Seat tracker */}
                                        <View className="gap-1.5">
                                            <View className="flex-row items-center justify-between">
                                                <Text className="text-micro text-brand-muted font-medium font-sans-medium">Availability</Text>
                                                {soldOut || almostFull ? (
                                                    <View className="flex-row items-center gap-1">
                                                        <Hourglass size={12} color="#BA1A1A" />
                                                        <Text className="text-micro text-error font-bold font-sans-bold">
                                                            {soldOut ? 'Fully booked' : `Only ${remaining} of ${total} remaining`}
                                                        </Text>
                                                    </View>
                                                ) : (
                                                    <Text className="text-micro text-brand-accent font-bold font-sans-bold">{remaining} of {total} remaining</Text>
                                                )}
                                            </View>
                                            <View className="w-full h-2 rounded-full bg-brand-canvas overflow-hidden">
                                                <View
                                                    style={{ width: `${total > 0 ? (booked / total) * 100 : 0}%`, backgroundColor: soldOut || almostFull ? '#BA1A1A' : palette.accent }}
                                                    className="h-full rounded-full"
                                                />
                                            </View>
                                        </View>

                                        {/* Reserve CTA */}
                                        <TouchableOpacity
                                            disabled={soldOut}
                                            onPress={() => router.push(`/listing/${g.id}`)}
                                            className={`w-full h-12 px-6 rounded-2xl flex-row items-center justify-center gap-2 active:scale-[0.98] ${soldOut ? 'bg-outline-variant' : 'bg-brand-accent'}`}
                                        >
                                            <Utensils size={16} color="white" />
                                            <Text style={{ ...type.card, fontFamily: fonts.extrabold, color: 'white' }}>{soldOut ? 'Fully Booked' : 'Reserve a Seat'}</Text>
                                        </TouchableOpacity>
                                    </View>
                                );
                            })}
                        </View>
                        </>
                    )}

                    {/* Guest Reviews */}
                    <View style={{ height: 1, backgroundColor: 'rgba(86,66,59,0.15)', marginBottom: 20 }} />
                    <View style={{ gap: 16, marginBottom: 20 }}>
                        <SectionHeader inset={false} spacing={0} title="What Guests Are Saying" subtitle="Stories from the hearth" badge={cook.rating ? `★ ${cook.rating}` : undefined} />

                        {isReviewsLoading ? (
                            <View className="py-10 items-center justify-center">
                                <ActivityIndicator size="small" color={palette.accent} />
                            </View>
                        ) : visibleReviews && visibleReviews.length > 0 ? (
                            <>
                                {visibleReviews.map((review: any, idx: number) => (
                                    <View key={review.id} className="rounded-2xl p-4 gap-2" style={{ backgroundColor: palette.card }}>
                                        <View className="flex-row items-center justify-between">
                                            <View className="flex-row items-center gap-3 flex-1">
                                                {review.profiles?.avatar_url ? (
                                                    <Image source={{ uri: review.profiles.avatar_url }} className="w-9 h-9 rounded-full bg-gray-100" />
                                                ) : (
                                                    <View className={`w-9 h-9 rounded-full items-center justify-center ${idx % 2 === 0 ? 'bg-brand-accent' : 'bg-brand-ink'}`}>
                                                        <Text className="text-white font-bold font-sans-bold text-body">
                                                            {(review.profiles?.full_name || 'G')[0].toUpperCase()}
                                                        </Text>
                                                    </View>
                                                )}
                                                <View className="flex-1">
                                                    <Text className="text-body font-bold text-brand-ink font-sans-bold">{review.profiles?.full_name || 'Guest'}</Text>
                                                    <Text className="text-micro text-brand-muted font-sans">
                                                        Verified Guest · {formatDistanceToNow(new Date(review.created_at), { addSuffix: true })}
                                                    </Text>
                                                </View>
                                            </View>
                                            <View className="flex-row items-center">
                                                {[1, 2, 3, 4, 5].map((n) => (
                                                    <Star key={n} size={14} color={palette.accent} fill={n <= review.rating ? palette.accent : 'transparent'} />
                                                ))}
                                            </View>
                                        </View>
                                        {review.comment && (
                                            <Text className="text-body text-brand-muted font-sans italic leading-relaxed pt-1">“{review.comment}”</Text>
                                        )}
                                        {review.user_id !== me && (
                                            <TouchableOpacity
                                                onPress={() => setReportReview({ id: String(review.id), userId: review.user_id ?? null, name: review.profiles?.full_name || 'this guest' })}
                                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                                accessibilityRole="button"
                                                accessibilityLabel="Report this review"
                                                style={{ alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 4 }}
                                            >
                                                <Flag size={12} color={palette.muted} />
                                                <Text style={{ ...type.micro, color: palette.muted }}>Report</Text>
                                            </TouchableOpacity>
                                        )}
                                    </View>
                                ))}
                                {(reviews?.length || 0) > 2 && (
                                    <TouchableOpacity
                                        className="w-full h-11 rounded-2xl flex-row items-center justify-center gap-1 active:opacity-80"
                                        style={{ backgroundColor: palette.card }}
                                        onPress={() => setShowAllReviews(!showAllReviews)}
                                    >
                                        <Text className="text-body font-bold text-brand-accent font-sans-bold">
                                            {showAllReviews ? 'Show fewer stories' : `View all ${reviews?.length} guest stories`}
                                        </Text>
                                        {showAllReviews ? <ChevronUp size={16} color={palette.accent} /> : <ArrowRight size={16} color={palette.accent} />}
                                    </TouchableOpacity>
                                )}
                            </>
                        ) : (
                            <View className="py-6 items-center justify-center rounded-2xl" style={{ backgroundColor: palette.card }}>
                                <Text className="font-bold text-brand-ink text-card font-sans-bold mb-2">No reviews yet</Text>
                                <Text className="text-brand-muted text-center font-sans">Be the first to order and leave a review.</Text>
                            </View>
                        )}
                    </View>

                    {/* Kitchen story (from Kitchen Settings) */}
                    {!!cook.kitchen_story?.trim() && (
                        <View className="rounded-2xl p-5 gap-3" style={{ backgroundColor: palette.card, marginBottom: 20 }}>
                            <View className="flex-row items-center gap-2">
                                <ChefHat size={20} color={palette.accent} />
                                <Text className="text-card font-bold text-brand-ink font-sans-bold">Our Kitchen Story</Text>
                            </View>
                            <Text className="text-body text-brand-muted leading-relaxed font-sans">{cook.kitchen_story.trim()}</Text>
                        </View>
                    )}

                    {/* Kitchen Photos */}
                    {photos.length > 0 && (
                        <>
                        <View style={{ height: 1, backgroundColor: 'rgba(86,66,59,0.15)', marginBottom: 20 }} />
                        <View style={{ gap: 16, marginBottom: 20 }}>
                            <SectionHeader inset={false} spacing={0} title="Kitchen Photos" subtitle="Inside the kitchen" badge={photos.length > 1 ? `${photos.length} Photos` : undefined} />
                            {/* Swipe through the photos; the row runs to the screen edges like the event page's photo row */}
                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                decelerationRate="fast"
                                snapToInterval={252}
                                snapToAlignment="start"
                                style={{ marginHorizontal: -20 }}
                                contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}
                            >
                                {photos.map((uri, i) => (
                                    <View key={`${uri}-${i}`} style={{ width: 240, height: 170, borderRadius: 18, overflow: 'hidden', backgroundColor: '#F2DFD7' }}>
                                        <Image source={{ uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                                    </View>
                                ))}
                            </ScrollView>
                        </View>
                        </>
                    )}
                </View>
            </ScrollView>

            <ReportSheet
                visible={!!reportReview}
                onClose={() => setReportReview(null)}
                kind="review"
                targetId={reportReview?.id ?? ''}
                ownerId={reportReview?.userId}
                ownerName={reportReview?.name}
            />
        </View>
    );
}
