import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ActivityIndicator, Alert } from 'react-native';
import { BadgeCheck, Home, Lock, MapPin, Navigation, Search } from 'lucide-react-native';
import MapView, { Marker, PROVIDER_DEFAULT } from 'react-native-maps';
import * as Location from 'expo-location';
import { fullAddress, areaOnly } from '@/lib/fullAddress';
import type { EventPlace } from '@/lib/eventLocation';
import { palette, type, fonts } from '@/constants/theme';

// "Where is this event?" on Create an Event. Two choices:
//  * At my home: the full address locked on the host's approved application. Nothing to type, nothing to change.
//  * Somewhere else: the host searches the full address (or uses where they are now), sees the pin and the full address
//    read from it, and confirms. Only a confirmed place counts.
// Once guests have booked (locked), the place can't change.

const label = { ...type.micro, color: palette.accent, letterSpacing: 0.8, textTransform: 'uppercase' as const, marginBottom: 6 };
const input = { fontFamily: fonts.regular, fontSize: 14, color: palette.ink, backgroundColor: palette.surface, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.25)', paddingHorizontal: 14, paddingVertical: 12, minHeight: 48 };

type Props = {
    value: EventPlace | null;
    onChange: (place: EventPlace | null) => void;
    /** the host's locked home; undefined while loading, null when there isn't one */
    home: EventPlace | null | undefined;
    locked: boolean;
    exampleArea: string;
};

function MapPreview({ latitude, longitude }: { latitude: number; longitude: number }) {
    return (
        <View pointerEvents="none" style={{ height: 150, borderRadius: 14, overflow: 'hidden', marginTop: 10, backgroundColor: palette.canvas }}>
            <MapView
                key={`${latitude},${longitude}`}
                provider={PROVIDER_DEFAULT}
                style={{ flex: 1 }}
                initialRegion={{ latitude, longitude, latitudeDelta: 0.005, longitudeDelta: 0.005 }}
                scrollEnabled={false}
                zoomEnabled={false}
                rotateEnabled={false}
                pitchEnabled={false}
            >
                <Marker coordinate={{ latitude, longitude }} pinColor={palette.accent} />
            </MapView>
        </View>
    );
}

export default function EventLocationPicker({ value, onChange, home, locked, exampleArea }: Props) {
    // "At my home" is the default even with no home on file: the host then locks it in with their location or a search
    const [choice, setChoice] = useState<'home' | 'other'>(value?.method ?? 'home');
    const [query, setQuery] = useState('');
    const [finding, setFinding] = useState(false);
    // A place found but not yet confirmed
    const [found, setFound] = useState<Omit<EventPlace, 'method'> | null>(null);

    // A new event starts at the host's home, once it has loaded (only once: after that the host's own choice stands)
    const defaulted = useRef(false);
    useEffect(() => {
        if (value) {
            setChoice(value.method);
            defaulted.current = true;
            return;
        }
        if (!defaulted.current && home && !locked) {
            defaulted.current = true;
            setChoice('home');
            onChange(home);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [home, value?.method]);

    const pickHome = () => {
        if (locked) return;
        setChoice('home');
        setFound(null);
        setQuery('');
        // With a home on file it is used straight away; without one, the host finds it below
        onChange(home ?? (value?.method === 'home' ? value : null));
    };

    const pickOther = () => {
        if (locked) return;
        setChoice('other');
        setFound(null);
        setQuery('');
        // Somewhere else needs a confirmed place: the home one no longer counts
        if (value?.method === 'home') onChange(null);
    };

    const describe = async (latitude: number, longitude: number, typed?: string) => {
        const [geo] = await Location.reverseGeocodeAsync({ latitude, longitude });
        const full = geo ? fullAddress(geo, typed) : (typed || '').trim();
        const area = (geo && areaOnly(geo)) || full;
        return { full: full || `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`, area, latitude, longitude };
    };

    const search = async () => {
        const text = query.trim();
        if (!text) {
            Alert.alert('Add the address', `Type the full address, e.g. house number, street and town (${exampleArea}).`);
            return;
        }
        setFinding(true);
        try {
            const [hit] = await Location.geocodeAsync(text);
            if (!hit) {
                Alert.alert("Couldn't find that address", 'Check the spelling, or add the town and postcode.');
                return;
            }
            setFound(await describe(hit.latitude, hit.longitude, text));
        } catch {
            Alert.alert("Couldn't find that address", 'Check your connection and try again.');
        } finally {
            setFinding(false);
        }
    };

    const useHere = async () => {
        setFinding(true);
        try {
            const { status } = await Location.requestForegroundPermissionsAsync();
            if (status !== 'granted') {
                Alert.alert('Location is off', 'Allow location access, or type the address instead.');
                return;
            }
            const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
            setFound(await describe(pos.coords.latitude, pos.coords.longitude));
        } catch {
            Alert.alert('Could not get your location', 'Please type the address instead.');
        } finally {
            setFinding(false);
        }
    };

    const confirm = () => {
        if (!found) return;
        // A home found here is the host's own word, not the address the team checked: verified stays false
        onChange({ method: choice, ...found, ...(choice === 'home' ? { verified: false } : {}) });
        setFound(null);
        setQuery('');
    };

    const option = (id: 'home' | 'other', title: string, sub: string, Icon: typeof Home, disabled: boolean, onPress: () => void) => {
        const selected = choice === id;
        return (
            <TouchableOpacity
                onPress={onPress}
                disabled={disabled}
                activeOpacity={0.85}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, borderWidth: selected ? 1.5 : 1, borderColor: selected ? palette.accent : 'rgba(194, 83, 39,0.25)', backgroundColor: selected ? '#FFF1EC' : palette.surface, opacity: disabled && !selected ? 0.5 : 1 }}
            >
                <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: selected ? palette.accent : palette.skeleton, alignItems: 'center', justifyContent: 'center' }}>
                    {selected ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: palette.accent }} /> : null}
                </View>
                <Icon size={18} color={palette.accent} />
                <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: palette.ink }}>{title}</Text>
                    <Text style={{ ...type.meta, color: palette.muted, marginTop: 2 }}>{sub}</Text>
                </View>
            </TouchableOpacity>
        );
    };

    // Locked in / "is this the right place?" / search. For home, using the phone's location comes first: they're
    // usually at home when posting. For a venue, searching comes first.
    const renderFinder = (target: 'home' | 'other', loadingHome: boolean) => {
        if (loadingHome) return <ActivityIndicator color={palette.accent} />;
        const confirmed = value?.method === target ? value : null;
        if (confirmed && !found) {
            return (
                <>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                        <Lock size={13} color="#006A3C" />
                        <Text style={{ ...type.micro, color: '#006A3C' }}>{target === 'home' ? 'HOME LOCKED IN' : 'ADDRESS LOCKED IN'}</Text>
                    </View>
                    <Text style={{ ...type.body, fontFamily: fonts.semibold, color: palette.ink }}>{confirmed.full}</Text>
                    <MapPreview latitude={confirmed.latitude} longitude={confirmed.longitude} />
                    {!locked && (
                        <TouchableOpacity onPress={() => onChange(null)} accessibilityRole="button" style={{ alignSelf: 'flex-start', marginTop: 10 }}>
                            <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: palette.accent, textDecorationLine: 'underline' }}>Use a different address</Text>
                        </TouchableOpacity>
                    )}
                </>
            );
        }
        if (found) {
            return (
                <>
                    <Text style={{ ...type.meta, color: palette.muted, marginBottom: 4 }}>Is this the right place?</Text>
                    <Text style={{ ...type.body, fontFamily: fonts.semibold, color: palette.ink }}>{found.full}</Text>
                    <MapPreview latitude={found.latitude} longitude={found.longitude} />
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                        <TouchableOpacity onPress={confirm} accessibilityRole="button" style={{ flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: 'center', backgroundColor: palette.accent }}>
                            <Text style={{ ...type.body, fontFamily: fonts.bold, color: 'white' }}>Yes, that's it</Text>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => setFound(null)} accessibilityRole="button" style={{ paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: palette.accent, alignItems: 'center' }}>
                            <Text style={{ ...type.body, fontFamily: fonts.semibold, color: palette.accent }}>Try again</Text>
                        </TouchableOpacity>
                    </View>
                </>
            );
        }
        const useLocationButton = (
            <TouchableOpacity
                onPress={useHere}
                disabled={finding}
                accessibilityRole="button"
                style={target === 'home'
                    ? { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 13, borderRadius: 12, backgroundColor: palette.accent, marginBottom: 10 }
                    : { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, alignSelf: 'flex-start' }}
            >
                {finding && target === 'home' ? <ActivityIndicator size="small" color="white" /> : <Navigation size={target === 'home' ? 16 : 14} color={target === 'home' ? 'white' : palette.accent} />}
                <Text style={target === 'home' ? { ...type.body, fontFamily: fonts.bold, color: 'white' } : { ...type.meta, fontFamily: fonts.semibold, color: palette.accent }}>
                    {target === 'home' ? "I'm at home now: use my location" : "I'm at the venue now: use where I am"}
                </Text>
            </TouchableOpacity>
        );
        return (
            <>
                {target === 'home' && (
                    <Text style={{ ...type.meta, color: palette.bodyText, marginBottom: 10 }}>
                        We don't have your home address yet. Lock it in once and it's ready for your next events.
                    </Text>
                )}
                {target === 'home' && useLocationButton}
                {target === 'home' && <Text style={{ ...type.meta, color: palette.muted, marginBottom: 8 }}>Or search for it:</Text>}
                <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TextInput
                        placeholder="House number, street, town"
                        placeholderTextColor={palette.muted}
                        style={{ ...input, flex: 1 }}
                        value={query}
                        onChangeText={setQuery}
                        returnKeyType="search"
                        onSubmitEditing={search}
                        editable={!finding}
                    />
                    <TouchableOpacity onPress={search} disabled={finding} accessibilityRole="button" accessibilityLabel="Find this address" style={{ width: 48, borderRadius: 12, backgroundColor: target === 'home' ? palette.surface : palette.accent, borderWidth: target === 'home' ? 1 : 0, borderColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}>
                        {finding && target === 'other' ? <ActivityIndicator size="small" color="white" /> : <Search size={20} color={target === 'home' ? palette.accent : 'white'} />}
                    </TouchableOpacity>
                </View>
                {target === 'other' && useLocationButton}
            </>
        );
    };

    return (
        <View>
            <Text style={label}>Where is this event?</Text>
            <View style={{ gap: 8 }}>
                {option('home', 'At my home', home?.verified ? 'The address you applied with' : home ? 'Your home from your last event' : home === undefined ? 'Loading your address…' : 'Lock in your home address', Home, locked, pickHome)}

                {choice === 'home' && (
                    <View style={{ padding: 12, borderRadius: 14, backgroundColor: palette.canvas }}>
                        {home && !found ? (
                            <>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                    {home.verified ? <BadgeCheck size={14} color="#006A3C" /> : <Lock size={13} color="#006A3C" />}
                                    <Text style={{ ...type.micro, color: '#006A3C' }}>{home.verified ? 'VERIFIED HOME' : 'YOUR HOME'}</Text>
                                </View>
                                <Text style={{ ...type.body, fontFamily: fonts.semibold, color: palette.ink }}>{home.full}</Text>
                                <MapPreview latitude={home.latitude} longitude={home.longitude} />
                            </>
                        ) : (
                            renderFinder('home', home === undefined)
                        )}
                    </View>
                )}

                {option('other', 'Somewhere else', 'Search the full address of the venue', MapPin, locked, pickOther)}

                {choice === 'other' && (
                    <View style={{ padding: 12, borderRadius: 14, backgroundColor: palette.canvas }}>
                        {renderFinder('other', false)}
                    </View>
                )}
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 10 }}>
                <Lock size={13} color={palette.muted} style={{ marginTop: 2 }} />
                <Text style={{ ...type.meta, color: palette.muted, flex: 1 }}>
                    {locked
                        ? "Guests have booked this address, so it can't be changed. Cancel the event if the venue changes."
                        : 'Guests only see the area until their seat is confirmed. Then they get the full address.'}
                </Text>
            </View>
        </View>
    );
}
