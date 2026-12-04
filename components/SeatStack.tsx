import React from 'react';
import { View, Text } from 'react-native';
import { Image } from '@/components/AppImage';
import { palette, fonts } from '@/constants/theme';

// Warm tones that sit with the app's orange, one per chip.
const CHIP_COLORS = [palette.accent, '#D07A55', '#6FA98A', '#E0A15A'];
const PLACEHOLDER_LETTERS = 'AKMSTEJNYB';

// Placeholder initials, stable per listing so they don't change on re-render. Real guest names aren't
// visible to other eaters yet; pass `names` to show real initials once they are.
const placeholderInitials = (id: string, count: number) => {
    const seed = id ? id.charCodeAt(0) + id.charCodeAt(id.length - 1) * 3 : 0;
    return Array.from({ length: count }, (_, i) => PLACEHOLDER_LETTERS[(seed + i * 3) % PLACEHOLDER_LETTERS.length]);
};

type StackGuest = { name: string; avatarUrl?: string | null; seats?: number };

// Overlapping round faces with a "+N" chip for the rest, like a guest stack. Pass `guests` (confirmed bookings) to show the real people:
// their photo, or their first initial when they have none. `booked` is every taken seat, so the "+N" covers seats not shown as a face
// (bookings still waiting for the host, or guests past the fourth). Without `guests` it shows placeholder initials, as before.
export default function SeatStack({ id, names, guests, booked = 0, size = 32, maxFaces = 4, overlapPx }: { id: string; names?: string[]; guests?: StackGuest[]; booked?: number; size?: number; maxFaces?: number; overlapPx?: number }) {
    const real = !!guests;
    const faces: StackGuest[] = real
        ? guests!.slice(0, maxFaces)
        : (names?.length ? names.slice(0, maxFaces) : placeholderInitials(id, maxFaces)).map((n) => ({ name: n }));
    const shownSeats = real ? faces.reduce((sum, g) => sum + (g.seats || 1), 0) : 0;
    const extra = Math.max(0, real ? booked - shownSeats : booked);
    const overlap = overlapPx ?? size * 0.44;
    const ring = { borderWidth: 2, borderColor: palette.surface } as const;
    const chip = { width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' } as const;

    if (real && faces.length === 0 && extra === 0) return null;

    return (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {faces.map((g, i) => (
                <View key={i} style={[chip, ring, { overflow: 'hidden', backgroundColor: CHIP_COLORS[i % CHIP_COLORS.length], marginLeft: i === 0 ? 0 : -overlap, zIndex: faces.length - i }]}>
                    {g.avatarUrl ? (
                        <Image source={{ uri: g.avatarUrl }} style={{ width: '100%', height: '100%' }} />
                    ) : (
                        <Text style={{ fontFamily: fonts.bold, fontSize: size * 0.42, color: 'white' }}>{(g.name.trim().charAt(0) || '?').toUpperCase()}</Text>
                    )}
                </View>
            ))}
            {extra > 0 && (
                <View style={[chip, ring, { backgroundColor: '#F1E4DE', marginLeft: faces.length ? -overlap : 0, zIndex: 0 }]}>
                    <Text style={{ fontFamily: fonts.bold, fontSize: size * 0.34, color: palette.bodyText }}>+{extra}</Text>
                </View>
            )}
        </View>
    );
}
