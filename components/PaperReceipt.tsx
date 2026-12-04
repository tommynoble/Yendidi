import React from 'react';
import { View, Text, Platform } from 'react-native';
import { Image } from '@/components/AppImage';
import Svg, { Path } from 'react-native-svg';
import { fonts } from '@/constants/theme';
import type { ReceiptData } from '@/lib/receiptPdf';

// The paper till slip colours come from the receipt design, the same ones the shared PDF uses.
const PAPER = '#FFFDF8';
const INK = '#2A1A12';
const ACCENT = '#BC5A35';
const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

// Kente band: a repeating stripe across the top of the paper (gold, terracotta, cream, dark).
const KENTE: { w: number; c: string }[] = [
    { w: 18, c: '#E9A266' },
    { w: 18, c: '#BC5A35' },
    { w: 12, c: '#F4EECF' },
    { w: 12, c: '#2A1A12' },
];

// A dashed line. React Native only draws dashes on a box border, so a taller dashed box is clipped down to its top edge.
function Dash() {
    return (
        <View style={{ height: 1, overflow: 'hidden', marginVertical: 14 }}>
            <View style={{ height: 3, borderWidth: 1, borderStyle: 'dashed', borderColor: INK, borderRadius: 0 }} />
        </View>
    );
}

const Row = ({ left, right, rightColor, bold }: { left: string; right: string; rightColor?: string; bold?: boolean }) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
        <Text style={{ fontFamily: MONO, fontSize: bold ? 15 : 13, lineHeight: 20, color: INK, fontWeight: bold ? '800' : '400' }}>{left}</Text>
        <Text style={{ flexShrink: 1, textAlign: 'right', fontFamily: MONO, fontSize: bold ? 15 : 13, lineHeight: 20, color: rightColor || INK, fontWeight: bold || rightColor ? '800' : '400' }}>{right}</Text>
    </View>
);

const Line = ({ children }: { children: React.ReactNode }) => (
    <Text style={{ fontFamily: MONO, fontSize: 13, lineHeight: 20, color: INK }}>{children}</Text>
);

// The digital receipt: a paper till slip with a kente band, logo, dashed dividers, typewriter lines and a torn bottom edge.
export default function PaperReceipt({ hostName, gathering, items, discount, total, method, paid, statusText, booked, reference, notes }: ReceiptData) {
    return (
        <View style={{ width: '100%', maxWidth: 340, alignSelf: 'center' }}>
            <View style={{ backgroundColor: PAPER, paddingTop: 30, paddingHorizontal: 22, paddingBottom: 18, overflow: 'hidden' }}>
                <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 8, flexDirection: 'row', overflow: 'hidden' }}>
                    {Array.from({ length: 12 }).flatMap((_, rep) =>
                        KENTE.map((seg, i) => <View key={`${rep}-${i}`} style={{ width: seg.w, height: 8, backgroundColor: seg.c }} />)
                    )}
                </View>

                <View style={{ alignItems: 'center' }}>
                    <Image source={require('@/assets/images/icon.png')} style={{ width: 64, height: 64, borderRadius: 16 }} contentFit="cover" />
                    <Text style={{ fontFamily: fonts.bold, fontSize: 22, color: ACCENT, marginTop: 8, letterSpacing: 0.3 }}>YenDidii</Text>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 10, letterSpacing: 2, color: '#7A5A4C', marginTop: 2 }}>GHANAIAN HOME DINING</Text>
                </View>

                <Dash />

                <Line>Host: {hostName}</Line>
                {!!gathering && <Line>Gathering: {gathering}</Line>}

                <Dash />

                {items.map((item, i) => (
                    <View key={i} style={{ marginTop: i === 0 ? 0 : 10 }}>
                        <Line>{item.title}</Line>
                        <View style={{ marginTop: 4 }}>
                            <Row left={`${item.seats} ${item.seats === 1 ? 'seat' : 'seats'}`} right={item.amount} />
                        </View>
                    </View>
                ))}
                {!!discount && (
                    <View style={{ marginTop: 8 }}>
                        <Row left={discount.label} right={discount.amount} />
                    </View>
                )}

                <Dash />

                <Row left="TOTAL" right={total} rightColor={ACCENT} bold />
                <View style={{ marginTop: 6 }}>
                    <Row left="Method" right={method} />
                </View>
                <View style={{ marginTop: 2 }}>
                    <Row left="Payment" right={statusText} rightColor={paid ? '#13794A' : undefined} />
                </View>

                <Dash />

                <Line>Booked: {booked}</Line>
                {!!reference && <Line>Reference: {reference}</Line>}
                {!!notes && <Line>{notes}</Line>}

                <Dash />

                <Text style={{ textAlign: 'center', fontFamily: fonts.bold, fontSize: 13, color: '#7A3A22' }}>Thank you for dining with us</Text>
            </View>

            {/* Torn bottom edge: paper-coloured teeth hanging below the slip */}
            <Svg width="100%" height={12} viewBox="0 0 100 12" preserveAspectRatio="none">
                <Path d="M0 0 H100 L95 12 L90 0 L85 12 L80 0 L75 12 L70 0 L65 12 L60 0 L55 12 L50 0 L45 12 L40 0 L35 12 L30 0 L25 12 L20 0 L15 12 L10 0 L5 12 L0 0 Z" fill={PAPER} />
            </Svg>
        </View>
    );
}
