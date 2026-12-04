import React, { useEffect } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { supabase } from '@/lib/supabase';
import { getLocalUser } from '@/lib/currentUser';
import { registerForPushNotificationsAsync } from '@/lib/notifications';
import { markPermissionsPrimed } from '@/lib/permissionsOnboarding';
import { palette } from '@/constants/theme';

// No pre-screen: the first time a guest gets here, the system's own Location and Notifications pop-ups appear one after
// the other over a blank page, then the guest lands on the map. Saying no is fine, we just move on.
export default function PermissionsOnboardingScreen() {
    const router = useRouter();

    useEffect(() => {
        let cancelled = false;

        const run = async () => {
            try {
                const { status } = await Location.requestForegroundPermissionsAsync();
                if (status === 'granted') {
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
