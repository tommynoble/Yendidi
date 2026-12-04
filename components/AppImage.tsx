import React from 'react';
import { Image as RNImage } from 'react-native';

// expo-image is faster (it keeps downloaded photos on the phone and fades them in), but it is a native module: an app build made
// before it was added doesn't contain it, and importing it there crashes with "Cannot find native module 'ExpoImage'".
// So it is loaded defensively. Where it exists we use it; where it doesn't (an older build) this falls back to React Native's
// own Image with the same props, so nothing breaks and nothing needs reinstalling. A new build picks the fast one up by itself.
let ExpoImage: any = null;
try {
  ExpoImage = require('expo-image').Image;
} catch {
  ExpoImage = null;
}

export const hasExpoImage = !!ExpoImage;

const FIT: Record<string, 'cover' | 'contain' | 'stretch' | 'center'> = { cover: 'cover', contain: 'contain', fill: 'stretch', none: 'center', 'scale-down': 'contain' };

const Fallback = React.forwardRef<any, any>(({ contentFit, cachePolicy, transition, placeholder, recyclingKey, ...rest }, ref) => (
  <RNImage ref={ref} resizeMode={contentFit ? FIT[contentFit] ?? 'cover' : undefined} {...rest} />
));
Fallback.displayName = 'AppImageFallback';
(Fallback as any).prefetch = (urls: string | string[]) => Promise.all([].concat(urls as any).map((u: string) => RNImage.prefetch(u))).then((r) => r.every(Boolean));

export const Image = (ExpoImage ?? Fallback) as typeof import('expo-image').Image;
