import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Image } from '@/components/AppImage';
import { Smile, ShieldCheck } from 'lucide-react-native';
import { palette, type, fonts, cardShadow } from '@/constants/theme';

export type TableGuest = {
    name: string;
    /** profile photo; the initials show when there isn't one */
    avatarUrl?: string | null;
    role?: string;
    /** circle background / initials colour, cycled when not given */
    bg?: string;
    fg?: string;
};

type TableGuestsProps = {
    guests: TableGuest[];
    seatsClaimed: number;
    spacesWaiting: number;
    /** right-hand label next to the title */
    mood?: string;
    /** when set, "Join fellowship" becomes a tappable link */
    onJoin?: () => void;
    /** set false when the title and counts are shown in a heading outside the card */
    showHeader?: boolean;
    /** seats that are booked but not yet confirmed by the host, so the faces above don't have to add up to the claimed count */
    awaitingSeats?: number;
};

const PALETTE = [
    { bg: '#FFDBCE', fg: '#944421' },
    { bg: '#8DF8B7', fg: '#006D40' },
    { bg: '#FFE17B', fg: '#715C00' },
    { bg: '#F2DFD7', fg: palette.muted },
];

const initials = (name: string) =>
    name
        .replace(/[^A-Za-z\s]/g, ' ')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0].toUpperCase())
        .join('');

// "Who's at the Table" card: seat counts, a row of guests, and a privacy note.
export default function TableGuests({ guests, seatsClaimed, spacesWaiting, mood = 'Friendly crowd', onJoin, showHeader = true, awaitingSeats = 0 }: TableGuestsProps) {
    return (
        <View style={{ ...cardShadow, backgroundColor: '#FDFAF8', borderRadius: 16, padding: 14 }}>
            {showHeader && (
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                <View style={{ flexShrink: 1 }}>
                    <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink }}>Who's at the Table</Text>
                    <Text style={{ ...type.micro, fontFamily: fonts.medium, color: palette.muted, marginTop: 1 }}>
                        {seatsClaimed} seat{seatsClaimed === 1 ? '' : 's'} claimed • {spacesWaiting} space{spacesWaiting === 1 ? '' : 's'} waiting
                    </Text>
                </View>
                {!!mood && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                        <Smile size={13} color={palette.accent} />
                        <Text style={{ ...type.micro, color: palette.accent }}>{mood}</Text>
                    </View>
                )}
            </View>
            )}

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: showHeader ? 14 : 0 }}>
                {guests.map((g, i) => {
                    const colour = { bg: g.bg ?? PALETTE[i % PALETTE.length].bg, fg: g.fg ?? PALETTE[i % PALETTE.length].fg };
                    return (
                        <View key={`${g.name}-${i}`} style={{ width: 72, alignItems: 'center' }}>
                            {/* Small faces on purpose: enough to feel the crowd, not to study anyone */}
                            <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: colour.bg, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                                {g.avatarUrl ? (
                                    <Image source={{ uri: g.avatarUrl }} style={{ width: '100%', height: '100%' }} />
                                ) : (
                                    <Text style={{ ...type.meta, fontFamily: fonts.bold, color: colour.fg }}>{initials(g.name)}</Text>
                                )}
                            </View>
                            <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: palette.ink, marginTop: 5 }} numberOfLines={1}>{g.name}</Text>
                            {!!g.role && <Text style={{ ...type.micro, fontFamily: fonts.regular, color: palette.muted }} numberOfLines={1}>{g.role}</Text>}
                        </View>
                    );
                })}
            </View>

            {awaitingSeats > 0 && (
                <Text style={{ ...type.micro, fontFamily: fonts.medium, color: palette.bodyText, textAlign: 'center', marginTop: 12 }}>
                    + {awaitingSeats} more seat{awaitingSeats === 1 ? '' : 's'} booked, awaiting host confirmation
                </Text>
            )}

            {/* What guests should know about this list: who shows here and how much of them */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: palette.surface, borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.35)' }}>
                <ShieldCheck size={14} color={palette.accent} />
                <Text style={{ ...type.micro, fontFamily: fonts.medium, color: palette.bodyText, flexShrink: 1 }}>
                    {spacesWaiting > 0
                        ? 'Only first names show here. You appear once the host confirms your seat.'
                        : 'Every seat is taken. Only first names show here.'}
                </Text>
            </View>
        </View>
    );
}
