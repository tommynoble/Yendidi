import React, { useMemo, useState, useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Image, ScrollView, ActivityIndicator, Animated, PanResponder, Dimensions, Modal, Pressable, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Star, ChevronRight, ChevronLeft, ChevronDown, Navigation, MapPin, ChefHat, Check, CalendarDays } from 'lucide-react-native';
import MapView, { Marker, PROVIDER_DEFAULT, Region } from 'react-native-maps';
import Svg, { Circle, ClipPath, Defs, Image as SvgImage } from 'react-native-svg';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCurrentCity } from '@/lib/useCurrentCity';
import { tapLight, tapSelect } from '@/lib/haptics';
import { parseEventAt, formatEventHero } from '@/lib/booking';
import { supabase } from '@/lib/supabase';
import * as Location from 'expo-location';
import { palette, type, fonts } from '@/constants/theme';
import { IS_TABLET } from '@/lib/layout';
import { formatMoney } from '@/lib/money';
import { HOST_DAY_SELECT, forGuests } from '@/lib/eventTiming';
import { showSeatsLeft } from '@/lib/seatsShown';

// iPad sizes for the "gatherings near you" rows; phones keep 78 and the theme's meta size.
const ROW_PHOTO = IS_TABLET ? 104 : 78;
const ROW_META = { fontSize: 13.5, lineHeight: 18 };

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

// Default region (Accra, Ghana)
const ACCRA_REGION: Region = {
    latitude: 5.6037,
    longitude: -0.1870,
    latitudeDelta: 0.08,
    longitudeDelta: 0.08,
};

type CookMarker = {
    id: string;
    name: string;
    avatar_url: string | null;
    latitude: number;
    longitude: number;
    rating: number | null;
    location: string | null;
    listing_count: number;
    listings: {
        id: string;
        title: string;
        price: number;
        currency?: string | null;
        image: string | null;
        category: string | null;
        available: boolean;
        order_deadline?: string | null;
        portions_available?: number | null;
    }[];
};

// ── Android-only map pin ────────────────────────────────────────────────────────────────────────────
// iOS uses the original inline <Marker> below, unchanged. On Android, react-native-maps 1.20 (new architecture)
// snapshots custom markers into cached bitmaps, which cropped our round photo pins (wedges, or only the top-left
// corner showing). This pin is drawn with SVG circles (a clip path is always exact), has a little padding so
// nothing touches the bitmap edge, and keeps tracksViewChanges on only until its photo has loaded.
const IS_ANDROID = Platform.OS === 'android';

function AndroidCookPin({ cook, isSelected, onPress }: { cook: CookMarker; isSelected: boolean; onPress: () => void }) {
    const raw = cook.listings[0]?.image;
    const photoUri = raw ? (raw.includes(',') ? raw.split(',')[0].trim() : raw) : null;
    const size = isSelected ? 62 : 54;
    const ring = isSelected ? 3 : 2.5;
    const [imageReady, setImageReady] = useState(!photoUri);
    const [tracking, setTracking] = useState(true);

    useEffect(() => {
        setTracking(true);
        if (!imageReady) return;
        const t = setTimeout(() => setTracking(false), 400);
        return () => clearTimeout(t);
    }, [imageReady, isSelected]);

    return (
        <Marker
            coordinate={{ latitude: cook.latitude, longitude: cook.longitude }}
            onPress={onPress}
            style={{ zIndex: isSelected ? 100 : 1 }}
            tracksViewChanges={tracking}
        >
            <View style={{ width: 82, alignItems: 'center', paddingTop: 10, paddingBottom: 4 }}>
                <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
                    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
                        <Defs>
                            <ClipPath id={`pin-${cook.id}`}>
                                <Circle cx={size / 2} cy={size / 2} r={size / 2 - ring} />
                            </ClipPath>
                        </Defs>
                        <Circle cx={size / 2} cy={size / 2} r={size / 2} fill={isSelected ? palette.accent : '#FFFFFF'} />
                        <Circle cx={size / 2} cy={size / 2} r={size / 2 - ring} fill={photoUri ? '#F3F4F6' : '#FFF1EC'} />
                        {photoUri ? (
                            <SvgImage
                                href={{ uri: photoUri }}
                                x={ring}
                                y={ring}
                                width={size - ring * 2}
                                height={size - ring * 2}
                                preserveAspectRatio="xMidYMid slice"
                                clipPath={`url(#pin-${cook.id})`}
                                onLoad={() => setImageReady(true)}
                            />
                        ) : null}
                    </Svg>
                    {!photoUri && <ChefHat size={22} color={palette.accent} />}
                </View>
                {cook.listings[0]?.price !== undefined && (
                    <View style={{ marginTop: 4, backgroundColor: isSelected ? palette.accent : palette.ink, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 20, elevation: 3 }}>
                        <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>{formatMoney(cook.listings[0].price, cook.listings[0].currency)}</Text>
                    </View>
                )}
            </View>
        </Marker>
    );
}

export default function ExploreMapScreen() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const mapRef = useRef<MapView>(null);
    // The area name in the pill, from the phone's location ("ACCRA, GH" -> "Accra"); "you" until it is known.
    const { data: currentCity } = useCurrentCity();
    const areaName = currentCity ? currentCity.split(',')[0].toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : 'you';

    // State
    const [selectedCook, setSelectedCook] = useState<CookMarker | null>(null);
    const [userLocation, setUserLocation] = useState<{ latitude: number; longitude: number } | null>(null);
    // The search area: how far from you gatherings can be (null = any distance), picked from the pill at the top.
    const [radiusKm, setRadiusKm] = useState<number | null>(null);
    const [areaOpen, setAreaOpen] = useState(false);
    const [mapReady, setMapReady] = useState(false);

    // Bottom sheet — peek (collapsed) and expanded snap points
    const PEEK_HEIGHT = 116;
    // Expanded, the drawer covers about 60% of the screen, so the pins in the top third stay visible and it never reaches the pill.
    const EXPANDED_HEIGHT = Math.round(SCREEN_HEIGHT * 0.62);
    const sheetY = useRef(new Animated.Value(EXPANDED_HEIGHT - PEEK_HEIGHT)).current;
    const sheetYValue = useRef(EXPANDED_HEIGHT - PEEK_HEIGHT);
    const [sheetExpanded, setSheetExpanded] = useState(false);

    useEffect(() => {
        const id = sheetY.addListener(({ value }) => { sheetYValue.current = value; });
        return () => sheetY.removeListener(id);
    }, [sheetY]);

    const snapSheet = (expanded: boolean) => {
        setSheetExpanded(expanded);
        Animated.spring(sheetY, {
            toValue: expanded ? 0 : EXPANDED_HEIGHT - PEEK_HEIGHT,
            useNativeDriver: true,
            bounciness: 4,
        }).start();
    };

    const panResponder = useRef(
        PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 4,
            onPanResponderGrant: () => {
                sheetY.setOffset(sheetYValue.current);
                sheetY.setValue(0);
            },
            onPanResponderMove: (_, gesture) => {
                const next = gesture.dy;
                const min = -(EXPANDED_HEIGHT - PEEK_HEIGHT);
                const max = EXPANDED_HEIGHT - PEEK_HEIGHT;
                sheetY.setValue(Math.max(min, Math.min(max, next)));
            },
            onPanResponderRelease: (_, gesture) => {
                sheetY.flattenOffset();
                const shouldExpand = gesture.dy < -60 || (gesture.vy < -0.5);
                const shouldCollapse = gesture.dy > 60 || (gesture.vy > 0.5);
                if (shouldExpand) snapSheet(true);
                else if (shouldCollapse) snapSheet(false);
                else snapSheet(sheetExpanded);
            },
        })
    ).current;

    // Get user's current location
    useEffect(() => {
        (async () => {
            try {
                const { status } = await Location.requestForegroundPermissionsAsync();
                if (status !== 'granted') return;

                // The last known position is instant; then a fresh fix. The map only reads its starting region once, so
                // it is moved to the person explicitly (below) instead of staying on Accra.
                const quick = await Location.getLastKnownPositionAsync({ maxAge: 30 * 60 * 1000 });
                if (quick) setUserLocation({ latitude: quick.coords.latitude, longitude: quick.coords.longitude });
                const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
                setUserLocation({
                    latitude: loc.coords.latitude,
                    longitude: loc.coords.longitude,
                });
            } catch (e) {
                console.error('Location error:', e);
            }
        })();
    }, []);

    // Fetch approved cooks with location data + their listings
    const { data: cooks = [], isLoading } = useQuery({
        queryKey: ['map-cooks'],
        queryFn: async () => {
            // Get all approved cooks with lat/lng
            const { data: profiles, error } = await supabase
                .from('profiles')
                .select('id, full_name, avatar_url, rating, latitude, longitude, location')
                .eq('role', 'COOK')
                .eq('cook_application_status', 'approved')
                .not('latitude', 'is', null)
                .not('longitude', 'is', null);

            if (error) {
                console.error('Error fetching cook profiles:', error);
                return [];
            }
            if (!profiles || profiles.length === 0) return [];

            // Get all available listings for these cooks
            const cookIds = profiles.map(p => p.id);
            const { data: listings, error: listingErr } = await supabase
                .from('listings')
                .select(`id, cook_id, title, price, currency, image, category, available, order_deadline, portions_available, ${HOST_DAY_SELECT}`)
                .in('cook_id', cookIds)
                .eq('available', true);

            if (listingErr) {
                console.error('Error fetching listings:', listingErr);
            }

            // Merge listings into cook profiles
            const cookMarkers: CookMarker[] = profiles.map(profile => {
                // Past events (their day is over) never put a host on the map.
                const cookListings = forGuests((listings || []).filter(l => l.cook_id === profile.id));
                return {
                    id: profile.id,
                    name: profile.full_name || 'Cook',
                    avatar_url: profile.avatar_url,
                    latitude: profile.latitude!,
                    longitude: profile.longitude!,
                    rating: profile.rating,
                    location: profile.location,
                    listing_count: cookListings.length,
                    listings: cookListings,
                };
            });

            return cookMarkers;
        },
        staleTime: 60 * 1000, // 1 minute
    });

    // Gatherings on the map: all of them, or only those within the chosen distance of you. (Home has the search and the category pills.)
    const kmBetween = (lat1: number, lon1: number, lat2: number, lon2: number) => {
        const R = 6371;
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLon = (lon2 - lon1) * Math.PI / 180;
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };
    const filteredCooks = useMemo(() => {
        // Only hosts with at least one open gathering get a pin, so every pin and card leads to a table you can book.
        const bookable = cooks.filter((c) => c.listings.length > 0);
        if (!radiusKm || !userLocation) return bookable;
        return bookable.filter((c) => kmBetween(userLocation.latitude, userLocation.longitude, c.latitude, c.longitude) <= radiusKm);
    }, [cooks, radiusKm, userLocation]);

    // Frame the pins: when the map is ready and the gatherings (or the distance) change, zoom to fit them all, so the camera is never out at sea.
    const pinKey = filteredCooks.map((c) => c.id).join(',');
    useEffect(() => {
        if (!mapReady || filteredCooks.length === 0) return;
        mapRef.current?.fitToCoordinates(
            filteredCooks.map((c) => ({ latitude: c.latitude, longitude: c.longitude })),
            { edgePadding: { top: insets.top + 130, right: 50, bottom: PEEK_HEIGHT + 110, left: 50 }, animated: true }
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mapReady, pinKey]);

    // Calculate distance between two points (km)
    const getDistance = (lat1: number, lon1: number, lat2: number, lon2: number): string => {
        const R = 6371;
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLon = (lon2 - lon1) * Math.PI / 180;
        const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        const d = R * c;
        return d < 1 ? `${Math.round(d * 1000)}m` : `${d.toFixed(1)}km`;
    };

    // Get price range for a cook
    const getPriceRange = (cook: CookMarker): string => {
        if (cook.listings.length === 0) return 'No listings';
        const prices = cook.listings.map(l => l.price);
        const min = Math.min(...prices);
        const max = Math.max(...prices);
        // A host's dinners all share their kitchen's currency, so the first one speaks for the range.
        const currency = cook.listings[0]?.currency;
        if (min === max) return formatMoney(min, currency);
        return `${formatMoney(min, currency)} - ${formatMoney(max, currency)}`;
    };

    // With no pins to frame (the effect above), the map would sit on its Accra starting point even for someone in
    // another country, so it moves to the person instead. Only once, so it never yanks the map while they look around.
    const centredOnUser = useRef(false);
    useEffect(() => {
        if (!userLocation || !mapReady || isLoading || filteredCooks.length > 0 || centredOnUser.current) return;
        centredOnUser.current = true;
        mapRef.current?.animateToRegion({ ...userLocation, latitudeDelta: 0.06, longitudeDelta: 0.06 }, 450);
    }, [userLocation, mapReady, isLoading, filteredCooks.length]);

    // Map region — center on user if available, otherwise Accra
    const initialRegion = useMemo(() => {
        if (userLocation) {
            return {
                ...userLocation,
                latitudeDelta: 0.06,
                longitudeDelta: 0.06,
            };
        }
        return ACCRA_REGION;
    }, [userLocation]);

    const selectCook = (cook: CookMarker, fly = true) => {
        setSelectedCook(cook);
        snapSheet(true);
        if (fly) {
            mapRef.current?.animateToRegion({
                latitude: cook.latitude,
                longitude: cook.longitude,
                latitudeDelta: 0.02,
                longitudeDelta: 0.02,
            }, 500);
        }
    };

    // Render markers
    const markers = useMemo(() => {
        return filteredCooks.map((cook) => {
            const isSelected = selectedCook?.id === cook.id;
            if (IS_ANDROID) {
                return <AndroidCookPin key={cook.id} cook={cook} isSelected={isSelected} onPress={() => selectCook(cook, false)} />;
            }

            return (
                <Marker
                    key={cook.id}
                    coordinate={{
                        latitude: cook.latitude,
                        longitude: cook.longitude,
                    }}
                    onPress={() => selectCook(cook, false)}
                    style={{ zIndex: isSelected ? 100 : 1 }}
                >
                    <View style={{ alignItems: 'center' }}>
                        {/* Food image circle */}
                        <View style={{
                            width: isSelected ? 62 : 54,
                            height: isSelected ? 62 : 54,
                            borderRadius: 31,
                            borderWidth: isSelected ? 3 : 2.5,
                            borderColor: isSelected ? palette.accent : '#fff',
                            overflow: 'hidden',
                            backgroundColor: '#F3F4F6',
                            shadowColor: '#000',
                            shadowOffset: { width: 0, height: isSelected ? 5 : 2 },
                            shadowOpacity: isSelected ? 0.3 : 0.2,
                            shadowRadius: isSelected ? 8 : 4,
                            elevation: isSelected ? 10 : 5,
                            transform: [{ scale: isSelected ? 1.08 : 1 }],
                        }}>
                            {cook.listings[0]?.image ? (
                                <Image
                                    source={{ uri: (cook.listings[0].image.includes(',') ? cook.listings[0].image.split(',')[0].trim() : cook.listings[0].image) }}
                                    style={{ width: '100%', height: '100%' }}
                                    resizeMode="cover"
                                />
                            ) : (
                                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF1EC' }}>
                                    <ChefHat size={22} color={palette.accent} />
                                </View>
                            )}
                        </View>
                        {/* Price pill */}
                        {cook.listings[0]?.price !== undefined && (
                            <View style={{
                                marginTop: 4,
                                backgroundColor: isSelected ? palette.accent : palette.ink,
                                paddingHorizontal: 8,
                                paddingVertical: 3,
                                borderRadius: 20,
                                shadowColor: '#000',
                                shadowOffset: { width: 0, height: 2 },
                                shadowOpacity: 0.2,
                                shadowRadius: 3,
                                elevation: 3,
                            }}>
                                <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>{formatMoney(cook.listings[0].price, cook.listings[0].currency)}</Text>
                            </View>
                        )}
                    </View>
                </Marker>
            );
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filteredCooks, selectedCook]);

    return (
        <View style={{ flex: 1, backgroundColor: palette.canvas }}>
            {/* MAP LAYER */}
            <MapView
                ref={mapRef}
                style={StyleSheet.absoluteFillObject}
                provider={PROVIDER_DEFAULT}
                // Android only: Google's newer renderer caches marker bitmaps at the wrong size with this
                // react-native-maps version (cropped pins). The legacy renderer redraws them correctly. iOS ignores it.
                googleRenderer={IS_ANDROID ? 'LEGACY' : undefined}
                initialRegion={initialRegion}
                showsUserLocation
                showsMyLocationButton={false}
                onPress={() => setSelectedCook(null)}
                onMapReady={() => setMapReady(true)}
            >
                {markers}
            </MapView>

            {/* HEADER OVERLAY */}
            <View
                style={{
                    paddingTop: insets.top + 12,
                    paddingBottom: 14,
                    position: 'absolute',
                    top: 0,
                    left: 6,
                    right: 6,
                    zIndex: 50,
                }}
            >
                {/* The search area: tap it to change how far from you the map looks */}
                <TouchableOpacity
                    onPress={() => { tapLight(); setAreaOpen(true); }}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel="Change the search area"
                    style={{
                        alignSelf: 'center',
                        backgroundColor: palette.surface,
                        borderRadius: 9999,
                        flexDirection: 'row',
                        alignItems: 'center',
                        paddingHorizontal: 18,
                        height: 48,
                        gap: 8,
                        shadowColor: palette.ink,
                        shadowOffset: { width: 0, height: 6 },
                        shadowOpacity: 0.22,
                        shadowRadius: 16,
                        elevation: 6,
                    }}
                >
                    <MapPin size={18} color={palette.accent} />
                    <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink }}>
                        {areaName === 'you' ? 'Near you' : areaName} · {radiusKm ? `Within ${radiusKm} km` : 'Any distance'}
                    </Text>
                    <ChevronDown size={18} color={palette.accent} />
                </TouchableOpacity>
            </View>

            {/* Search area picker: how far from you to look */}
            <Modal visible={areaOpen} transparent animationType="slide" onRequestClose={() => setAreaOpen(false)}>
                <View style={{ flex: 1, backgroundColor: 'rgba(61, 37, 30, 0.5)', justifyContent: 'flex-end' }}>
                    <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={() => setAreaOpen(false)} accessibilityLabel="Close" />
                    <View style={{ backgroundColor: palette.canvas, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 24, paddingTop: 24, paddingBottom: 32 }}>
                        <Text style={{ fontFamily: fonts.bold, fontSize: 20, color: palette.ink }}>Search area</Text>
                        <Text style={{ ...type.body, color: palette.bodyText, marginTop: 4 }}>
                            {userLocation ? `How far from you in ${areaName === 'you' ? 'your area' : areaName} should the map look?` : 'Turn on location to search by distance from you.'}
                        </Text>
                        <View style={{ height: 1, backgroundColor: 'rgba(194, 83, 39, 0.18)', marginVertical: 14 }} />
                        {([5, 10, 25, 50, null] as (number | null)[]).map((km) => {
                            const active = radiusKm === km;
                            return (
                                <TouchableOpacity
                                    key={String(km)}
                                    onPress={() => { tapSelect(); setRadiusKm(km); setSelectedCook(null); setAreaOpen(false); }}
                                    activeOpacity={0.8}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected: active }}
                                    style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14 }}
                                >
                                    <Text style={{ fontFamily: active ? fonts.bold : fonts.semibold, fontSize: 16, color: palette.ink }}>{km ? `Within ${km} km` : 'Any distance'}</Text>
                                    {active && <Check size={20} color={palette.accent} />}
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                </View>
            </Modal>

            {/* LOADING STATE */}
            {isLoading && (
                <View style={{
                    position: 'absolute', top: '45%', alignSelf: 'center',
                    backgroundColor: palette.surface, paddingHorizontal: 24, paddingVertical: 16, borderRadius: 20,
                    flexDirection: 'row', alignItems: 'center', gap: 12,
                    shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
                    shadowOpacity: 0.22, shadowRadius: 8, elevation: 6,
                    zIndex: 60,
                }}>
                    <ActivityIndicator size="small" color={palette.accent} />
                    <Text style={{ ...type.cardTitleSmall, color: palette.ink }}>Finding hosts...</Text>
                </View>
            )}

            {/* Recenter Button */}
            {userLocation && (
                <View
                    style={{
                        position: 'absolute',
                        right: 22,
                        zIndex: 60,
                        bottom: (sheetExpanded ? EXPANDED_HEIGHT : PEEK_HEIGHT) + 16,
                    }}
                >
                    <TouchableOpacity
                        style={{
                            width: 44,
                            height: 44,
                            borderRadius: 22,
                            backgroundColor: palette.surface,
                            alignItems: 'center',
                            justifyContent: 'center',
                            shadowColor: '#000',
                            shadowOffset: { width: 0, height: 2 },
                            shadowOpacity: 0.22,
                            shadowRadius: 4,
                            elevation: 4,
                        }}
                        onPress={() => {
                            mapRef.current?.animateToRegion({
                                ...userLocation,
                                latitudeDelta: 0.06,
                                longitudeDelta: 0.06,
                            }, 500);
                        }}
                    >
                        <Navigation size={20} color={palette.accent} />
                    </TouchableOpacity>
                </View>
            )}

            {/* BOTTOM SHEET — drag up to browse all cooks like a list, drag down to see the map */}
            {!isLoading && (
                <Animated.View
                    style={{
                        position: 'absolute',
                        left: 6,
                        right: 6,
                        bottom: 0,
                        height: EXPANDED_HEIGHT + 40,
                        backgroundColor: palette.canvas,
                        borderTopLeftRadius: 28,
                        borderTopRightRadius: 28,
                        shadowColor: palette.ink,
                        shadowOffset: { width: 0, height: -6 },
                        shadowOpacity: 0.18,
                        shadowRadius: 20,
                        elevation: 12,
                        zIndex: 55,
                        transform: [{ translateY: sheetY }],
                    }}
                >
                    {/* Drag handle + count — the draggable area */}
                    <View {...panResponder.panHandlers} style={{ paddingTop: 2, paddingBottom: 0 }}>
                        <TouchableOpacity
                            activeOpacity={0.7}
                            onPress={() => selectedCook ? setSelectedCook(null) : snapSheet(!sheetExpanded)}
                            style={{ alignItems: 'center' }}
                        >
                            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: '#E5D9D3', marginBottom: 4 }} />
                            {selectedCook ? (
                                <View style={{ width: '100%', paddingHorizontal: 20, paddingTop: 10, paddingBottom: 8, flexDirection: 'row' }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: 6, paddingRight: 14, paddingVertical: 7, borderRadius: 9999, backgroundColor: 'rgba(194, 83, 39, 0.07)' }}>
                                        <ChevronLeft size={16} color={palette.accent} strokeWidth={2.5} />
                                        <Text style={{ ...type.body, fontFamily: fonts.extrabold, color: palette.ink }}>All gatherings</Text>
                                    </View>
                                </View>
                            ) : filteredCooks.length > 0 ? (
                                <Text style={{ ...type.cardTitleSmall, color: palette.ink }}>
                                    {filteredCooks.length} gathering{filteredCooks.length !== 1 ? 's' : ''} near you
                                </Text>
                            ) : (
                                <Text style={{ ...type.cardTitleSmall, color: palette.ink }}>
                                    No gatherings in this area yet
                                </Text>
                            )}
                        </TouchableOpacity>
                    </View>

                    {/* Selected food — replaces the list until dismissed */}
                    {selectedCook ? (
                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            scrollEnabled={sheetExpanded}
                            contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: insets.bottom + 24 }}
                        >
                            <TouchableOpacity
                                activeOpacity={0.9}
                                onPress={() => {
                                    if (selectedCook.listings.length > 0) router.push(`/listing/${selectedCook.listings[0].id}`);
                                }}
                                disabled={selectedCook.listings.length === 0}
                            >
                                {selectedCook.listings[0]?.image ? (
                                    <Image
                                        source={{ uri: (selectedCook.listings[0].image.includes(',') ? selectedCook.listings[0].image.split(',')[0].trim() : selectedCook.listings[0].image) }}
                                        style={{ width: '100%', height: 200, borderRadius: 20, backgroundColor: '#F2DFD7' }}
                                    />
                                ) : (
                                    <View style={{ width: '100%', height: 200, borderRadius: 20, backgroundColor: '#FFF1EC', alignItems: 'center', justifyContent: 'center' }}>
                                        <ChefHat size={40} color={palette.accent} />
                                    </View>
                                )}

                                <View style={{ marginTop: 14 }}>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                        <Text style={{ ...type.section, color: palette.ink, flex: 1 }} numberOfLines={1}>
                                            {selectedCook.listings[0]?.title || selectedCook.name}
                                        </Text>
                                        {selectedCook.rating && (
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#FFF1EC', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10 }}>
                                                <Star size={13} color={palette.accent} fill={palette.accent} />
                                                <Text style={{ ...type.body, fontFamily: fonts.bold, color: palette.accent }}>{selectedCook.rating}</Text>
                                            </View>
                                        )}
                                    </View>
                                    <Text style={{ ...type.body, color: palette.muted, marginTop: 4 }}>
                                        by {selectedCook.name}
                                    </Text>

                                    {(() => {
                                        const first = selectedCook.listings[0];
                                        const when = parseEventAt(first?.order_deadline);
                                        // Seats left only once 5 or fewer remain (lib/seatsShown)
                                        const seats = showSeatsLeft(first?.portions_available) ? first?.portions_available : null;
                                        if (!when && seats == null) return null;
                                        return (
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 }}>
                                                <CalendarDays size={14} color={palette.accent} />
                                                <Text style={{ ...type.body, fontFamily: fonts.semibold, color: palette.ink, flexShrink: 1 }}>
                                                    {[when ? formatEventHero(when) : null, seats != null ? `${seats} seat${seats === 1 ? '' : 's'} left` : null].filter(Boolean).join(' · ')}
                                                </Text>
                                            </View>
                                        );
                                    })()}

                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10 }}>
                                        {userLocation && (
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                                <Navigation size={13} color={palette.muted} />
                                                <Text style={{ ...type.body, fontFamily: fonts.medium, color: palette.muted }}>
                                                    {getDistance(userLocation.latitude, userLocation.longitude, selectedCook.latitude, selectedCook.longitude)}
                                                </Text>
                                            </View>
                                        )}
                                        <Text style={{ ...type.body, fontFamily: fonts.semibold, color: palette.accent }}>{getPriceRange(selectedCook)}</Text>
                                        <Text style={{ ...type.body, color: palette.muted }}>
                                            {selectedCook.listing_count} dish{selectedCook.listing_count !== 1 ? 'es' : ''}
                                        </Text>
                                    </View>
                                </View>

                                <View
                                    style={{
                                        marginTop: 16,
                                        backgroundColor: palette.accent,
                                        borderRadius: 9999,
                                        height: 52,
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: 6,
                                        opacity: selectedCook.listings.length === 0 ? 0.5 : 1,
                                    }}
                                >
                                    <Text style={{ ...type.card, fontFamily: fonts.bold, color: 'white' }}>View Gathering & Menu</Text>
                                    <ChevronRight size={18} color="white" />
                                </View>
                            </TouchableOpacity>
                        </ScrollView>
                    ) : (
                        /* Scrollable cook cards */
                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            scrollEnabled={sheetExpanded}
                            contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: insets.bottom + 24 }}
                        >
                            {filteredCooks.map((cook) => {
                                return (
                                    <TouchableOpacity
                                        key={cook.id}
                                        activeOpacity={0.85}
                                        onPress={() => selectCook(cook)}
                                        style={{
                                            // iPad: a roomier row (bigger photo, padding, icons); phone sizes unchanged
                                            flexDirection: 'row',
                                            gap: IS_TABLET ? 18 : 14,
                                            padding: IS_TABLET ? 16 : 12,
                                            marginBottom: 12,
                                            borderRadius: IS_TABLET ? 24 : 20,
                                            backgroundColor: palette.surface,
                                            borderWidth: 1.5,
                                            borderColor: '#F2DFD7',
                                        }}
                                    >
                                        {cook.listings[0]?.image ? (
                                            <Image
                                                source={{ uri: (cook.listings[0].image.includes(',') ? cook.listings[0].image.split(',')[0].trim() : cook.listings[0].image) }}
                                                style={{ width: ROW_PHOTO, height: ROW_PHOTO, borderRadius: IS_TABLET ? 20 : 16, backgroundColor: '#F2DFD7' }}
                                            />
                                        ) : (
                                            <View style={{ width: ROW_PHOTO, height: ROW_PHOTO, borderRadius: IS_TABLET ? 20 : 16, backgroundColor: '#FFF1EC', alignItems: 'center', justifyContent: 'center' }}>
                                                <ChefHat size={IS_TABLET ? 38 : 30} color={palette.accent} />
                                            </View>
                                        )}
                                        <View style={{ flex: 1, justifyContent: 'center' }}>
                                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                                <Text style={{ ...type.card, ...(IS_TABLET ? { fontSize: 18, lineHeight: 24 } : null), fontFamily: fonts.bold, color: palette.ink, flex: 1 }} numberOfLines={1}>
                                                    {cook.name}
                                                </Text>
                                                {cook.rating && (
                                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                                                        <Star size={IS_TABLET ? 14 : 12} color={palette.accent} fill={palette.accent} />
                                                        <Text style={{ ...type.meta, ...(IS_TABLET ? ROW_META : null), fontFamily: fonts.semibold, color: palette.ink }}>{cook.rating}</Text>
                                                    </View>
                                                )}
                                            </View>
                                            <Text style={{ ...type.meta, ...(IS_TABLET ? ROW_META : null), fontFamily: fonts.regular, color: palette.muted, marginTop: IS_TABLET ? 4 : 2 }} numberOfLines={1}>
                                                {cook.listings.length > 0 ? cook.listings.map(l => l.title).slice(0, 2).join(', ') : 'New cook — menu coming soon'}
                                            </Text>
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: IS_TABLET ? 10 : 8, marginTop: IS_TABLET ? 8 : 6 }}>
                                                {userLocation && (
                                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                                                        <Navigation size={IS_TABLET ? 13 : 11} color={palette.muted} />
                                                        <Text style={{ ...type.micro, ...(IS_TABLET ? { fontSize: 12.5, lineHeight: 16 } : null), fontFamily: fonts.medium, color: palette.muted }}>
                                                            {getDistance(userLocation.latitude, userLocation.longitude, cook.latitude, cook.longitude)}
                                                        </Text>
                                                    </View>
                                                )}
                                                <Text style={{ ...type.meta, ...(IS_TABLET ? ROW_META : null), fontFamily: fonts.semibold, color: palette.accent }}>{getPriceRange(cook)}</Text>
                                            </View>
                                        </View>
                                        <TouchableOpacity
                                            onPress={() => {
                                                if (cook.listings.length > 0) router.push(`/listing/${cook.listings[0].id}`);
                                            }}
                                            disabled={cook.listings.length === 0}
                                            style={{ alignSelf: 'center' }}
                                            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                        >
                                            <ChevronRight size={IS_TABLET ? 24 : 20} color={palette.accent} />
                                        </TouchableOpacity>
                                    </TouchableOpacity>
                                );
                            })}
                            {filteredCooks.length === 0 && (
                                <View style={{ alignItems: 'center', paddingVertical: 24 }}>
                                    <MapPin size={28} color={palette.accent} />
                                    <Text style={{ ...type.body, fontFamily: fonts.medium, color: palette.muted, marginTop: 8 }}>
                                        Try a different search or category
                                    </Text>
                                </View>
                            )}
                        </ScrollView>
                    )}
                </Animated.View>
            )}
        </View>
    );
}
