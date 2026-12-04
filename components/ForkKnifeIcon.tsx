import React from 'react';
import { Platform } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';

// Android crops SVGs whose viewBox doesn't start at 0,0, so there the same drawing is shifted into a 0-origin box.
const IS_ANDROID = Platform.OS === 'android';

// Fork & knife from Link.svg, redrawn as stroked outlines so it matches the lucide tab icons.
// Native ratio is 15:20, so width is derived from height to keep it undistorted.
// `strokeWidth` is in lucide units (24px grid) so it lines up with the neighbouring icons.
export default function ForkKnifeIcon({ size = 22, color = '#000', strokeWidth = 2 }: { size?: number; color?: string; strokeWidth?: number }) {
    return (
        <Svg width={(size * 15) / 20} height={size} viewBox={IS_ANDROID ? "0 0 15 20" : "28 4 15 20"} fill="none">
            <G transform={IS_ANDROID ? "translate(-28 -4)" : undefined}>
            <Path
                d="M29.4 4.7V11M34.6 4.7V11M29.4 11a2.6 2.6 0 0 0 5.2 0M32 4.7V23.3M41.6 23.3V4.7c-2.2 0-3.9 2.2-3.9 5v4.9h3.9"
                stroke={color}
                strokeWidth={(strokeWidth * 20) / 24}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            </G>
        </Svg>
    );
}
