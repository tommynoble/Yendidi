import React from 'react';
import { View, Text } from 'react-native';
import {
    PartyPopper, Leaf, HandHeart, Grip, Dices, Spade, Music, Guitar, MicVocal, Wine, Trees,
    Moon, NutOff, Flame, Sparkles, type LucideIcon,
} from 'lucide-react-native';
import { palette, type, fonts } from '@/constants/theme';

// One icon per tag the host can pick (the lists live in PostDishForm), so each chip reads at a glance.
// A tag without its own icon falls back to the group's icon.
const TAG_ICONS: Record<string, LucideIcon> = {
    // Atmosphere
    'Oware': Grip,
    'Ludo': Dices,
    'Card Games': Spade,
    'Music': Music,
    'Highlife Music': Guitar,
    'Karaoke': MicVocal,
    'BYOB': Wine,
    'Outdoor Seating': Trees,
    // Dietary
    'Halal': Moon,
    'Nut-Free': NutOff,
    'Veggie Option': Leaf,
    'Mild Pepper': Flame,
};

// "Gathering Notes" card, shaped like the When/Where card: an icon tile and a small accent label per group,
// the host's tags as chips with their own icons, and a plain line for allergies.
export default function GatheringNotes({ atmosphere, dietary }: { atmosphere: string[]; dietary: string[] }) {
    const iconBox = { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(194, 83, 39,0.12)' } as const;
    const eyebrow = { ...type.micro, fontFamily: fonts.bold, color: palette.accent, letterSpacing: 0.8, marginBottom: 6 } as const;
    const divider = <View style={{ height: 1, marginLeft: 52, backgroundColor: 'rgba(194, 83, 39,0.15)' }} />;

    const chips = (tags: string[], Fallback: LucideIcon) => (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 2 }}>
            {tags.map((tag) => {
                const Icon = TAG_ICONS[tag] ?? Fallback;
                return (
                    <View key={tag} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 3 }}>
                        <Icon size={13} color={palette.accent} strokeWidth={2.25} />
                        <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: palette.ink }}>{tag}</Text>
                    </View>
                );
            })}
        </View>
    );

    const row = (Icon: LucideIcon, label: string, body: React.ReactNode) => (
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 14 }}>
            <View style={iconBox}>
                <Icon size={18} color={palette.accent} strokeWidth={2.25} />
            </View>
            <View style={{ flex: 1 }}>
                <Text style={eyebrow}>{label}</Text>
                {body}
            </View>
        </View>
    );

    return (
        <View style={{ backgroundColor: '#FDFAF8', borderRadius: 16, paddingHorizontal: 14 }}>
            {atmosphere.length > 0 && (
                <>
                    {row(PartyPopper, 'ATMOSPHERE', chips(atmosphere, Sparkles))}
                    {divider}
                </>
            )}
            {dietary.length > 0 && (
                <>
                    {row(Leaf, 'DIETARY', (
                        <>
                            {chips(dietary, Leaf)}
                            <Text style={{ ...type.meta, fontFamily: fonts.medium, color: palette.bodyText, marginTop: 8 }}>
                                Stated by the host. Please confirm any allergies with them before booking.
                            </Text>
                        </>
                    ))}
                </>
            )}
            {/* No dietary tags: just the allergy reminder (with tags, the dietary row already says it) */}
            {dietary.length === 0 && row(HandHeart, 'ALLERGIES', (
                <Text style={{ ...type.body, fontFamily: fonts.medium, color: palette.bodyText }}>
                    Tell the host about any allergies or dietary needs when you book.
                </Text>
            ))}
        </View>
    );
}
