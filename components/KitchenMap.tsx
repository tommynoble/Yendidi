import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, Animated, Easing } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { Lock, X, Layers } from 'lucide-react-native';
import MapView, { Marker, Circle, PROVIDER_DEFAULT } from 'react-native-maps';
import * as Location from 'expo-location';
import SectionHeader from '@/components/SectionHeader';
import StoolIcon from '@/components/StoolIcon';
import { supabase } from '@/lib/supabase';
import { useCurrentUserId } from '@/lib/useCurrentUserId';
import { fuzzPoint, loadEventSpot } from '@/lib/eventLocation';
import { palette, type, fonts, cardShadow } from '@/constants/theme';

// Same statuses as a confirmed seat everywhere else (listing_guests, landmark access).
const CONFIRMED_STATUSES = ['Accepted', 'Cooking', 'Ready', 'Completed'];
const AREA_RADIUS_M = 500;

// Moves the point a fixed 150 to 350 m in a direction picked from the listing id, so the shaded circle never sits on the
// real door: the same listing always gets the same shift (no "average the circles" trick), and the kitchen stays inside it.
const approximate = fuzzPoint;

// The kitchen on a small map, under When/Where on the event page.
// Exact pin only for the host and guests with a confirmed seat. Everyone else sees a shaded area, like Airbnb, whatever the
// host's landmark setting: the landmark is a hint, coordinates are the front door.
// The area name under the heading, e.g. "Accra Metropolitan Area, Greater Accra". Looked up from the shaded-area point, so it
// only ever names the district, never the street.
function areaName(geo: Location.LocationGeocodedAddress | undefined): string | null {
    if (!geo) return null;
    const district = (geo.subregion || '').trim();
    const region = (geo.region || '').trim();
    if (district) {
        const named = /(metropolitan|municipal|district)$/i.test(district) ? `${district} Area` : district;
        return region && region !== district ? `${named}, ${region}` : named;
    }
    const city = (geo.city || '').trim();
    if (city) return region && region !== city ? `${city}, ${region}` : city;
    return region || null;
}

// The seat on the exact spot, with radar rings pulsing out from it (two rings, half a beat apart, fading as they grow).
const RADAR_SIZE = 110;
function RadarSeat() {
    const pulse = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 2200, easing: Easing.out(Easing.quad), useNativeDriver: true }));
        loop.start();
        return () => loop.stop();
    }, [pulse]);
    const ring = (offset: number) => {
        // each ring runs the same 0..1 cycle, shifted by `offset`
        const t = Animated.modulo(Animated.add(pulse, offset), 1);
        return (
            <Animated.View
                key={offset}
                pointerEvents="none"
                style={{
                    position: 'absolute', width: RADAR_SIZE, height: RADAR_SIZE, borderRadius: RADAR_SIZE / 2,
                    backgroundColor: 'rgba(194, 83, 39,0.18)', borderWidth: 1.5, borderColor: 'rgba(194, 83, 39,0.6)',
                    opacity: t.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.9, 0.25, 0] }),
                    transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }],
                }}
            />
        );
    };
    return (
        <View style={{ width: RADAR_SIZE, height: RADAR_SIZE, alignItems: 'center', justifyContent: 'center' }}>
            {ring(0)}
            {ring(0.5)}
            {/* The seat from the bottom navbar (the Ashanti stool) marks your seat at the table */}
            <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center', shadowColor: palette.ink, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.25, shadowRadius: 4 }}>
                <StoolIcon size={22} color="white" strokeWidth={1.9} />
            </View>
        </View>
    );
}

export default function KitchenMap({ hostId, listingId, latitude, longitude, publicPointMoved = false, distanceLabel, fallbackArea }: {
    hostId: string;
    listingId: string;
    latitude: number;
    longitude: number;
    /** true for events posted with the home / somewhere-else choice: the listing's point is already moved, and the exact
     *  spot is in listing_locations (readable only by the host, booked guests and admins) */
    publicPointMoved?: boolean;
    distanceLabel?: string | null;
    /** shown under the heading if the area can't be looked up (e.g. the listing's location text) */
    fallbackArea?: string | null;
}) {
    const me = useCurrentUserId();
    const { data: exact = false } = useQuery({
        queryKey: ['kitchen-map-exact', hostId, me],
        enabled: !!me,
        staleTime: 5 * 60 * 1000,
        refetchOnWindowFocus: false,
        queryFn: async () => {
            if (me === hostId) return true;
            const { count } = await supabase
                .from('orders')
                .select('id', { count: 'exact', head: true })
                .eq('user_id', me as string)
                .eq('cook_id', hostId)
                .in('status', CONFIRMED_STATUSES);
            return (count || 0) > 0;
        },
    });

    // The exact spot, for people allowed to see it. Newer events keep it privately; older ones have it on the listing.
    const { data: privateSpot } = useQuery({
        queryKey: ['event-exact-spot', listingId, me],
        enabled: !!me && exact && publicPointMoved,
        staleTime: 5 * 60 * 1000,
        queryFn: () => loadEventSpot(listingId),
    });
    const exactPoint = publicPointMoved ? (privateSpot ? { latitude: privateSpot.latitude, longitude: privateSpot.longitude } : null) : { latitude, longitude };
    const showExact = exact && !!exactPoint;
    // Before booking: the shaded area. A newer event's public point is already moved, so it isn't moved twice.
    const areaPoint = useMemo(
        () => (publicPointMoved ? { latitude, longitude } : approximate(latitude, longitude, listingId)),
        [publicPointMoved, latitude, longitude, listingId],
    );
    const center = showExact && exactPoint ? exactPoint : areaPoint;
    const delta = showExact ? 0.006 : 0.02;

    // One lookup per area, kept for the session: the district barely changes within ~100 m
    const { data: area } = useQuery({
        queryKey: ['kitchen-area', areaPoint.latitude.toFixed(3), areaPoint.longitude.toFixed(3)],
        staleTime: Infinity,
        refetchOnWindowFocus: false,
        retry: false,
        queryFn: async () => {
            try {
                const [geo] = await Location.reverseGeocodeAsync(areaPoint);
                return areaName(geo);
            } catch {
                return null;
            }
        },
    });

    // Tap the small map to open it full screen (it can be moved and zoomed there); the X closes it.
    const [fullOpen, setFullOpen] = useState(false);
    // The stack button under the X flips the big map to satellite, with road and place names kept on top
    const [satellite, setSatellite] = useState(false);
    const insets = useSafeAreaInsets();

    // What's drawn on both maps: the shaded area before booking, the seat icon on the exact spot after
    const layers = showExact ? (
        <Marker coordinate={center} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges>
            <RadarSeat />
        </Marker>
    ) : (
        <Circle center={center} radius={AREA_RADIUS_M} fillColor="rgba(194, 83, 39,0.16)" strokeColor="rgba(194, 83, 39,0.55)" strokeWidth={1.5} />
    );

    return (
        <View>
        <SectionHeader inset={false} title="Where You'll Be" subtitle={area || fallbackArea || undefined} extraBottom={12} />
        {/* the shadow sits on an outer box: the card itself clips the map to its rounded corners, which would hide it */}
        <View style={{ ...cardShadow, backgroundColor: palette.card, borderRadius: 16 }}>
        <View style={{ backgroundColor: palette.card, borderRadius: 16, overflow: 'hidden' }}>
            {/* A still picture of the map (scrolling it inside the page would fight the page's own scroll); tap opens it big */}
            <TouchableOpacity onPress={() => setFullOpen(true)} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel="Open the map">
                <View pointerEvents="none" style={{ height: 180 }}>
                    <MapView
                        key={showExact ? 'exact' : 'area'}
                        provider={PROVIDER_DEFAULT}
                        style={{ flex: 1 }}
                        initialRegion={{ ...center, latitudeDelta: delta, longitudeDelta: delta }}
                        scrollEnabled={false}
                        zoomEnabled={false}
                        rotateEnabled={false}
                        pitchEnabled={false}
                        toolbarEnabled={false}
                        showsPointsOfInterest={false}
                    >
                        {layers}
                    </MapView>
                </View>
            </TouchableOpacity>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12 }}>
                {showExact ? (
                    <View style={{ flex: 1 }}>
                        <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: palette.ink }}>
                            {distanceLabel ? `The kitchen · ${distanceLabel}` : 'The kitchen'}
                        </Text>
                        {/* booked guests (and the host) see the full address */}
                        {privateSpot?.full ? <Text style={{ ...type.meta, color: palette.bodyText, marginTop: 2 }}>{privateSpot.full}</Text> : null}
                    </View>
                ) : (
                    <>
                        <Lock size={14} color={palette.accent} />
                        <Text style={{ ...type.meta, color: palette.bodyText, flex: 1 }}>
                            <Text style={{ fontFamily: fonts.semibold, color: palette.ink }}>{distanceLabel ? `About ${distanceLabel}. ` : ''}</Text>
                            The exact spot is shared once your seat is confirmed.
                        </Text>
                    </>
                )}
            </View>
        </View>
        </View>

        {/* The full-screen map, inside the app */}
        <Modal visible={fullOpen} animationType="slide" onRequestClose={() => setFullOpen(false)} onDismiss={() => setSatellite(false)}>
            <View style={{ flex: 1, backgroundColor: palette.canvas }}>
                <MapView
                    provider={PROVIDER_DEFAULT}
                    style={{ flex: 1 }}
                    mapType={satellite ? 'hybrid' : 'standard'}
                    showsPointsOfInterest
                    initialRegion={{ ...center, latitudeDelta: delta, longitudeDelta: delta }}
                    rotateEnabled={false}
                    pitchEnabled={false}
                    toolbarEnabled={false}
                >
                    {layers}
                </MapView>
                <TouchableOpacity
                    onPress={() => setFullOpen(false)}
                    accessibilityRole="button"
                    accessibilityLabel="Close the map"
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    style={{ position: 'absolute', top: insets.top + 10, left: 16, width: 42, height: 42, borderRadius: 21, backgroundColor: palette.card, alignItems: 'center', justifyContent: 'center', shadowColor: palette.ink, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 4 }}
                >
                    <X size={22} color={palette.ink} />
                </TouchableOpacity>
                <TouchableOpacity
                    onPress={() => setSatellite((v) => !v)}
                    accessibilityRole="button"
                    accessibilityLabel={satellite ? 'Show the map view' : 'Show the satellite view'}
                    accessibilityState={{ selected: satellite }}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    style={{ position: 'absolute', top: insets.top + 62, left: 16, width: 42, height: 42, borderRadius: 21, backgroundColor: satellite ? palette.accent : palette.card, alignItems: 'center', justifyContent: 'center', shadowColor: palette.ink, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 4 }}
                >
                    <Layers size={20} color={satellite ? 'white' : palette.ink} />
                </TouchableOpacity>
            </View>
        </Modal>
        </View>
    );
}
