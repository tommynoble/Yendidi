import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Animated, Easing, AccessibilityInfo, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, Check, PartyPopper, X } from 'lucide-react-native';
import { tapSelect, tapSuccess } from '@/lib/haptics';
import { celebrate } from '@/lib/celebrate';
import { getLocalUser } from '@/lib/currentUser';
import { supabase } from '@/lib/supabase';
import { LESSONS, loadAcademyProgress, markLessonDone, markAcademyComplete } from '@/lib/hostAcademy';
import { Pop, Rise, STEP_CARD } from '@/components/StepFlow';
import { palette, fonts, type } from '@/constants/theme';

// Host Academy: built exactly like Become a Host (same top bar, progress bar, card, choices and buttons), so it feels just as
// easy. Tips come in pairs: read two tips, then one quick question on each, then the next two, and so on. Every right
// answer gets a "Good job" so they know they're doing well. A wrong answer explains itself and lets them try again;
// nobody can fail. Each answered question is saved, so closing halfway picks up at the start of that pair.

type Step = { kind: 'learn' | 'quiz' | 'done'; lesson: number };

const TIPS_PER_ROUND = 2;

const STEPS: Step[] = [];
for (let start = 0; start < LESSONS.length; start += TIPS_PER_ROUND) {
    const round = LESSONS.slice(start, start + TIPS_PER_ROUND).map((_, i) => start + i);
    round.forEach(lesson => STEPS.push({ kind: 'learn', lesson }));
    round.forEach(lesson => STEPS.push({ kind: 'quiz', lesson }));
}
STEPS.push({ kind: 'done', lesson: LESSONS.length - 1 });

// Said after each right answer, so it feels like encouragement, not marking
// The boxes on each card arrive one after another, gently: they wait for the card to finish sliding in (BOX_START),
// then come in about a quarter of a second apart, so people can read the tip boxes 1, 2, 3 as they appear
const BOX_START = 200;
const BOX_GAP = 240;

const PRAISE = ['Good job!', 'Great work!', "You're doing great!", 'Nailed it!', 'Spot on!'];

export default function HostAcademyScreen() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const scrollRef = useRef<ScrollView>(null);
    const { height: screenHeight } = useWindowDimensions();
    const cardMinHeight = Math.min(520, Math.round(screenHeight * 0.55));

    const [userId, setUserId] = useState<string | null>(null);
    const [ready, setReady] = useState(false);
    const [step, setStep] = useState(0);
    const [picked, setPicked] = useState<number | null>(null);
    const [reduceMotion, setReduceMotion] = useState(false);
    // Their own name and kitchen, so the training talks to them, not at them
    const [firstName, setFirstName] = useState('');
    const [kitchenName, setKitchenName] = useState('');

    // Same motion as Become a Host: cards slide in, the bar fills smoothly; plus a small shake for a wrong answer
    const enter = useRef(new Animated.Value(1)).current;
    const direction = useRef(1);
    const jumping = useRef(false);
    const progress = useRef(new Animated.Value(0)).current;
    const shake = useRef(new Animated.Value(0)).current;

    // Start at the first lesson they haven't finished (from the top if they've done them all, to look back over them)
    useEffect(() => {
        let alive = true;
        AccessibilityInfo.isReduceMotionEnabled().then(v => alive && setReduceMotion(v)).catch(() => {});
        (async () => {
            const user = await getLocalUser();
            if (!alive) return;
            if (user) {
                setUserId(user.id);
                supabase
                    .from('profiles')
                    .select('full_name, kitchen_name')
                    .eq('id', user.id)
                    .maybeSingle()
                    .then(({ data }) => {
                        if (!alive || !data) return;
                        setFirstName((data.full_name || '').trim().split(' ')[0] || '');
                        setKitchenName((data.kitchen_name || '').trim());
                    });
                const done = await loadAcademyProgress(user.id);
                const next = LESSONS.findIndex(l => !done.includes(l.id));
                // Already answered some: start again at the first tip of the pair they were on
                if (alive && next > 0) {
                    const roundStart = next - (next % TIPS_PER_ROUND);
                    jumping.current = true;
                    setStep(STEPS.findIndex(s => s.kind === 'learn' && s.lesson === roundStart));
                }
            }
            if (alive) setReady(true);
        })();
        return () => {
            alive = false;
        };
    }, []);

    useEffect(() => {
        scrollRef.current?.scrollTo({ y: 0, animated: false });
        const target = Math.min(1, (step + 1) / (STEPS.length - 1));
        if (reduceMotion || jumping.current) {
            const wasJumping = jumping.current;
            jumping.current = false;
            progress.setValue(target);
            if (reduceMotion) {
                enter.setValue(1);
                return;
            }
            if (wasJumping) direction.current = 0;
        } else {
            Animated.timing(progress, { toValue: target, duration: 350, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
        }
        enter.setValue(0);
        Animated.timing(enter, { toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    }, [step, reduceMotion, enter, progress]);

    const current = STEPS[step];
    const lesson = LESSONS[current.lesson];
    const answeredRight = current.kind === 'quiz' && picked === lesson.correct;
    const answeredWrong = current.kind === 'quiz' && picked !== null && picked !== lesson.correct;

    const pickAnswer = (i: number) => {
        if (answeredRight) return;
        setPicked(i);
        if (i === lesson.correct) {
            tapSuccess();
            return;
        }
        tapSelect();
        if (reduceMotion) return;
        shake.setValue(0);
        Animated.sequence([
            Animated.timing(shake, { toValue: 1, duration: 60, useNativeDriver: true }),
            Animated.timing(shake, { toValue: -1, duration: 60, useNativeDriver: true }),
            Animated.timing(shake, { toValue: 1, duration: 60, useNativeDriver: true }),
            Animated.timing(shake, { toValue: 0, duration: 60, useNativeDriver: true }),
        ]).start();
    };

    const cardReady = current.kind !== 'quiz' || answeredRight;

    const goNext = async () => {
        if (!cardReady) return;
        tapSelect();
        if (current.kind === 'done') {
            router.back();
            return;
        }
        if (current.kind === 'quiz' && userId) {
            await markLessonDone(userId, lesson.id);
            if (current.lesson === LESSONS.length - 1) {
                await markAcademyComplete(userId);
                celebrate();
            }
        }
        setPicked(null);
        direction.current = 1;
        setStep(s => s + 1);
    };

    const goBack = () => {
        tapSelect();
        setPicked(null);
        direction.current = -1;
        setStep(s => Math.max(0, s - 1));
    };

    // ---- Card contents ----
    const renderLearn = () => {
        const Icon = lesson.icon;
        return (
            <View style={{ gap: 14 }}>
                {lesson.points.map((point, i) => (
                    <Rise key={point} delay={BOX_START + BOX_GAP * i} still={reduceMotion} gentle>
                        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14, padding: 16, borderRadius: 18, borderWidth: 1.5, borderColor: 'rgba(194, 83, 39, 0.3)', backgroundColor: palette.surface }}>
                            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: palette.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.18)' }}>
                                {i === 0 ? <Icon size={18} color={palette.accent} /> : <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: palette.accent }}>{i + 1}</Text>}
                            </View>
                            <Text style={{ ...type.body, fontSize: 15, lineHeight: 22, color: palette.ink, flex: 1, paddingTop: 2 }}>{point}</Text>
                        </View>
                    </Rise>
                ))}
            </View>
        );
    };

    // The same choice rows as Become a Host
    const renderQuiz = () => {
        const shakeX = shake.interpolate({ inputRange: [-1, 1], outputRange: [-8, 8] });
        return (
            <View>
                <View style={{ gap: 10 }}>
                    {lesson.answers.map((answer, i) => {
                        const isPicked = picked === i;
                        const right = isPicked && i === lesson.correct;
                        const wrong = isPicked && i !== lesson.correct;
                        return (
                            <Rise key={answer} delay={BOX_START + (BOX_GAP / 2) * i} still={reduceMotion} gentle>
                                <Animated.View style={wrong ? { transform: [{ translateX: shakeX }] } : undefined}>
                                    <Pop
                                        onPress={() => pickAnswer(i)}
                                        accessibilityRole="radio"
                                        accessibilityState={{ selected: isPicked }}
                                        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 18, borderWidth: isPicked ? 2 : 1.5, borderColor: right ? palette.accent : wrong ? palette.muted : 'rgba(194, 83, 39, 0.3)', backgroundColor: palette.surface, opacity: answeredRight && !right ? 0.5 : 1 }}
                                    >
                                        <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink, flex: 1 }}>{answer}</Text>
                                        <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: right ? palette.accent : palette.muted, backgroundColor: right ? palette.accent : palette.card }}>
                                            {right ? <Check size={15} color="#FFFFFF" strokeWidth={3.5} /> : wrong ? <X size={13} color={palette.muted} strokeWidth={3} /> : null}
                                        </View>
                                    </Pop>
                                </Animated.View>
                            </Rise>
                        );
                    })}
                </View>
                {answeredRight ? (
                    <Rise delay={0} still={reduceMotion}>
                        <Text style={{ ...type.body, fontFamily: fonts.semibold, color: palette.accent, marginTop: 16 }}>
                            {PRAISE[current.lesson % PRAISE.length].replace('!', firstName && current.lesson % 2 === 1 ? `, ${firstName}!` : '!')} {lesson.why}
                        </Text>
                    </Rise>
                ) : answeredWrong ? (
                    <Text style={{ ...type.body, color: palette.bodyText, marginTop: 16 }}>Not quite, and that's fine. {lesson.why} Have another go.</Text>
                ) : null}
            </View>
        );
    };

    const renderDone = () => (
        <View style={{ alignItems: 'center', paddingVertical: 12 }}>
            <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}>
                <PartyPopper size={40} color="#FFFFFF" strokeWidth={1.6} />
            </View>
            <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 24 }}>
                {LESSONS.map((l, i) => (
                    <Rise key={l.id} delay={100 + 80 * i} still={reduceMotion}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                            <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}>
                                <Check size={14} color="#FFFFFF" strokeWidth={3.5} />
                            </View>
                            <Text style={{ ...type.body, color: palette.ink, flex: 1 }}>{l.title}</Text>
                        </View>
                    </Rise>
                ))}
            </View>
        </View>
    );

    // Friendly, personal wording: tips, not exams. Nobody can fail, and every card says so in its own way.
    const yourKitchen = kitchenName || 'your kitchen';
    const coming = STEPS[step + 1];
    const startsRound = current.kind === 'learn' && current.lesson % TIPS_PER_ROUND === 0;
    const title = current.kind === 'learn'
        ? lesson.title
        : current.kind === 'quiz'
            ? lesson.question
            : firstName ? `You're all set, ${firstName}` : "You're all set";
    const subtitle = current.kind === 'learn'
        ? current.lesson === 0
            ? `${firstName ? `Hi ${firstName}! ` : ''}A few friendly tips to help ${yourKitchen} feel like home. No pressure, it only takes a few minutes.`
            : startsRound
                ? `You're doing great${firstName ? `, ${firstName}` : ''}! Keep going. Tip ${current.lesson + 1} of ${LESSONS.length}.`
                : `Tip ${current.lesson + 1} of ${LESSONS.length}. Just three things to keep in mind.`
        : current.kind === 'quiz'
            ? `Quick question on tip ${current.lesson + 1}. Take as many tries as you like.`
            : `Once ${yourKitchen} is approved, you can post your first gathering. Your guests are lucky to have you.`;
    const nextLabel = current.kind === 'done'
        ? 'Done'
        : current.kind === 'learn'
            ? coming?.kind === 'quiz' ? 'Quick question' : 'Next tip'
            : coming?.kind === 'done' ? 'Finish' : coming?.kind === 'learn' ? 'Next tip' : 'Next question';
    const shownCount = Math.min(step + 1, STEPS.length - 1);
    const cardOffset = enter.interpolate({ inputRange: [0, 1], outputRange: [28 * direction.current, 0] });
    const barWidth = progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }} edges={['top']}>
            {/* Top bar: close, title, and how far along (same as Become a Host) */}
            <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 14 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <TouchableOpacity
                        onPress={() => router.back()}
                        accessibilityLabel="Close the quick training"
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.inkWash }}
                    >
                        <X size={22} color={palette.ink} />
                    </TouchableOpacity>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 17, color: palette.ink }}>Quick training</Text>
                    <Text style={{ ...type.meta, color: palette.muted, width: 40, textAlign: 'right' }}>{current.kind === 'done' ? '' : `${shownCount}/${STEPS.length - 1}`}</Text>
                </View>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: palette.skeleton, marginTop: 14, overflow: 'hidden' }}>
                    <Animated.View style={{ height: '100%', width: barWidth, borderRadius: 3, backgroundColor: palette.accent }} />
                </View>
            </View>

            <ScrollView
                ref={scrollRef}
                style={{ flex: 1 }}
                contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20, paddingBottom: 24 }}
                showsVerticalScrollIndicator={false}
            >
                {ready ? (
                    <Animated.View style={[STEP_CARD, { minHeight: cardMinHeight, opacity: enter, transform: [{ translateX: cardOffset }] }]}>
                        <Text style={{ ...type.hero, color: palette.ink, textAlign: current.kind === 'done' ? 'center' : 'left' }}>{title}</Text>
                        <Text style={{ ...type.body, color: palette.bodyText, marginTop: 6, marginBottom: 20, textAlign: current.kind === 'done' ? 'center' : 'left' }}>{subtitle}</Text>
                        {/* key: each card starts fresh, so its own little animations play again */}
                        <View key={step}>{current.kind === 'learn' ? renderLearn() : current.kind === 'quiz' ? renderQuiz() : renderDone()}</View>
                    </Animated.View>
                ) : null}
            </ScrollView>

            {/* Bottom bar: Back and Next (same as Become a Host) */}
            <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 12, paddingBottom: insets.bottom + 12, backgroundColor: palette.canvas }}>
                {step > 0 && current.kind !== 'done' ? (
                    <Pop
                        onPress={goBack}
                        accessibilityLabel="Back"
                        style={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.surface, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.35)' }}
                    >
                        <ArrowLeft size={22} color={palette.ink} />
                    </Pop>
                ) : null}
                <View style={{ flex: 1 }}>
                    <Pop
                        onPress={goNext}
                        disabled={!cardReady}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: !cardReady }}
                        style={{ height: 56, borderRadius: 9999, alignItems: 'center', justifyContent: 'center', backgroundColor: cardReady ? palette.accent : palette.skeleton }}
                    >
                        <Text style={{ fontFamily: fonts.bold, fontSize: 17, color: '#FFFFFF' }}>{nextLabel}</Text>
                    </Pop>
                </View>
            </View>
        </SafeAreaView>
    );
}
