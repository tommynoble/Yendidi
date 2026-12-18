import React, { useEffect, useRef } from 'react';
import { Pressable, Animated, Easing, type StyleProp, type ViewStyle } from 'react-native';
import { palette } from '@/constants/theme';

// Shared pieces for the step-by-step screens (Become a Host, Host Academy), so they look and feel the same.

/** The card each step sits on. */
export const STEP_CARD = { backgroundColor: palette.card, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.22)', padding: 20, shadowColor: palette.ink, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.1, shadowRadius: 10, elevation: 3 } as const;

// A tappable that dips a little when pressed and springs back: small, but it makes picking things feel alive.
export function Pop({ onPress, style, children, disabled, accessibilityLabel, accessibilityRole, accessibilityState }: {
    onPress: () => void;
    style?: StyleProp<ViewStyle>;
    children: React.ReactNode;
    disabled?: boolean;
    accessibilityLabel?: string;
    accessibilityRole?: 'button' | 'radio' | 'checkbox';
    accessibilityState?: { selected?: boolean; checked?: boolean; disabled?: boolean };
}) {
    const scale = useRef(new Animated.Value(1)).current;
    const to = (value: number, bouncy: boolean) =>
        (bouncy
            ? Animated.spring(scale, { toValue: value, friction: 4, tension: 160, useNativeDriver: true })
            : Animated.timing(scale, { toValue: value, duration: 90, useNativeDriver: true })
        ).start();
    return (
        <Pressable
            onPress={onPress}
            onPressIn={() => to(0.96, false)}
            onPressOut={() => to(1, true)}
            disabled={disabled}
            accessibilityLabel={accessibilityLabel}
            accessibilityRole={accessibilityRole}
            accessibilityState={accessibilityState}
        >
            <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
        </Pressable>
    );
}

// Fades and lifts in after a short delay, so a list arrives one line at a time.
// `gentle` is a slower, softer version for lists people read box by box (the training tips).
export function Rise({ delay, children, still, gentle }: { delay: number; children: React.ReactNode; still: boolean; gentle?: boolean }) {
    const progress = useRef(new Animated.Value(still ? 1 : 0)).current;
    useEffect(() => {
        if (still) return;
        Animated.timing(progress, {
            toValue: 1,
            duration: gentle ? 420 : 320,
            delay,
            easing: gentle ? Easing.out(Easing.quad) : Easing.out(Easing.cubic),
            useNativeDriver: true,
        }).start();
    }, [progress, delay, still, gentle]);
    const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [gentle ? 14 : 10, 0] });
    return <Animated.View style={{ opacity: progress, transform: [{ translateY }] }}>{children}</Animated.View>;
}

