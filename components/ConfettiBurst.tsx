import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Dimensions, Easing, StyleSheet, View } from 'react-native';
import { palette } from '@/constants/theme';
import { onCelebrate } from '@/lib/celebrate';

// A quick, subtle confetti burst: ~36 small pieces pop up from the top centre, drift down and fade in under 2 seconds.
// Mounted once in app/_layout.tsx and started with celebrate() from lib/celebrate.ts. Never blocks touches, and
// skipped entirely when the phone's Reduce Motion setting is on.
const PIECES = 36;
const COLORS = [palette.accent, palette.ink, palette.skeleton, palette.muted, palette.surface];

type Piece = {
    progress: Animated.Value;
    dx: number; // sideways drift (px)
    rise: number; // how high it pops before falling (px)
    fall: number; // where it ends up below the start (px)
    spin: number; // degrees turned over the flight
    delay: number;
    duration: number;
    color: string;
    w: number;
    h: number;
};

function makePieces(): Piece[] {
    const { width, height } = Dimensions.get('window');
    return Array.from({ length: PIECES }, (_, i) => {
        const angle = (Math.random() - 0.5) * Math.PI * 0.9; // mostly upwards, fanned out
        return {
            progress: new Animated.Value(0),
            dx: Math.sin(angle) * width * (0.25 + Math.random() * 0.3),
            rise: 60 + Math.random() * 90,
            fall: height * (0.35 + Math.random() * 0.25),
            spin: (Math.random() < 0.5 ? -1 : 1) * (180 + Math.random() * 360),
            delay: Math.random() * 120,
            duration: 1400 + Math.random() * 600,
            color: COLORS[i % COLORS.length],
            w: 6 + Math.random() * 4,
            h: 9 + Math.random() * 6,
        };
    });
}

export default function ConfettiBurst() {
    const [pieces, setPieces] = useState<Piece[] | null>(null);
    const running = useRef<Animated.CompositeAnimation | null>(null);

    useEffect(() => onCelebrate(async () => {
        const reduceMotion = await AccessibilityInfo.isReduceMotionEnabled().catch(() => false);
        if (reduceMotion) return;
        running.current?.stop();
        const next = makePieces();
        setPieces(next);
        running.current = Animated.parallel(next.map(p => Animated.timing(p.progress, {
            toValue: 1,
            duration: p.duration,
            delay: p.delay,
            easing: Easing.linear,
            useNativeDriver: true,
        })));
        running.current.start(({ finished }) => { if (finished) setPieces(null); });
    }), []);

    if (!pieces) return null;
    const { width, height } = Dimensions.get('window');
    const originX = width / 2;
    const originY = height * 0.22;

    return (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {pieces.map((p, i) => {
                // Up fast, then gravity. (The native driver doesn't accept an easing on interpolate, so the curve is
                // drawn with extra points: slowing on the way up, speeding up on the way down.)
                const drop = p.fall + p.rise;
                const translateY = p.progress.interpolate({
                    inputRange: [0, 0.12, 0.25, 0.45, 0.7, 1],
                    outputRange: [0, -p.rise * 0.75, -p.rise, -p.rise + drop * 0.07, -p.rise + drop * 0.36, p.fall],
                });
                const translateX = p.progress.interpolate({ inputRange: [0, 1], outputRange: [0, p.dx] });
                const rotate = p.progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${p.spin}deg`] });
                const opacity = p.progress.interpolate({ inputRange: [0, 0.1, 0.7, 1], outputRange: [0, 1, 1, 0] });
                return (
                    <Animated.View
                        key={i}
                        style={{
                            position: 'absolute',
                            left: originX - p.w / 2,
                            top: originY,
                            width: p.w,
                            height: p.h,
                            borderRadius: 2,
                            backgroundColor: p.color,
                            borderWidth: p.color === palette.surface ? StyleSheet.hairlineWidth : 0,
                            borderColor: palette.accent,
                            opacity,
                            transform: [{ translateX }, { translateY }, { rotate }],
                        }}
                    />
                );
            })}
        </View>
    );
}
