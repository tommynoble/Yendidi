import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { palette, fonts } from '@/constants/theme';
import { canScanPasses } from '@/lib/checkinClient';

// Host door scanner. The camera code is only loaded on builds that have the camera module; on any other build this
// screen says to update instead of crashing (the Scan button is hidden there too, see app/(tabs)/orders.tsx).
export default function Scan() {
    const router = useRouter();
    const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/orders'));

    if (canScanPasses) {
        const PassScanner = require('@/components/PassScanner').default as typeof import('@/components/PassScanner').default;
        return <PassScanner onClose={close} />;
    }

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 }}>
            <Text style={{ fontFamily: fonts.extrabold, fontSize: 22, lineHeight: 28, color: palette.ink, textAlign: 'center' }}>Update YenDidii to scan passes</Text>
            <Text style={{ fontFamily: fonts.semibold, fontSize: 16, lineHeight: 23, color: palette.ink, textAlign: 'center', marginTop: 10 }}>
                Get the latest version from the App Store. Until then, check guests in with the Check in button in Bookings.
            </Text>
            <View style={{ alignSelf: 'stretch', marginTop: 24 }}>
                <TouchableOpacity onPress={close} activeOpacity={0.85} accessibilityRole="button" style={{ backgroundColor: palette.accent, borderRadius: 9999, paddingVertical: 16, alignItems: 'center' }}>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 17, color: palette.surface }}>Back to Bookings</Text>
                </TouchableOpacity>
            </View>
        </SafeAreaView>
    );
}
