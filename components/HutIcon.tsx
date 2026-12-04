import React from 'react';
import Svg, { G, Path, Circle } from 'react-native-svg';
import { splitColor } from '@/lib/iconColor';

// A hut (round roof with a knob on top, walls, an arched door): the guest's Home tab icon. Drawn on lucide's 24px grid, so `strokeWidth`
// lines up with the neighbouring tab icons.
export default function HutIcon({ size = 24, color = '#7A5A4C', strokeWidth = 1.5 }: { size?: number; color?: string; strokeWidth?: number }) {
    const { solid, opacity } = splitColor(color);
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
            <G opacity={opacity} stroke={solid} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M3 11.5C3 6.6 6.8 3 12 3s9 3.6 9 8.5z" />
                <Path d="M5.5 11.5V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-8.5" />
                <Path d="M10 21v-4a2 2 0 0 1 4 0v4" />
                <Circle cx={12} cy={2.2} r={1.6} fill={solid} stroke="none" />
            </G>
        </Svg>
    );
}
