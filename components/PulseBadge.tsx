import React, { useEffect, useRef, useState } from 'react';
import { Animated, AccessibilityInfo, Easing, View, type StyleProp, type ViewStyle } from 'react-native';
import { palette } from '@/constants/theme';

// A badge with a soft glow ring that spreads out from its outline and fades ("6d left"): the badge itself stays still, only
// the ring moves, so it draws the eye to time running out without jumping about. Still when `active` is false, and for
// anyone who has Reduce Motion on.
export default function PulseBadge({ style, active = true, children }: { style?: StyleProp<ViewStyle>; active?: boolean; children: React.ReactNode }) {
    const ring = useRef(new Animated.Value(0)).current; // 0 = at the outline, 1 = spread out and gone
    const [reduceMotion, setReduceMotion] = useState(false);

    useEffect(() => {
        let alive = true;
        AccessibilityInfo.isReduceMotionEnabled().then(v => { if (alive) setReduceMotion(v); }).catch(() => {});
        const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
        return () => { alive = false; sub.remove(); };
    }, []);

    const glowing = active && !reduceMotion;

    useEffect(() => {
        if (!glowing) { ring.setValue(0); return; }
        const loop = Animated.loop(Animated.sequence([
            Animated.timing(ring, { toValue: 1, duration: 1600, easing: Easing.out(Easing.sin), useNativeDriver: true }),
            Animated.delay(500),
        ]));
        loop.start();
        return () => loop.stop();
    }, [glowing, ring]);

    return (
        <View style={style}>
            {glowing && (
                <Animated.View
                    pointerEvents="none"
                    style={{
                        position: 'absolute', top: -1, left: -1, right: -1, bottom: -1,
                        borderRadius: 9999, borderWidth: 2, borderColor: palette.accent,
                        opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.85, 0] }),
                        transform: [{ scaleX: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.22] }) }, { scaleY: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.6] }) }],
                    }}
                />
            )}
            {children}
        </View>
    );
}
