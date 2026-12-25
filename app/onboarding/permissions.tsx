import React, { useEffect } from 'react';
import { View, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { supabase } from '@/lib/supabase';
import { getLocalUser } from '@/lib/currentUser';
import { registerForPushNotificationsAsync } from '@/lib/notifications';
import { markPermissionsPrimed } from '@/lib/permissionsOnboarding';
import { palette } from '@/constants/theme';

// The guest's country, from the same location fix. Only for people who never applied to host: a host's country comes
// from their kitchen address and decides their events' currency, so a trip abroad (or a reinstall) must never change it.
async function saveGuestCountry(userId: string, geo?: Location.LocationGeocodedAddress) {
    const code = geo?.isoCountryCode?.toUpperCase();
    if (!code || !/^[A-Z]{2}$/.test(code)) return;
    await supabase.from('profiles').update({ country_code: code }).eq('id', userId).is('cook_application_status', null);
}

// Android-only background version of the location save below. Every failure is swallowed: location is a
// nice-to-have and must never block or crash onboarding.
async function saveLocationInBackground() {
    try {
        const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        const [geo] = await Location.reverseGeocodeAsync({ latitude: loc.coords.latitude, longitude: loc.coords.longitude });
        const user = await getLocalUser();
        if (!user) return;
        const parts = [geo?.district || geo?.subregion, geo?.city || geo?.region].filter(Boolean);
        await supabase.from('profiles').update({
            latitude: loc.coords.latitude,
            longitude: loc.coords.longitude,
            location: parts.join(', ') || undefined,
        }).eq('id', user.id);
        await saveGuestCountry(user.id, geo);
    } catch {
        // No fix, geocoder unavailable (e.g. emulator) or offline: skip quietly.
    }
}

// No pre-screen: the first time a guest gets here, the system's own Location and Notifications pop-ups appear one after
// the other over a blank page, then the guest lands on the map. Saying no is fine, we just move on.
export default function PermissionsOnboardingScreen() {
    const router = useRouter();

    useEffect(() => {
        let cancelled = false;

        const run = async () => {
            try {
                const { status } = await Location.requestForegroundPermissionsAsync();
                if (status === 'granted' && Platform.OS === 'android') {
                    // Android only: a fresh GPS fix can take 10-30s there (indoors, no recent fix), which held guests on
                    // this blank page. Save it in the background instead. iOS keeps the original awaited flow below.
                    saveLocationInBackground();
                } else if (status === 'granted') {
                    const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
                    const [geo] = await Location.reverseGeocodeAsync({ latitude: loc.coords.latitude, longitude: loc.coords.longitude });
                    const user = await getLocalUser();
                    if (user) {
                        const parts = [geo?.district || geo?.subregion, geo?.city || geo?.region].filter(Boolean);
                        await supabase.from('profiles').update({
                            latitude: loc.coords.latitude,
                            longitude: loc.coords.longitude,
                            location: parts.join(', ') || undefined,
                        }).eq('id', user.id);
                        await saveGuestCountry(user.id, geo);
                    }
                }
            } catch {
                // Prompt dismissed or location unavailable (e.g. simulator): carry on.
            }

            try {
                await registerForPushNotificationsAsync();
            } catch {
                // Same: not granting notifications must never block the app.
            }

            await markPermissionsPrimed();
            if (!cancelled) router.replace('/(tabs)/explore/map');
        };

        run();
        return () => { cancelled = true; };
    }, []);

    return <View style={{ flex: 1, backgroundColor: palette.canvas }} />;
}
