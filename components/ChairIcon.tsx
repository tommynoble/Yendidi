import React from 'react';
import Svg, { G, Path, Rect } from 'react-native-svg';
import { splitColor } from '@/lib/iconColor';

// A chair (high back, seat, two legs): the Seats tab icon. Drawn on lucide's 24px grid, so `strokeWidth` lines up with the neighbouring tab icons.
export default function ChairIcon({ size = 24, color = '#7A5A4C', strokeWidth = 1.5 }: { size?: number; color?: string; strokeWidth?: number }) {
    const { solid, opacity } = splitColor(color);
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
            <G opacity={opacity} stroke={solid} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M7 3.5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2V12H7z" />
                <Rect x={4.5} y={12} width={15} height={3} rx={1.5} />
                <Path d="M7.5 15v6M16.5 15v6" />
            </G>
        </Svg>
    );
}
