import React, { useEffect, useRef } from 'react';
import { Animated } from 'react-native';

// Shows its content once `show` turns true, fading in and sliding up a few points, so a long page can appear a section at a time
// instead of all at once. Before that it draws nothing, which also keeps the first render of the page light.
export default function Reveal({ show, children }: { show: boolean; children: React.ReactNode }) {
    const v = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        if (show) Animated.timing(v, { toValue: 1, duration: 260, useNativeDriver: true }).start();
    }, [show, v]);
    if (!show) return null;
    return (
        <Animated.View style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }}>
            {children}
        </Animated.View>
    );
}
