import React, { useState, useCallback } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, LayoutAnimation } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { format } from 'date-fns';
import { ArrowLeft, Heart, Calendar as CalendarIcon, MapPin, Clock, Compass } from 'lucide-react-native';
import { Image } from '@/components/AppImage';
import HeartButton from '@/components/HeartButton';
import SectionHeader from '@/components/SectionHeader';
import ScreenHeader from '@/components/ScreenHeader';
import { supabase } from '@/lib/supabase';
import { FAVORITES_KEY } from '@/lib/profileScreenData';
import { syncWatch } from '@/lib/engagement';
import { getDishImage } from '@/constants/Images';
import { palette, type, fonts } from '@/constants/theme';
import { cardCurrencyLabel } from '@/lib/money';
import { HOST_DAY_SELECT, isPastEvent, isBookingClosed } from '@/lib/eventTiming';
import { showSeatsLeft } from '@/lib/seatsShown';

const EDGE = 'rgba(194, 83, 39,0.35)';
const TINT = 'rgba(194, 83, 39,0.12)';

// The guest's saved tables (the heart on any event card). Opens from the heart at the top of Home.
// Coming up first (soonest first), then the ones that are full, closed or over, faded, so nothing saved quietly disappears.
export default function WatchingScreen({ showBack = true }: { showBack?: boolean }) {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const [savedIds, setSavedIds] = useState<string[]>([]);
    const [listings, setListings] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);

    // Reload every time the screen comes into view, so a table hearted on Home shows up right away.
    useFocusEffect(useCallback(() => {
        let active = true;
        (async () => {
            try {
                const raw = await AsyncStorage.getItem(FAVORITES_KEY);
                const ids: string[] = raw ? JSON.parse(raw) : [];
                if (!active) return;
                setSavedIds(ids);
                if (ids.length === 0) { setListings([]); return; }
                const { data } = await supabase
                    .from('listings')
                    .select(`id, title, price, currency, image, order_deadline, portions_available, location_text, available, profiles(full_name, kitchen_name), ${HOST_DAY_SELECT}`)
                    .in('id', ids)
                    .limit(100);
                if (active) setListings(data || []);
            } catch (_) {
                // keep whatever was shown
            } finally {
                if (active) setLoading(false);
            }
        })();
        return () => { active = false; };
    }, []));

    const unsave = async (id: string) => {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        const next = savedIds.filter((x) => x !== id);
        setSavedIds(next);
        setListings((l) => l.filter((x) => x.id !== id));
        await AsyncStorage.setItem(FAVORITES_KEY, JSON.stringify(next)).catch(() => {});
        syncWatch(id, false);
    };

    const when = (l: any) => (l.order_deadline ? new Date(l.order_deadline).getTime() : Infinity);
    const upcoming = listings.filter((l) => !isPastEvent(l) && !isBookingClosed(l) && l.available !== false).sort((a, b) => when(a) - when(b));
    const ended = listings.filter((l) => !upcoming.includes(l)).sort((a, b) => when(b) - when(a));

    const card = (l: any, faded: boolean) => {
        const host = Array.isArray(l.profiles) ? l.profiles[0] : l.profiles;
        const kitchen = host?.kitchen_name || host?.full_name || 'Host';
        const firstImage = (l.image || '').split(',').map((x: string) => x.trim()).filter(Boolean)[0] || null;
        const past = isPastEvent(l);
        const status = past ? 'Past event' : l.portions_available === 0 ? 'Fully booked' : 'Booking closed';
        const seatsLeft = Number(l.portions_available ?? 0);
        return (
            <TouchableOpacity
                key={l.id}
                onPress={() => router.push(`/listing/${l.id}`)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={l.title}
                style={{ backgroundColor: palette.card, borderRadius: 18, padding: 12, flexDirection: 'row', gap: 14, shadowColor: palette.ink, shadowOffset: { width: 0, height: 4 }, shadowOpacity: faded ? 0.04 : 0.1, shadowRadius: 10, elevation: 2 }}
            >
                <View style={{ opacity: faded ? 0.5 : 1 }}>
                    <Image source={getDishImage(l.title, firstImage)} style={{ width: 96, height: 112, borderRadius: 14, backgroundColor: palette.canvas }} contentFit="cover" />
                </View>
                <View style={{ flex: 1, paddingRight: 30, justifyContent: 'center', opacity: faded ? 0.6 : 1 }}>
                    {!!l.location_text?.trim() && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 }}>
                            <MapPin size={12} color={palette.accent} strokeWidth={2.25} />
                            <Text numberOfLines={1} style={{ ...type.meta, color: palette.muted, flexShrink: 1 }}>{l.location_text.trim()}</Text>
                        </View>
                    )}
                    <Text numberOfLines={2} style={{ ...type.cardTitleSmall, fontSize: 15, color: palette.ink }}>{l.title}</Text>
                    <Text numberOfLines={1} style={{ ...type.meta, color: palette.bodyText, marginTop: 2 }}>by {kitchen}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, gap: 8 }}>
                        {faded ? (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 9999, backgroundColor: palette.inkWash }}>
                                <Clock size={11} color={palette.muted} />
                                <Text style={{ ...type.micro, color: palette.muted }}>{status}</Text>
                            </View>
                        ) : l.order_deadline ? (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 9999, backgroundColor: '#FFF1EC', borderWidth: 1, borderColor: EDGE, flexShrink: 1 }}>
                                <CalendarIcon size={11} color={palette.accent} />
                                <Text numberOfLines={1} style={{ ...type.micro, fontFamily: fonts.medium, color: palette.ink }}>{format(new Date(l.order_deadline), 'EEE, MMM d • h:mm a')}</Text>
                            </View>
                        ) : <View />}
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 8 }}>
                        <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink }}>
                            <Text style={{ fontSize: 12 }}>{cardCurrencyLabel(l.currency)}{(l.currency || 'GHS').toUpperCase() === 'GHS' ? ' ' : ''}</Text>{l.price}<Text style={{ ...type.meta, color: palette.muted }}> / seat</Text>
                        </Text>
                        {!faded && showSeatsLeft(seatsLeft) && (
                            <Text style={{ ...type.micro, fontFamily: fonts.bold, color: seatsLeft <= 2 ? palette.accent : palette.muted }}>
                                {seatsLeft <= 2 ? `Only ${seatsLeft} left` : `${seatsLeft} seats left`}
                            </Text>
                        )}
                    </View>
                </View>
                {/* Un-save */}
                <HeartButton saved onPress={() => unsave(l.id)} size={32} iconSize={15} style={{ position: 'absolute', top: 10, right: 10 }} />
            </TouchableOpacity>
        );
    };

    return (
        <View style={{ flex: 1, backgroundColor: palette.canvas }}>
            {/* Same header as Messages and Seats */}
            <ScreenHeader
                title="Watchlist"
                subtitle="Tables you've saved for later"
                left={showBack ? (
                    <TouchableOpacity onPress={() => router.back()} style={{ padding: 4 }} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="Back">
                        <ArrowLeft size={24} color={palette.ink} />
                    </TouchableOpacity>
                ) : undefined}
                right={savedIds.length > 0 ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 9999, backgroundColor: palette.accent }}>
                        <Heart size={13} color="white" fill="white" />
                        <Text style={{ ...type.micro, fontFamily: fonts.bold, color: 'white' }}>{savedIds.length} saved</Text>
                    </View>
                ) : undefined}
            />

            {loading ? (
                <ActivityIndicator color={palette.accent} style={{ marginTop: 40 }} />
            ) : listings.length === 0 ? (
                // Nothing saved yet: say what the heart does and give a way to go find a table
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 36, paddingBottom: insets.bottom + 80 }}>
                    <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: TINT, alignItems: 'center', justifyContent: 'center' }}>
                        <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}>
                            <Heart size={28} color="white" fill="white" />
                        </View>
                    </View>
                    <Text style={{ ...type.section, color: palette.ink, marginTop: 22, textAlign: 'center' }}>Nothing saved yet</Text>
                    <Text style={{ ...type.body, color: palette.bodyText, marginTop: 6, textAlign: 'center' }}>
                        Tap the heart on any table to keep it here, with its date and how many seats are left.
                    </Text>
                    <TouchableOpacity
                        onPress={() => router.push('/(tabs)/explore')}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        style={{ marginTop: 22, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 22, paddingVertical: 13, borderRadius: 14, backgroundColor: palette.accent }}
                    >
                        <Compass size={18} color="white" />
                        <Text style={{ ...type.body, fontFamily: fonts.bold, color: 'white' }}>Explore tables</Text>
                    </TouchableOpacity>
                </View>
            ) : (
                <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 22, paddingBottom: insets.bottom + 40 }}>
                    {upcoming.length > 0 && (
                        <View style={{ gap: 14, marginBottom: 26 }}>
                            <SectionHeader inset={false} spacing={0} title="Coming Up" subtitle="Soonest first. Book before the seats go" badge={`${upcoming.length}`} />
                            {upcoming.map((l) => card(l, false))}
                        </View>
                    )}
                    {ended.length > 0 && (
                        <View style={{ gap: 14 }}>
                            <SectionHeader inset={false} spacing={0} title="Missed or Full" subtitle="Tap the heart to clear them" />
                            {ended.map((l) => card(l, true))}
                        </View>
                    )}
                </ScrollView>
            )}
        </View>
    );
}
