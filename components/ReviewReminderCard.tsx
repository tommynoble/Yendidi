import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { Star, X } from 'lucide-react-native';
import { Image } from '@/components/AppImage';
import { getDishImage } from '@/constants/Images';
import { palette, type, fonts } from '@/constants/theme';
import type { PendingReview } from '@/lib/usePendingReviews';

// "How was it?" at the top of the Seats tab, for a finished table the guest hasn't reviewed. Tapping a star opens the
// booking with the review sheet already showing that many stars; the X hides this reminder.
export default function ReviewReminderCard({ item, more, onDismiss }: { item: PendingReview; more: number; onDismiss: () => void }) {
    const router = useRouter();
    return (
        <View style={{ marginHorizontal: 20, marginBottom: 28, backgroundColor: palette.card, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.35)', shadowColor: palette.ink, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.1, shadowRadius: 10, elevation: 3 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12 }}>
                <Image source={getDishImage(item.title, item.image)} style={{ width: 84, height: 84, borderRadius: 14, backgroundColor: palette.canvas }} contentFit="cover" />
                <View style={{ flex: 1, paddingRight: 18 }}>
                    <Text style={{ ...type.micro, fontFamily: fonts.bold, color: palette.accent, letterSpacing: 0.8 }}>{item.draftRating ? 'FINISH YOUR REVIEW' : 'RATE YOUR TABLE'}</Text>
                    <Text numberOfLines={2} style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink, marginTop: 2 }}>How was {item.title}?</Text>
                    <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
                        {[1, 2, 3, 4, 5].map((n) => (
                            <TouchableOpacity
                                key={n}
                                onPress={() => router.push(`/order/${item.orderId}?rate=${n}`)}
                                hitSlop={{ top: 8, bottom: 8, left: 3, right: 3 }}
                                accessibilityRole="button"
                                accessibilityLabel={`${n} star${n === 1 ? '' : 's'}`}
                            >
                                <Star size={26} color={palette.accent} strokeWidth={1.75} fill={n <= item.draftRating ? palette.accent : 'transparent'} />
                            </TouchableOpacity>
                        ))}
                    </View>
                </View>
            </View>
            {more > 0 && (
                <Text style={{ ...type.meta, color: palette.muted, paddingHorizontal: 14, paddingBottom: 10, marginTop: -4 }}>
                    {more} more {more === 1 ? 'table' : 'tables'} waiting for your review
                </Text>
            )}
            <TouchableOpacity
                onPress={onDismiss}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="Hide this reminder"
                style={{ position: 'absolute', top: 10, right: 10, width: 24, height: 24, borderRadius: 12, backgroundColor: palette.inkWash, alignItems: 'center', justifyContent: 'center' }}
            >
                <X size={14} color={palette.muted} />
            </TouchableOpacity>
        </View>
    );
}
