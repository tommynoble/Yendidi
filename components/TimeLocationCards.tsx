import React from 'react';
import { View, Text } from 'react-native';
import { Calendar, CheckCircle2, MapPin, ShieldCheck } from 'lucide-react-native';
import { TouchableOpacity } from 'react-native';
import { palette, type, cardShadow } from '@/constants/theme';

type TimeLocationCardsProps = {
    /** e.g. "Sunday, Nov 8" */
    dateTitle: string;
    timeLine?: string;
    /** small accent-colored note under the time, e.g. "4 spots left" */
    timeNote?: string;
    locationTitle: string;
    locationTag?: string;
    locationLine?: string;
    locationNote?: string;
    /** Whether the user has confirmed they're coming. Tapping the pill calls onConfirmPress. */
    confirmed?: boolean;
    onConfirmPress?: () => void;
};

// Two compact stacked cards: when, and where (Time & Location Cards_margin.svg).
export default function TimeLocationCards({ dateTitle, timeLine, timeNote, locationTitle, locationTag, locationLine, locationNote, confirmed = false, onConfirmPress }: TimeLocationCardsProps) {
    // One card holds both rows; a thin line, inset past the icons like iOS lists, separates when from where.
    // Each row reads the same way: a small accent label (WHEN / WHERE), a bold line, then a softer detail line.
    const card = { paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12 } as const;
    const iconBox = { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(194, 83, 39,0.12)' } as const;
    const eyebrow = { ...type.micro, fontFamily: 'PlusJakartaSans_700Bold', color: palette.accent, letterSpacing: 0.8, marginBottom: 2 } as const;

    return (
        <View style={{ ...cardShadow, backgroundColor: '#FDFAF8', borderRadius: 16, paddingHorizontal: 14 }}>
            <View style={card}>
                <View style={iconBox}>
                    <Calendar size={18} color={palette.accent} strokeWidth={2.25} />
                </View>
                <View style={{ flex: 1 }}>
                    <Text style={eyebrow}>WHEN</Text>
                    <Text style={{ ...type.cardTitleSmall, color: palette.ink }}>{dateTitle}</Text>
                    {!!timeLine && <Text style={{ ...type.meta, fontFamily: 'PlusJakartaSans_500Medium', color: palette.bodyText }}>{timeLine}</Text>}
                    {!!timeNote && <Text style={{ ...type.meta, fontFamily: 'PlusJakartaSans_700Bold', color: palette.accent, marginTop: 1 }}>{timeNote}</Text>}
                </View>
                {/* Optional "tap to confirm" pill: only drawn when a screen gives it something real to do */}
                {!!onConfirmPress && (
                <TouchableOpacity
                    onPress={onConfirmPress}
                    activeOpacity={0.8}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    accessibilityRole="button"
                    accessibilityLabel={confirmed ? 'Confirmed. Tap to undo' : 'Tap to confirm your seat'}
                    accessibilityState={{ selected: confirmed }}
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 9999,
                        backgroundColor: confirmed ? 'rgba(194, 83, 39,0.12)' : palette.canvas,
                    }}
                >
                    {confirmed && <CheckCircle2 size={14} color={palette.accent} />}
                    <Text style={{ ...type.micro, color: confirmed ? palette.accent : palette.ink }}>{confirmed ? 'Confirmed' : 'Tap to confirm'}</Text>
                </TouchableOpacity>
                )}
            </View>

            {/* Divider starts after the icon column (40 icon + 12 gap) */}
            <View style={{ height: 1, marginLeft: 52, backgroundColor: 'rgba(194, 83, 39,0.15)' }} />

            <View style={card}>
                <View style={iconBox}>
                    <MapPin size={18} color={palette.accent} strokeWidth={2.25} />
                </View>
                <View style={{ flex: 1 }}>
                    <Text style={eyebrow}>WHERE</Text>
                    <Text style={{ ...type.cardTitleSmall, color: palette.ink }} numberOfLines={1}>{locationTitle}</Text>
                    {!!locationLine && <Text style={{ ...type.meta, fontFamily: 'PlusJakartaSans_500Medium', color: palette.bodyText }}>{locationLine}</Text>}
                    {!!locationNote && <Text style={{ ...type.micro, fontFamily: 'PlusJakartaSans_500Medium', color: palette.bodyText, marginTop: 1 }}>{locationNote}</Text>}
                    {/* The home itself, on its own: what kind of place it is and that it was checked */}
                    {!!locationTag && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 8 }}>
                            <ShieldCheck size={13} color={palette.accent} strokeWidth={2.25} />
                            <Text style={{ ...type.micro, fontFamily: 'PlusJakartaSans_700Bold', color: palette.accent }}>{locationTag}</Text>
                            <Text style={{ ...type.micro, fontFamily: 'PlusJakartaSans_500Medium', color: palette.bodyText }}>· Checked and approved</Text>
                        </View>
                    )}
                </View>
            </View>
        </View>
    );
}
