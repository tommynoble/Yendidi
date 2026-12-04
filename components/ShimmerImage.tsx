import React, { useState } from 'react';
import { View, ImageSourcePropType, ImageResizeMode, StyleProp, ViewStyle, StyleSheet } from 'react-native';
import { Image } from '@/components/AppImage';
import ShimmerBox from '@/components/ShimmerBox';

// expo-image calls "stretch" "fill" and "center" "none"; everything else is the same word.
const FIT: Record<string, 'cover' | 'contain' | 'fill' | 'none'> = { cover: 'cover', contain: 'contain', stretch: 'fill', center: 'none', repeat: 'cover' };

// An image that shows a shimmering placeholder until it has downloaded, so there are no blank gaps while photos load.
// Photos bundled with the app (require) are instant, so they skip the placeholder. Give it the size the image should fill.
// Downloaded photos are kept on the phone (memory + disk) so they show instantly the next time, even on a bad connection,
// and fade in softly instead of popping in.
export default function ShimmerImage({ source, style, resizeMode = 'cover' }: { source: ImageSourcePropType; style?: StyleProp<ViewStyle>; resizeMode?: ImageResizeMode }) {
    const [done, setDone] = useState(typeof source === 'number');

    return (
        <View style={[{ overflow: 'hidden' }, style]}>
            <Image
                source={source as any}
                style={StyleSheet.absoluteFillObject}
                contentFit={FIT[resizeMode] ?? 'cover'}
                cachePolicy="memory-disk"
                transition={200}
                onLoadEnd={() => setDone(true)}
            />
            {!done && <ShimmerBox style={StyleSheet.absoluteFillObject} />}
        </View>
    );
}
