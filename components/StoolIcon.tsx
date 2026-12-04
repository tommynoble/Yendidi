import React from 'react';
import Svg, { G, Path, Rect } from 'react-native-svg';
import { splitColor } from '@/lib/iconColor';

// An Ashanti stool (the Akan "asipim"): a curved seat with upturned ends, a ring support with a carved centre column, and a flat base.
// Outlined and drawn on the same 24px grid as ChairIcon, so `strokeWidth` lines up with the neighbouring icons.
// The parts are spaced out on purpose: at tab-bar size (24px) closer lines blur into one dark blob.
export default function StoolIcon({ size = 24, color = '#7A5A4C', strokeWidth = 1.5 }: { size?: number; color?: string; strokeWidth?: number }) {
    const { solid, opacity } = splitColor(color);
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
            <G opacity={opacity} stroke={solid} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
                {/* seat: thick concave top with the ends curling up */}
                <Path d="M2 4.6Q1.5 6.5 3 7.5Q12 14.2 21 7.5Q22.5 6.5 22 4.6Q12 10.4 2 4.6Z" />
                {/* ring support, open at the top where the seat rests on it */}
                <Path d="M8 11.6C6.6 12.2 6 13.2 6 14.6V16.4C6 17.9 7 19 8.5 19H15.5C17 19 18 17.9 18 16.4V14.6C18 13.2 17.4 12.2 16 11.6" />
                {/* round opening with the carved centre column through it */}
                <Path d="M9.6 15.2a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0Z" />
                <Path d="M12 12.8V17.6" />
                {/* flat base */}
                <Rect x={3} y={19} width={18} height={2.6} rx={1} />
            </G>
        </Svg>
    );
}
