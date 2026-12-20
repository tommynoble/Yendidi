import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CheckCircle2, Clock, XCircle } from 'lucide-react-native';
import { supabase } from '@/lib/supabase';
import { useAppStore } from '@/lib/store';
import { palette, fonts } from '@/constants/theme';
import { checkinCopy, type CheckinResult } from '@/lib/checkin';
import { tapSuccess, tapWarning } from '@/lib/haptics';

// Opened by scanning a guest's pass with the phone's camera (yendidii://checkin/<booking id>). Checks the booking in
// straight away and shows the result big enough to read at a busy door. See lib/checkin.ts.
const TONE = {
    good: { color: '#007A33', Icon: CheckCircle2 },
    warn: { color: palette.accent, Icon: Clock },
    bad: { color: '#B3261E', Icon: XCircle },
} as const;

export default function CheckIn() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const [result, setResult] = useState<CheckinResult | null>(null);

    const run = useCallback(async () => {
        setResult(null);
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) { setResult({ status: 'not_signed_in' }); return; }
        const { data, error } = await supabase.rpc('check_in_guest', { p_order_id: String(id) });
        const r: CheckinResult = !error && data?.status ? data : { status: 'not_found' };
        setResult(r);
        if (r.status === 'checked_in') tapSuccess(); else tapWarning();
    }, [id]);

    useEffect(() => { run(); }, [run]);

    const done = () => {
        if (result?.status === 'not_signed_in') { router.replace('/login'); return; }
        useAppStore.getState().setCookMode(true);
        router.replace('/(tabs)/orders');
    };

    if (!result) {
        return (
            <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas, alignItems: 'center', justifyContent: 'center' }}>
                <ActivityIndicator size="large" color={palette.accent} />
                <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: palette.ink, marginTop: 14 }}>Checking the pass…</Text>
            </SafeAreaView>
        );
    }

    const copy = checkinCopy(result);
    const { color, Icon } = TONE[copy.tone];

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }}>
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 }}>
                <View style={{ width: 132, height: 132, borderRadius: 66, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: color }}>
                    <Icon size={72} color={color} strokeWidth={2.2} />
                </View>
                <Text accessibilityRole="header" style={{ fontFamily: fonts.extrabold, fontSize: 30, lineHeight: 36, color, textAlign: 'center', marginTop: 24 }}>{copy.title}</Text>
                <Text style={{ fontFamily: fonts.semibold, fontSize: 18, lineHeight: 26, color: palette.ink, textAlign: 'center', marginTop: 10 }}>{copy.body}</Text>
            </View>
            <View style={{ paddingHorizontal: 20, paddingBottom: 16, gap: 10 }}>
                <TouchableOpacity onPress={done} activeOpacity={0.85} accessibilityRole="button" style={{ backgroundColor: palette.accent, borderRadius: 9999, paddingVertical: 16, alignItems: 'center' }}>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 17, color: palette.surface }}>{result.status === 'not_signed_in' ? 'Sign in' : 'Done'}</Text>
                </TouchableOpacity>
                {copy.tone !== 'good' && result.status !== 'not_signed_in' && (
                    <TouchableOpacity onPress={run} activeOpacity={0.85} accessibilityRole="button" style={{ borderRadius: 9999, paddingVertical: 14, alignItems: 'center', borderWidth: 2, borderColor: palette.accent }}>
                        <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: palette.accent }}>Try again</Text>
                    </TouchableOpacity>
                )}
            </View>
        </SafeAreaView>
    );
}
