import React, { useCallback, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Linking, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { CheckCircle2, Clock, XCircle, X, Camera } from 'lucide-react-native';
import { palette, fonts } from '@/constants/theme';
import { checkinCopy, orderIdFromScan, type CheckinResult } from '@/lib/checkin';
import { checkInBooking } from '@/lib/checkinClient';
import { tapSuccess, tapWarning } from '@/lib/haptics';

// The host's door scanner, inside the app. Point the camera at a guest's pass; only a real YenDidii pass link is sent to
// the server, which checks it in once. The camera pauses on each result until the host taps "Scan next guest", so one
// pass held in view isn't checked again and again. Loaded only on builds that have the camera (see app/scan.tsx).
const TONE = {
    good: { color: '#007A33', Icon: CheckCircle2 },
    warn: { color: palette.accent, Icon: Clock },
    bad: { color: '#B3261E', Icon: XCircle },
} as const;

type Shown = { orderId: string | null; result: CheckinResult | null; copy: ReturnType<typeof checkinCopy> };

const NOT_A_PASS = { tone: 'bad' as const, title: 'Not a YenDidii pass', body: 'Ask the guest to open their pass in the YenDidii app: Bookings, then Passes.' };

export default function PassScanner({ onClose }: { onClose: () => void }) {
    const [permission, requestPermission] = useCameraPermissions();
    const [busy, setBusy] = useState(false);
    const [shown, setShown] = useState<Shown | null>(null);
    // The camera reports the same code many times a second; this stops a second check starting before React re-renders.
    const locked = useRef(false);

    const check = useCallback(async (orderId: string, allowEarly = false) => {
        locked.current = true;
        setBusy(true);
        setShown(null);
        const result = await checkInBooking(orderId, 'qr_live', allowEarly);
        setBusy(false);
        setShown({ orderId, result, copy: checkinCopy(result) });
        if (result.status === 'checked_in') tapSuccess(); else tapWarning();
    }, []);

    const onScanned = useCallback(({ data }: BarcodeScanningResult) => {
        if (locked.current) return;
        const orderId = orderIdFromScan(data);
        if (orderId) { check(orderId); return; }
        locked.current = true;
        tapWarning();
        setShown({ orderId: null, result: null, copy: NOT_A_PASS });
    }, [check]);

    const scanNext = () => {
        setShown(null);
        locked.current = false;
    };

    if (!permission) {
        return <View style={[styles.fill, styles.center]}><ActivityIndicator size="large" color={palette.surface} /></View>;
    }

    if (!permission.granted) {
        return (
            <SafeAreaView style={[styles.fill, { backgroundColor: palette.canvas }]}>
                <CloseButton onPress={onClose} dark />
                <View style={[styles.fill, styles.center, { paddingHorizontal: 28 }]}>
                    <Camera size={56} color={palette.accent} strokeWidth={2} />
                    <Text style={[styles.title, { color: palette.ink, marginTop: 18 }]}>Use your camera to scan passes</Text>
                    <Text style={[styles.body, { color: palette.ink }]}>
                        {permission.canAskAgain
                            ? "YenDidii only uses the camera here, to read your guests' passes at the door."
                            : 'Camera access is turned off for YenDidii. Turn it on in Settings to scan passes.'}
                    </Text>
                    <TouchableOpacity
                        onPress={() => (permission.canAskAgain ? requestPermission() : Linking.openSettings())}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        style={[styles.primary, { alignSelf: 'stretch', marginTop: 24 }]}
                    >
                        <Text style={styles.primaryText}>{permission.canAskAgain ? 'Allow camera' : 'Open Settings'}</Text>
                    </TouchableOpacity>
                </View>
            </SafeAreaView>
        );
    }

    const paused = busy || !!shown;
    const tone = shown ? TONE[shown.copy.tone] : null;
    const retry = shown?.orderId && shown.result?.status === 'connection_error' ? shown.orderId : null;
    const early = shown?.orderId && shown.result?.status === 'too_early' ? shown.orderId : null;

    return (
        <View style={[styles.fill, { backgroundColor: palette.ink }]}>
            <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={paused ? undefined : onScanned}
            />
            <SafeAreaView style={styles.fill} pointerEvents="box-none">
                <View style={styles.topBar}>
                    <Text style={[styles.title, { color: palette.surface, flex: 1 }]}>Scan guest passes</Text>
                    <CloseButton onPress={onClose} />
                </View>

                <View style={[styles.fill, styles.center]} pointerEvents="none">
                    <View style={[styles.frame, { borderColor: tone ? tone.color : palette.surface }]} />
                    {!shown && !busy && (
                        <Text style={[styles.body, { color: palette.surface, marginTop: 18 }]}>Point at the QR code on the guest's pass</Text>
                    )}
                </View>

                {(busy || shown) && (
                    <View style={styles.sheet}>
                        {busy || !shown || !tone ? (
                            <View style={[styles.center, { paddingVertical: 18 }]}>
                                <ActivityIndicator size="large" color={palette.accent} />
                                <Text style={[styles.body, { color: palette.ink }]}>Checking the pass…</Text>
                            </View>
                        ) : (
                            <>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                                    <tone.Icon size={40} color={tone.color} strokeWidth={2.4} />
                                    <Text accessibilityRole="header" style={[styles.title, { color: tone.color, flex: 1, fontSize: 24, lineHeight: 30 }]}>{shown.copy.title}</Text>
                                </View>
                                <Text style={[styles.body, { color: palette.ink, textAlign: 'left', marginTop: 10 }]}>{shown.copy.body}</Text>
                                <TouchableOpacity onPress={scanNext} activeOpacity={0.85} accessibilityRole="button" style={[styles.primary, { marginTop: 18 }]}>
                                    <Text style={styles.primaryText}>Scan next guest</Text>
                                </TouchableOpacity>
                                {early && (
                                    <TouchableOpacity onPress={() => check(early, true)} activeOpacity={0.85} accessibilityRole="button" style={styles.secondary}>
                                        <Text style={[styles.primaryText, { color: palette.accent }]}>Check in anyway</Text>
                                    </TouchableOpacity>
                                )}
                                {retry && (
                                    <TouchableOpacity onPress={() => check(retry)} activeOpacity={0.85} accessibilityRole="button" style={styles.secondary}>
                                        <Text style={[styles.primaryText, { color: palette.accent }]}>Try again</Text>
                                    </TouchableOpacity>
                                )}
                            </>
                        )}
                    </View>
                )}
            </SafeAreaView>
        </View>
    );
}

function CloseButton({ onPress, dark }: { onPress: () => void; dark?: boolean }) {
    return (
        <TouchableOpacity
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel="Close scanner"
            hitSlop={12}
            style={{ alignSelf: 'flex-end', margin: dark ? 16 : 0, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? palette.surface : 'rgba(61, 37, 30, 0.6)' }}
        >
            <X size={22} color={dark ? palette.ink : palette.surface} strokeWidth={2.5} />
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    fill: { flex: 1 },
    center: { alignItems: 'center', justifyContent: 'center' },
    topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 8, gap: 12 },
    title: { fontFamily: fonts.extrabold, fontSize: 20, lineHeight: 26, textAlign: 'center' },
    body: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 23, textAlign: 'center', marginTop: 8 },
    frame: { width: 250, height: 250, borderRadius: 24, borderWidth: 4 },
    sheet: { backgroundColor: palette.surface, borderRadius: 24, marginHorizontal: 12, marginBottom: 12, padding: 20 },
    primary: { backgroundColor: palette.accent, borderRadius: 9999, paddingVertical: 16, alignItems: 'center' },
    secondary: { borderRadius: 9999, paddingVertical: 14, alignItems: 'center', borderWidth: 2, borderColor: palette.accent, marginTop: 10 },
    primaryText: { fontFamily: fonts.bold, fontSize: 17, color: palette.surface },
});
