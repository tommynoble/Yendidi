import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CheckCircle2, Clock, XCircle } from 'lucide-react-native';
import { supabase } from '@/lib/supabase';
import { useAppStore } from '@/lib/store';
import { palette, fonts } from '@/constants/theme';
import { checkinCopy, type CheckinResult } from '@/lib/checkin';
import { checkInBooking } from '@/lib/checkinClient';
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
    // Only the newest scan's answer is shown, if two arrive out of order.
    const latest = useRef(0);

    const run = useCallback(async (allowEarly = false) => {
        const ticket = ++latest.current;
        setResult(null);
        let r: CheckinResult;
        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) {
                r = { status: 'not_signed_in' };
            } else {
                r = await checkInBooking(String(id), 'deep_link', allowEarly);
                // A guest who scanned their own pass: they can read their own booking, another host can't.
                if (r.status === 'not_your_event') {
                    const { data: mine } = await supabase.from('orders').select('user_id').eq('id', String(id)).maybeSingle();
                    if (mine?.user_id === session.user.id) r = { status: 'own_pass' };
                }
            }
        } catch {
            r = { status: 'connection_error' };
        }
        if (ticket !== latest.current) return;
        setResult(r);
        if (r.status === 'checked_in') tapSuccess(); else tapWarning();
    }, [id]);

    useEffect(() => { run(); }, [run]);

    // The same pass scanned again while this screen is still open (say, a friend showing a screenshot of it) opens the same
    // link, which doesn't remount the screen. Check it again, so the host sees "Already checked in".
    useEffect(() => {
        const sub = Linking.addEventListener('url', ({ url }) => {
            if (url.includes(`checkin/${id}`)) run();
        });
        return () => sub.remove();
    }, [id, run]);

    const done = () => {
        if (result?.status === 'not_signed_in') { router.replace('/login'); return; }
        if (result?.status === 'own_pass') { router.replace(`/order/${id}`); return; }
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
                    <Text style={{ fontFamily: fonts.bold, fontSize: 17, color: palette.surface }}>{result.status === 'not_signed_in' ? 'Sign in' : result.status === 'own_pass' ? 'Back to my pass' : 'Done'}</Text>
                </TouchableOpacity>
                {result.status === 'too_early' && (
                    <TouchableOpacity onPress={() => run(true)} activeOpacity={0.85} accessibilityRole="button" style={{ borderRadius: 9999, paddingVertical: 14, alignItems: 'center', borderWidth: 2, borderColor: palette.accent }}>
                        <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: palette.accent }}>Check in anyway</Text>
                    </TouchableOpacity>
                )}
                {(result.status === 'connection_error' || result.status === 'not_confirmed' || result.status === 'not_found') && (
                    <TouchableOpacity onPress={() => run()} activeOpacity={0.85} accessibilityRole="button" style={{ borderRadius: 9999, paddingVertical: 14, alignItems: 'center', borderWidth: 2, borderColor: palette.accent }}>
                        <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: palette.accent }}>Try again</Text>
                    </TouchableOpacity>
                )}
            </View>
        </SafeAreaView>
    );
}
