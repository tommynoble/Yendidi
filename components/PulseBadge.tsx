import React, { useEffect, useRef, useState } from 'react';
import { Animated, AccessibilityInfo, Easing, type StyleProp, type ViewStyle } from 'react-native';

// A badge that gently "breathes" (grows ~6% and settles back, then rests) to draw the eye to time running out
// ("6d left") without being noisy. Still for anyone who has Reduce Motion on.
export default function PulseBadge({ style, children }: { style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
    const scale = useRef(new Animated.Value(1)).current;
    const [reduceMotion, setReduceMotion] = useState(false);

    useEffect(() => {
        let alive = true;
        AccessibilityInfo.isReduceMotionEnabled().then(v => { if (alive) setReduceMotion(v); }).catch(() => {});
        const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
        return () => { alive = false; sub.remove(); };
    }, []);

    useEffect(() => {
        if (reduceMotion) { scale.setValue(1); return; }
        const loop = Animated.loop(Animated.sequence([
            Animated.timing(scale, { toValue: 1.06, duration: 450, easing: Easing.out(Easing.quad), useNativeDriver: true }),
            Animated.timing(scale, { toValue: 1, duration: 450, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
            Animated.delay(1800),
        ]));
        loop.start();
        return () => loop.stop();
    }, [reduceMotion, scale]);

    return <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>;
}
