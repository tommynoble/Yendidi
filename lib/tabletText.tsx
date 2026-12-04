// iPad only: makes every piece of text in the app 15% larger, typing fields included.
// The app has hundreds of hand-written font sizes tuned for a phone, and on an iPad they read small.
// Instead of editing each one, React Native's Text is swapped for a wrapper that scales fontSize
// and lineHeight. On a phone this file does nothing at all, so phone text is exactly as designed.
// Imported once, first thing in app/_layout.tsx, before any screen renders.
import React from 'react';
import { StyleSheet, type TextProps, type TextInputProps } from 'react-native';
import { cssInterop } from 'nativewind';
import { IS_TABLET } from '@/lib/layout';

export const TABLET_TEXT_SCALE = 1.15;

if (IS_TABLET) {
    // The real module object, so every `import { Text } from 'react-native'` sees the swap.
    const RN = require('react-native');
    const BaseText = RN.Text;

    const ScaledText = React.forwardRef<any, TextProps>((props, ref) => {
        const flat = StyleSheet.flatten(props.style) || {};
        const scaled: { fontSize?: number; lineHeight?: number } = {};
        if (typeof flat.fontSize === 'number') scaled.fontSize = flat.fontSize * TABLET_TEXT_SCALE;
        if (typeof flat.lineHeight === 'number') scaled.lineHeight = flat.lineHeight * TABLET_TEXT_SCALE;
        return <BaseText {...props} ref={ref} style={[props.style, scaled]} />;
    });
    ScaledText.displayName = 'Text';

    // NativeWind only turns className into styles for components it knows about.
    cssInterop(ScaledText, { className: 'style' });

    Object.defineProperty(RN, 'Text', { configurable: true, enumerable: true, get: () => ScaledText });

    // Typing fields (email, search, chat, codes) get the same 15%, so what you type matches the labels around it.
    const BaseTextInput = RN.TextInput;
    const ScaledTextInput = React.forwardRef<any, TextInputProps>((props, ref) => {
        const flat = StyleSheet.flatten(props.style) || {};
        const scaled: { fontSize?: number; lineHeight?: number } = {};
        if (typeof flat.fontSize === 'number') scaled.fontSize = flat.fontSize * TABLET_TEXT_SCALE;
        if (typeof flat.lineHeight === 'number') scaled.lineHeight = flat.lineHeight * TABLET_TEXT_SCALE;
        return <BaseTextInput {...props} ref={ref} style={[props.style, scaled]} />;
    });
    ScaledTextInput.displayName = 'TextInput';
    // Keep TextInput's static helpers (e.g. TextInput.State, used to find the focused field).
    Object.assign(ScaledTextInput, BaseTextInput);
    cssInterop(ScaledTextInput, { className: 'style' });

    Object.defineProperty(RN, 'TextInput', { configurable: true, enumerable: true, get: () => ScaledTextInput });
}
