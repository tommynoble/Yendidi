import React from 'react';
import { View, Text } from 'react-native';
import { ArrowRight, Lightbulb } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { Pop } from '@/components/StepFlow';
import { Image } from '@/components/AppImage';
import StoolIcon from '@/components/StoolIcon';
import { palette, fonts, type } from '@/constants/theme';

// The Profile card a host sees when their application wasn't approved yet. Kind, not alarming: it says what to update
// (the reason the reviewer wrote) and opens the application with their earlier answers already filled in.

export default function HostApplicationNotYetCard({ firstName, kitchenName, kitchenImageUrl, reason }: {
    firstName?: string | null;
    kitchenName?: string | null;
    kitchenImageUrl?: string | null;
    reason?: string | null;
}) {
    const router = useRouter();
    return (
        <View style={{ marginHorizontal: 24, marginBottom: 24, backgroundColor: palette.card, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.22)', padding: 18, shadowColor: palette.ink, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.1, shadowRadius: 10, elevation: 3 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <View style={{ width: 56, height: 56, borderRadius: 16, overflow: 'hidden', backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.2)' }}>
                    {kitchenImageUrl ? (
                        <Image source={{ uri: kitchenImageUrl }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                    ) : (
                        <StoolIcon size={26} color={palette.accent} strokeWidth={1.6} />
                    )}
                </View>
                <View style={{ flex: 1 }}>
                    <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink }}>
                        {firstName ? `Almost there, ${firstName}` : 'Almost there'}
                    </Text>
                    <Text style={{ ...type.meta, color: palette.muted, marginTop: 3 }}>
                        {kitchenName ? `${kitchenName} needs a small update before we can approve it.` : 'Your kitchen needs a small update before we can approve it.'}
                    </Text>
                </View>
            </View>

            {/* What the reviewer asked for */}
            <View style={{ flexDirection: 'row', gap: 12, marginTop: 16, padding: 14, borderRadius: 16, backgroundColor: palette.surface }}>
                <Lightbulb size={20} color={palette.accent} style={{ marginTop: 1 }} />
                <View style={{ flex: 1 }}>
                    <Text style={{ ...type.micro, color: palette.muted, letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: 4 }}>What to update</Text>
                    <Text style={{ ...type.body, color: palette.ink }}>
                        {reason || 'Have another look at your answers and photos, then send your application again.'}
                    </Text>
                </View>
            </View>

            <Text style={{ ...type.meta, color: palette.muted, marginTop: 12 }}>
                We've kept your answers, so you only need to change what's asked.
            </Text>

            <Pop
                onPress={() => router.push('/onboarding/apply-to-cook')}
                accessibilityRole="button"
                accessibilityLabel="Update my application"
                style={{ marginTop: 14, height: 52, borderRadius: 9999, backgroundColor: palette.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}
            >
                <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: '#FFFFFF' }}>Update my application</Text>
                <ArrowRight size={18} color="#FFFFFF" />
            </Pop>
        </View>
    );
}
