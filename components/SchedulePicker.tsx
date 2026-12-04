import React, { useEffect, useMemo } from 'react';
import { View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { Clock } from 'lucide-react-native';
import { addDays, differenceInCalendarDays, format } from 'date-fns';
import { palette, type, fonts } from '@/constants/theme';
import { MIN_GAP_DAYS, TIME_PRESETS, isTooCloseToExistingSessions } from '@/lib/schedule';

const label = { ...type.micro, color: palette.accent, letterSpacing: 0.8, textTransform: 'uppercase' as const, marginBottom: 6 };

type Props = {
    date: Date | null;
    /** 'HH:mm' */
    time: string | null;
    onChangeDate: (d: Date) => void;
    onChangeTime: (t: string) => void;
    /** How far ahead the days go. The Weekly Schedule shows today plus the next 13 days. */
    maximumDate?: Date;
    /** A ready list of dates to choose from. Without it, today and the days up to maximumDate are shown. */
    fallbackDates?: Date[];
    /** The host's other host days. Days too close to one of these are greyed out and can't be picked. */
    existingSessions?: { session_date: string }[];
};

// The day and start-time picker. The days are the same swipeable tiles as the Weekly Schedule, so picking a host day looks and feels
// like looking at the schedule. Plain buttons only: it never depends on a native calendar, so it works on every build.
export default function SchedulePicker({ date, time, onChangeDate, onChangeTime, maximumDate, fallbackDates, existingSessions }: Props) {
    // Start time is pre-set to 7 PM so only the day needs choosing.
    useEffect(() => {
        if (!time) onChangeTime('19:00');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const days = useMemo(() => {
        if (fallbackDates) return fallbackDates;
        const today = new Date();
        const count = maximumDate ? Math.max(1, differenceInCalendarDays(maximumDate, today) + 1) : 14;
        return Array.from({ length: count }, (_, i) => addDays(today, i));
    }, [fallbackDates, maximumDate]);

    const key = (d: Date) => format(d, 'yyyy-MM-dd');
    const blockedOf = (d: Date) => !!existingSessions && isTooCloseToExistingSessions(d, existingSessions);
    const anyBlocked = days.some(blockedOf);

    return (
        <View>
            <Text style={label}>Day</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingBottom: 8 }}>
                {days.map((d, i) => {
                    const selected = !!date && key(date) === key(d);
                    const blocked = blockedOf(d);
                    return (
                        <TouchableOpacity
                            key={key(d)}
                            activeOpacity={0.8}
                            disabled={blocked}
                            onPress={() => onChangeDate(d)}
                            accessibilityRole="button"
                            accessibilityLabel={`${i === 0 ? 'Today, ' : ''}${format(d, 'EEEE, MMMM d')}`}
                            accessibilityState={{ selected, disabled: blocked }}
                            style={{ width: 62, height: 78, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? palette.accent : palette.canvas, opacity: blocked ? 0.4 : 1 }}
                        >
                            <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: selected ? 'white' : palette.muted }}>{i === 0 && !fallbackDates ? 'Today' : format(d, 'EEE')}</Text>
                            <Text style={{ ...type.section, color: selected ? 'white' : palette.ink, marginTop: 2 }}>{format(d, 'd')}</Text>
                            <Text style={{ ...type.micro, color: selected ? 'white' : palette.muted, marginTop: 2 }}>{format(d, 'MMM')}</Text>
                        </TouchableOpacity>
                    );
                })}
            </ScrollView>
            {anyBlocked && (
                <Text style={{ ...type.meta, color: palette.muted, marginBottom: 6 }}>
                    Greyed days are too close to another host day. Leave at least {MIN_GAP_DAYS} full days between them.
                </Text>
            )}

            <Text style={{ ...label, marginTop: 10 }}>Start time</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
                {TIME_PRESETS.map((t) => {
                    const selected = time === t.value;
                    return (
                        <TouchableOpacity
                            key={t.value}
                            onPress={() => onChangeTime(t.value)}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            style={{ paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: selected ? palette.accent : palette.canvas, flexDirection: 'row', alignItems: 'center', gap: 6 }}
                        >
                            <Clock size={13} color={selected ? 'white' : palette.muted} />
                            <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: selected ? 'white' : palette.ink }}>{t.label}</Text>
                        </TouchableOpacity>
                    );
                })}
            </View>
        </View>
    );
}
