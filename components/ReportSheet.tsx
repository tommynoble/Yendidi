import React, { useState } from 'react';
import { View, Text, Modal, Pressable, TouchableOpacity, Alert } from 'react-native';
import { Ban, Flag } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { palette, type } from '@/constants/theme';
import { useCurrentUserId } from '@/lib/useCurrentUserId';
import { blockUser } from '@/lib/messaging';
import { CONTENT_REPORT_REASONS, reportContent, type ContentKind, type ContentReason } from '@/lib/contentReports';

type Props = {
    visible: boolean;
    onClose: () => void;
    kind: ContentKind;
    targetId: string;
    /** The host or guest who posted it: they can be blocked from here too. */
    ownerId?: string | null;
    ownerName?: string;
    /** Called after the owner is blocked, so the screen can leave. */
    onBlocked?: () => void;
};

const LABEL: Record<ContentKind, string> = { listing: 'this event', review: 'this review' };

// "Report" (and "Block") for an event listing or a review, the same bottom sheet as the chat screen. Signed-out people are sent to sign in.
export default function ReportSheet({ visible, onClose, kind, targetId, ownerId, ownerName, onBlocked }: Props) {
    const me = useCurrentUserId();
    const router = useRouter();
    const [step, setStep] = useState<'menu' | 'reason'>('menu');
    const close = () => { setStep('menu'); onClose(); };

    const needSignIn = () => {
        close();
        Alert.alert('Sign in to report', 'Please sign in so we can look into your report.', [
            { text: 'Not now', style: 'cancel' },
            { text: 'Sign in', onPress: () => router.push('/login') },
        ]);
    };

    const submit = async (reason: ContentReason) => {
        if (!me) return needSignIn();
        try {
            await reportContent({ me, kind, targetId, reportedUserId: ownerId, reason });
            close();
            Alert.alert('Thanks for telling us', "We review every report within 24 hours. You can also block this person so you don't see their content.");
        } catch {
            close();
            Alert.alert("Couldn't send the report", 'Please check your connection and try again.');
        }
    };

    const confirmBlock = () => {
        if (!me) return needSignIn();
        if (!ownerId || ownerId === me) return;
        close();
        Alert.alert(`Block ${ownerName || 'this person'}?`, "You won't see their events or be able to message each other.", [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Block',
                style: 'destructive',
                onPress: async () => {
                    try {
                        await blockUser(me, ownerId);
                        onBlocked?.();
                    } catch {
                        Alert.alert("Couldn't block", 'Please try again.');
                    }
                },
            },
        ]);
    };

    const row = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, paddingVertical: 14 };

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
            <Pressable onPress={close} style={{ flex: 1, backgroundColor: 'rgba(61,37,30,0.4)', justifyContent: 'flex-end' }}>
                <Pressable style={{ backgroundColor: palette.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 36 }}>
                    {step === 'reason' ? (
                        <>
                            <Text style={{ ...type.section, color: palette.ink, marginBottom: 4 }}>Report {LABEL[kind]}</Text>
                            <Text style={{ ...type.body, color: palette.muted, marginBottom: 12 }}>What's the problem?</Text>
                            {CONTENT_REPORT_REASONS.map((r) => (
                                <TouchableOpacity key={r.key} onPress={() => submit(r.key)} style={{ paddingVertical: 14, borderTopWidth: 1, borderTopColor: palette.inkWash }}>
                                    <Text style={{ ...type.card, color: palette.ink }}>{r.label}</Text>
                                </TouchableOpacity>
                            ))}
                        </>
                    ) : (
                        <>
                            <TouchableOpacity onPress={() => (me ? setStep('reason') : needSignIn())} style={row} accessibilityRole="button">
                                <Flag size={20} color={palette.ink} />
                                <Text style={{ ...type.card, color: palette.ink }}>Report {LABEL[kind]}</Text>
                            </TouchableOpacity>
                            {!!ownerId && ownerId !== me && (
                                <TouchableOpacity onPress={confirmBlock} style={{ ...row, borderTopWidth: 1, borderTopColor: palette.inkWash }} accessibilityRole="button">
                                    <Ban size={20} color={palette.accent} />
                                    <Text style={{ ...type.card, color: palette.accent }}>Block {ownerName || 'this person'}</Text>
                                </TouchableOpacity>
                            )}
                        </>
                    )}
                </Pressable>
            </Pressable>
        </Modal>
    );
}
