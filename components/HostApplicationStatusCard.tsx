import React, { useState } from 'react';
import { View, Text, TouchableOpacity, LayoutAnimation } from 'react-native';
import { Check, ChevronDown, ChevronRight, ChevronUp, Clock, GraduationCap, Search } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useHostAcademy } from '@/lib/hostAcademy';
import { Pop } from '@/components/StepFlow';
import { Image } from '@/components/AppImage';
import StoolIcon from '@/components/StoolIcon';
import { SPECIALTIES, normalizeSpecialties } from '@/constants/specialties';
import { palette, fonts, type } from '@/constants/theme';

// The Profile card a host sees while their application is being reviewed: where they are in the journey, and their
// answers on tap, and the Host Academy so they can train while they wait.

const FIRST_GATHERING_LABELS: Record<number, string> = { 4: '2 – 4 guests', 8: '5 – 8 guests', 12: '9 – 12 guests', 20: '13 – 20 guests' };
const FREQUENCY_LABELS: Record<string, string> = { occasionally: 'Occasionally', weekly: 'Weekly', multiple_times_weekly: 'A few times a week' };

const formatDay = (iso?: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

type Step = { title: string; detail: string; state: 'done' | 'current' | 'next' };

export default function HostApplicationStatusCard({ application, kitchenImageUrl }: { application: any; kitchenImageUrl?: string | null }) {
    const router = useRouter();
    const academy = useHostAcademy();
    const [open, setOpen] = useState(false);
    const sentOn = formatDay(application?.created_at);
    // Set by the team on the admin site when an application needs a closer look before a decision
    const needsAttention = !!application?.needs_attention;

    const steps: Step[] = [
        { title: 'Application sent', detail: sentOn ? `Sent ${sentOn}` : 'Sent', state: 'done' },
        needsAttention
            ? { title: 'Needs further attention', detail: "We're taking a closer look at a few details. We'll be in touch if we need anything from you.", state: 'current' }
            : { title: "We're reviewing it", detail: "We'll let you know as soon as there's news", state: 'current' },
        { title: "You're approved", detail: 'Your kitchen goes live on YenDidii', state: 'next' },
        { title: 'Your first gathering', detail: 'Post it and welcome your first guests', state: 'next' },
    ];

    const specialtyIds = normalizeSpecialties(application?.specialties);
    const specialties = specialtyIds.map(id => SPECIALTIES.find(o => o.id === id)).filter(Boolean) as typeof SPECIALTIES;
    const firstGathering = FIRST_GATHERING_LABELS[Number(application?.max_session_capacity)] || (application?.max_session_capacity ? `Up to ${application.max_session_capacity} guests` : null);
    const frequency = FREQUENCY_LABELS[application?.cooking_frequency] || null;

    const toggle = () => {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setOpen(v => !v);
    };

    return (
        <View style={{ marginHorizontal: 24, marginBottom: 24, backgroundColor: palette.card, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.22)', padding: 18, shadowColor: palette.ink, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.1, shadowRadius: 10, elevation: 3 }}>
            {/* Who: their kitchen, and the status */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <View style={{ width: 56, height: 56, borderRadius: 16, overflow: 'hidden', backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.2)' }}>
                    {kitchenImageUrl ? (
                        <Image source={{ uri: kitchenImageUrl }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                    ) : (
                        <StoolIcon size={26} color={palette.accent} strokeWidth={1.6} />
                    )}
                </View>
                <View style={{ flex: 1 }}>
                    <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink }} numberOfLines={1}>{application?.kitchen_name || 'Your kitchen'}</Text>
                    <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 5, backgroundColor: palette.surface, borderRadius: 9999, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.3)', paddingHorizontal: 10, paddingVertical: 3 }}>
                        {needsAttention ? <Search size={12} color={palette.accent} /> : <Clock size={12} color={palette.accent} />}
                        <Text style={{ ...type.micro, color: palette.accent }}>{needsAttention ? 'Taking a closer look' : 'Under review'}</Text>
                    </View>
                </View>
            </View>

            {/* Where they are: a short timeline */}
            <View style={{ marginTop: 18 }}>
                {steps.map((step, i) => {
                    const last = i === steps.length - 1;
                    const done = step.state === 'done';
                    const current = step.state === 'current';
                    return (
                        <View key={step.title} style={{ flexDirection: 'row', gap: 12 }}>
                            {/* the dot and the line down to the next step */}
                            <View style={{ alignItems: 'center', width: 24 }}>
                                <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? palette.accent : palette.card, borderWidth: done ? 0 : 2, borderColor: current ? palette.accent : palette.skeleton }}>
                                    {done ? <Check size={14} color="#FFFFFF" strokeWidth={3.5} /> : current ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: palette.accent }} /> : null}
                                </View>
                                {!last ? <View style={{ width: 2, flex: 1, minHeight: 18, backgroundColor: done ? palette.accent : palette.skeleton, marginVertical: 3 }} /> : null}
                            </View>
                            <View style={{ flex: 1, paddingBottom: last ? 0 : 14, paddingTop: 2 }}>
                                <Text style={{ fontFamily: current || done ? fonts.bold : fonts.semibold, fontSize: 15, color: step.state === 'next' ? palette.muted : palette.ink }}>{step.title}</Text>
                                <Text style={{ ...type.meta, color: palette.muted, marginTop: 2 }}>{step.detail}</Text>
                            </View>
                        </View>
                    );
                })}
            </View>

            {/* While they wait: the Host Academy */}
            <Pop
                onPress={() => router.push('/host-academy')}
                accessibilityRole="button"
                accessibilityLabel={academy.complete ? 'Training done. Look back over the tips' : 'Open the quick training'}
                style={{ marginTop: 16, flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 18, backgroundColor: academy.complete ? palette.surface : palette.accent, borderWidth: academy.complete ? 1.5 : 0, borderColor: palette.accent }}
            >
                <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: academy.complete ? palette.accent : 'rgba(255, 255, 255, 0.2)' }}>
                    {academy.complete ? <Check size={22} color="#FFFFFF" strokeWidth={3} /> : <GraduationCap size={22} color="#FFFFFF" />}
                </View>
                <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 15, lineHeight: 20, color: academy.complete ? palette.ink : '#FFFFFF' }}>
                        {academy.complete ? 'Training done' : academy.done > 0 ? 'Carry on with your quick training' : 'While you wait, take a quick training'}
                    </Text>
                    {academy.complete ? (
                        <Text style={{ ...type.meta, color: palette.muted, marginTop: 2 }}>You're ready for your first gathering</Text>
                    ) : (
                        <>
                            <Text style={{ ...type.meta, color: 'rgba(255, 255, 255, 0.85)', marginTop: 2 }}>
                                {academy.done > 0 ? `${academy.done} of ${academy.total} tips done` : `${academy.total} friendly tips · about 5 minutes`}
                            </Text>
                            <View style={{ flexDirection: 'row', gap: 4, marginTop: 8 }}>
                                {Array.from({ length: academy.total }).map((_, i) => (
                                    <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i < academy.done ? '#FFFFFF' : 'rgba(255, 255, 255, 0.3)' }} />
                                ))}
                            </View>
                        </>
                    )}
                </View>
                <ChevronRight size={20} color={academy.complete ? palette.ink : '#FFFFFF'} />
            </Pop>

            {/* Their answers, on tap */}
            <TouchableOpacity
                onPress={toggle}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: 'rgba(221, 193, 182, 0.6)' }}
            >
                <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: palette.ink }}>{open ? 'Hide your answers' : 'View your answers'}</Text>
                {open ? <ChevronUp size={18} color={palette.ink} /> : <ChevronDown size={18} color={palette.ink} />}
            </TouchableOpacity>

            {open ? (
                <View style={{ marginTop: 12, gap: 14 }}>
                    {specialties.length ? (
                        <View>
                            <Text style={{ ...type.micro, color: palette.muted, letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: 8 }}>Best at</Text>
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                                {specialties.map(option => {
                                    const Icon = option.icon;
                                    return (
                                        <View key={option.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 9999, backgroundColor: palette.surface, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.3)' }}>
                                            <Icon size={14} color={palette.accent} />
                                            <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: palette.ink }}>{option.label}</Text>
                                        </View>
                                    );
                                })}
                            </View>
                        </View>
                    ) : null}
                    {firstGathering || frequency ? (
                        <View style={{ flexDirection: 'row', gap: 10 }}>
                            {firstGathering ? (
                                <View style={{ flex: 1, backgroundColor: palette.surface, borderRadius: 14, padding: 12 }}>
                                    <Text style={{ ...type.micro, color: palette.muted, letterSpacing: 0.6, textTransform: 'uppercase' }}>First gathering</Text>
                                    <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: palette.ink, marginTop: 4 }}>{firstGathering}</Text>
                                </View>
                            ) : null}
                            {frequency ? (
                                <View style={{ flex: 1, backgroundColor: palette.surface, borderRadius: 14, padding: 12 }}>
                                    <Text style={{ ...type.micro, color: palette.muted, letterSpacing: 0.6, textTransform: 'uppercase' }}>How often</Text>
                                    <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: palette.ink, marginTop: 4 }}>{frequency}</Text>
                                </View>
                            ) : null}
                        </View>
                    ) : null}
                    {application?.location_full || application?.location ? (
                        <View>
                            <Text style={{ ...type.micro, color: palette.muted, letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: 4 }}>Where you'll host</Text>
                            <Text style={{ ...type.body, color: palette.bodyText }}>{application.location_full || application.location}</Text>
                        </View>
                    ) : null}
                </View>
            ) : null}
        </View>
    );
}
