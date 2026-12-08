import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, Modal, Pressable, Alert, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { format } from 'date-fns';
import {
    ArrowLeft, BadgeCheck, ShieldCheck, Utensils, PartyPopper, Users, Plane, MapPin, Soup, Flame, CookingPot,
    Sparkles, ChevronRight, Eye, ChefHat, Stamp, Camera, X, Star, type LucideIcon,
} from 'lucide-react-native';
import { Image } from '@/components/AppImage';
import { supabase } from '@/lib/supabase';
import { useCurrentUserId } from '@/lib/useCurrentUserId';
import { palette, type, fonts } from '@/constants/theme';
import { GUEST_QUESTIONS, PRIVATE_QUESTION_ID } from '@/constants/guestQuestions';
import { loadPreferences, type GuestPreferences } from '@/lib/preferencesOnboarding';
import TasteProfile from '@/components/TasteProfile';
import SectionHeader from '@/components/SectionHeader';
import { pickAndUploadAvatar } from '@/lib/avatarUpload';

// A guest's "vibe page": who they are at the table. Opened from the card at the top of the Profile tab, and later from the faces
// of guests who book (hosts and other guests). Only PUBLIC things show to others: first name, photo, area, numbers and taste picks.
// Allergies and the table stamps (where they've eaten) only show on your own page.

const RING = [palette.accent, '#EE9272', '#FCD34D'] as const; // the brand ring from the Profile tab
const EDGE = 'rgba(194, 83, 39,0.35)';
const TINT = 'rgba(194, 83, 39,0.12)';
const STAMP_COLORS = [palette.accent, palette.ink, palette.muted];
const STAMP_ICONS: LucideIcon[] = [Utensils, Soup, Flame, CookingPot];
const STAMP_TILT = ['-5deg', '4deg', '-2deg', '6deg'];

const REVIEW_W = 280;
const FACT_ICONS: Record<string, LucideIcon> = { foods: Utensils, vibe: PartyPopper, company: Users, travel: Plane };
const FACT_LABELS: Record<string, string> = { foods: 'LOVES TO EAT', vibe: 'TABLE VIBE', company: 'LIKES DINING WITH', travel: 'TRAVEL' };

// A passport stamp for a table the guest joined: the area's name around a food icon, tilted like it was pressed by hand.
function TableStamp({ area, index }: { area: string; index: number }) {
    const color = STAMP_COLORS[index % STAMP_COLORS.length];
    const Icon = STAMP_ICONS[index % STAMP_ICONS.length];
    const round = index % 2 === 0;
    return (
        <View style={{ width: 118, height: 118, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: STAMP_TILT[index % STAMP_TILT.length] }] }}>
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: round ? 59 : 18, borderWidth: 2.5, borderColor: color, opacity: 0.85 }} />
            <View style={{ position: 'absolute', top: 7, left: 7, right: 7, bottom: 7, borderRadius: round ? 52 : 13, borderWidth: 1, borderStyle: 'dashed', borderColor: color, opacity: 0.6 }} />
            <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: fonts.extrabold, fontSize: 14, color, maxWidth: 92, textAlign: 'center' }}>{area}</Text>
            <Icon size={30} color={color} strokeWidth={1.75} style={{ marginVertical: 4 }} />
            <Text style={{ fontFamily: fonts.bold, fontSize: 9, letterSpacing: 1.5, color, opacity: 0.85 }}>YɛNDIDII</Text>
        </View>
    );
}

export default function GuestProfileScreen() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const me = useCurrentUserId();
    const isMe = !!me && me === id;
    const queryClient = useQueryClient();
    const { width: screenWidth } = useWindowDimensions();
    const [viewerOpen, setViewerOpen] = React.useState(false);
    const [uploading, setUploading] = React.useState(false);

    const { data: person, isLoading } = useQuery({
        queryKey: ['guest-profile', id],
        queryFn: async () => {
            const { data, error } = await supabase.from('profiles').select('*').eq('id', id).maybeSingle();
            if (error) throw error;
            return data as any;
        },
        enabled: !!id,
    });

    const { data: stats } = useQuery({
        queryKey: ['guest-public-stats', id, isMe],
        queryFn: async () => {
            const { data, error } = await supabase.rpc('guest_public_stats', { p_user_id: id });
            const row = !error ? (Array.isArray(data) ? data[0] : data) : null;
            if (row) return { tables: Number(row.tables_joined) || 0, reviews: Number(row.reviews_written) || 0 };
            // Until the database update is run: your own numbers can still be counted directly (others' can't).
            if (!isMe) return null;
            const [orders, reviews] = await Promise.all([
                supabase.from('orders').select('id', { count: 'exact', head: true }).eq('user_id', id).eq('status', 'Completed').eq('payment_status', 'success'),
                supabase.from('reviews').select('id', { count: 'exact', head: true }).eq('user_id', id),
            ]);
            return { tables: orders.count || 0, reviews: reviews.count || 0 };
        },
        enabled: !!id && !!me,
    });

    // Your own table stamps: the areas of the tables you've sat at. Only on your own page.
    const { data: stamps } = useQuery({
        queryKey: ['guest-stamps', id],
        queryFn: async () => {
            const { data } = await supabase
                .from('orders')
                .select('id, created_at, order_items (listings (title, location_text, order_deadline))')
                .eq('user_id', id)
                .eq('status', 'Completed')
                .order('created_at', { ascending: false })
                .limit(12);
            return (data || []).map((o: any) => {
                const first = (o.order_items || [])[0];
                const l = Array.isArray(first?.listings) ? first.listings[0] : first?.listings;
                const area = (l?.location_text || 'Accra').split(',')[0].trim();
                return { id: o.id as string, area, title: (l?.title as string) || 'A YɛnDidii table', when: format(new Date(l?.order_deadline || o.created_at), 'MMMM yyyy') };
            });
        },
        enabled: isMe,
    });

    // The reviews this person has written. Reviews are public (they show on every kitchen page). Kitchens and event titles
    // are fetched in one go each, not one query per review.
    const { data: reviews } = useQuery({
        queryKey: ['guest-reviews', id],
        queryFn: async () => {
            const { data, error } = await supabase
                .from('reviews')
                .select('id, rating, comment, created_at, cook_id, listing_id')
                .eq('user_id', id)
                .order('created_at', { ascending: false })
                .limit(20);
            if (error) throw error;
            const rows = (data || []) as any[];
            if (rows.length === 0) return [];
            const cookIds = [...new Set(rows.map((r) => r.cook_id).filter(Boolean))];
            const listingIds = [...new Set(rows.map((r) => r.listing_id).filter(Boolean))];
            const [cooksRes, listingsRes] = await Promise.all([
                cookIds.length ? supabase.from('profiles').select('id, full_name, kitchen_name, kitchen_image_url, avatar_url').in('id', cookIds).limit(cookIds.length) : Promise.resolve({ data: [] as any[] }),
                listingIds.length ? supabase.from('listings').select('id, title').in('id', listingIds).limit(listingIds.length) : Promise.resolve({ data: [] as any[] }),
            ]);
            const cooks = new Map(((cooksRes.data || []) as any[]).map((c) => [c.id, c]));
            const listings = new Map(((listingsRes.data || []) as any[]).map((l) => [l.id, l]));
            return rows.map((r) => {
                const cook: any = cooks.get(r.cook_id);
                return {
                    id: String(r.id),
                    rating: Number(r.rating) || 0,
                    comment: (r.comment as string | null)?.trim() || null,
                    when: format(new Date(r.created_at), 'MMMM yyyy'),
                    cookId: r.cook_id as string | null,
                    kitchen: cook?.kitchen_name || (cook?.full_name ? `${cook.full_name.split(' ')[0]}'s kitchen` : 'A YɛnDidii kitchen'),
                    image: (cook?.kitchen_image_url || cook?.avatar_url || null) as string | null,
                    listing: (listings.get(r.listing_id) as any)?.title as string | undefined,
                };
            });
        },
        enabled: !!id,
        staleTime: 5 * 60 * 1000,
        refetchOnWindowFocus: false,
    });

    // Your own page includes your private allergies (from this phone or your account); others only ever get the public picks.
    const [ownPrefs, setOwnPrefs] = React.useState<GuestPreferences | null>(null);
    React.useEffect(() => {
        if (isMe) loadPreferences().then(setOwnPrefs);
    }, [isMe]);

    // Your own page is where the photo lives now: tap it to see it big and change it.
    const changePhoto = async () => {
        try {
            const url = await pickAndUploadAvatar(() => setUploading(true));
            if (!url) return;
            queryClient.setQueryData(['guest-profile', id], (old: any) => (old ? { ...old, avatar_url: url } : old));
            // the dashboard's top avatar and the tab bar read the profile under this key
            queryClient.invalidateQueries({ queryKey: ['profile', id] });
        } catch (e: any) {
            Alert.alert('Upload failed', e?.message || 'Could not change your photo.');
        } finally {
            setUploading(false);
        }
    };
    const onAvatarPress = () => {
        if (!isMe) return;
        if (person?.avatar_url) setViewerOpen(true);
        else changePhoto();
    };

    if (isLoading || !person) {
        return (
            <View style={{ flex: 1, backgroundColor: palette.canvas, alignItems: 'center', justifyContent: 'center' }}>
                {isLoading ? <ActivityIndicator color={palette.accent} /> : <Text style={{ ...type.body, color: palette.muted }}>This profile isn't available.</Text>}
            </View>
        );
    }

    const taste: GuestPreferences = isMe && ownPrefs ? ownPrefs : (person.taste_profile || {});
    const firstName = (person.full_name || '').trim().split(' ')[0] || 'Guest';
    const verified = !!person.id_verified;
    const isHost = person.role === 'COOK' && person.cook_application_status === 'approved';
    const joined = person.created_at ? new Date(person.created_at) : null;
    const monthsHere = joined ? Math.max(1, Math.round((Date.now() - joined.getTime()) / (30.44 * 24 * 3600 * 1000))) : 1;
    const timeStat = monthsHere >= 12
        ? { value: String(Math.floor(monthsHere / 12)), label: `${Math.floor(monthsHere / 12) === 1 ? 'Year' : 'Years'} on YɛnDidii` }
        : { value: String(monthsHere), label: `${monthsHere === 1 ? 'Month' : 'Months'} on YɛnDidii` };

    const publicSteps = GUEST_QUESTIONS.filter((q) => q.id !== PRIVATE_QUESTION_ID);
    const facts = publicSteps
        .filter((q) => taste[q.id]?.length)
        .map((q) => ({
            id: q.id,
            Icon: FACT_ICONS[q.id] ?? Sparkles,
            label: FACT_LABELS[q.id] ?? q.title,
            value: q.options.filter((o) => taste[q.id].includes(o.id)).map((o) => o.label).join(', '),
        }));
    // The rows of the About card: taste answers, then identity and hosting. Never allergies: this is the public profile,
    // and dietary needs only ever go to the hosts a guest books with.
    type AboutRow = { id: string; Icon: LucideIcon; label: string; value: string; note?: string; onPress?: () => void; action?: boolean };
    const aboutRows: AboutRow[] = facts.map((f) => ({ id: f.id, Icon: f.Icon, label: f.label, value: f.value }));
    if (verified) aboutRows.push({ id: 'verified', Icon: ShieldCheck, label: 'IDENTITY', value: 'Verified' });
    else if (isMe) aboutRows.push({ id: 'verify', Icon: ShieldCheck, label: 'IDENTITY', value: 'Verify your identity', note: 'Hosts welcome verified guests first.', onPress: () => router.push('/onboarding/id-verification'), action: true });
    if (isHost) aboutRows.push({ id: 'host', Icon: ChefHat, label: 'ALSO HOSTS', value: person.kitchen_name || `${firstName}'s kitchen`, onPress: () => router.push(`/cook/${person.id}`) });

    const answered = GUEST_QUESTIONS.filter((q) => taste[q.id]?.length).length;
    const firstOpen = Math.max(0, GUEST_QUESTIONS.findIndex((q) => !taste[q.id]?.length));

    const statRow = (value: string, label: string, last?: boolean) => (
        <View style={{ paddingVertical: 10, borderBottomWidth: last ? 0 : 1, borderBottomColor: 'rgba(194, 83, 39,0.18)' }}>
            <Text style={{ fontFamily: fonts.extrabold, fontSize: 24, lineHeight: 28, color: palette.ink }}>{value}</Text>
            <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: palette.bodyText }}>{label}</Text>
        </View>
    );
    const divider = <View style={{ height: 1, backgroundColor: 'rgba(86,66,59,0.15)', marginVertical: 24 }} />;

    return (
        <View style={{ flex: 1, backgroundColor: palette.canvas }}>
            {/* Your photo, big, with a way to change it; tap the dark area to close */}
            <Modal visible={viewerOpen} transparent animationType="fade" onRequestClose={() => setViewerOpen(false)}>
                <Pressable onPress={() => setViewerOpen(false)} accessibilityLabel="Close photo" style={{ flex: 1, backgroundColor: 'rgba(18, 16, 15, 0.94)', alignItems: 'center', justifyContent: 'center', paddingBottom: 90 }}>
                    {!!person.avatar_url && (
                        <Image source={{ uri: person.avatar_url }} style={{ width: screenWidth * 0.7, height: screenWidth * 0.7, borderRadius: screenWidth * 0.35 }} contentFit="cover" />
                    )}
                    <View style={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + 28, flexDirection: 'row', justifyContent: 'center', gap: 36 }}>
                        <TouchableOpacity onPress={() => { setViewerOpen(false); changePhoto(); }} accessibilityRole="button" accessibilityLabel="Change photo" style={{ alignItems: 'center', gap: 8 }}>
                            <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}>
                                <Camera size={24} color="white" />
                            </View>
                            <Text style={{ ...type.body, fontFamily: fonts.semibold, color: 'white' }}>Change photo</Text>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => setViewerOpen(false)} accessibilityRole="button" accessibilityLabel="Close" style={{ alignItems: 'center', gap: 8 }}>
                            <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}>
                                <X size={24} color="white" />
                            </View>
                            <Text style={{ ...type.body, fontFamily: fonts.semibold, color: 'white' }}>Close</Text>
                        </TouchableOpacity>
                    </View>
                </Pressable>
            </Modal>

            {/* Top bar */}
            <View style={{ paddingTop: insets.top + 6, paddingHorizontal: 20, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <TouchableOpacity onPress={() => router.back()} accessibilityLabel="Back" style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: palette.inkWash, alignItems: 'center', justifyContent: 'center' }}>
                    <ArrowLeft size={22} color={palette.ink} />
                </TouchableOpacity>
                {isMe && (
                    <TouchableOpacity onPress={() => router.push('/onboarding/preferences?edit=1')} accessibilityRole="button" accessibilityLabel="Edit your profile" style={{ paddingHorizontal: 18, height: 42, borderRadius: 21, backgroundColor: palette.inkWash, alignItems: 'center', justifyContent: 'center' }}>
                        <Text style={{ ...type.body, fontFamily: fonts.bold, color: palette.ink }}>Edit</Text>
                    </TouchableOpacity>
                )}
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: insets.bottom + 48 }}>
                {/* Identity card: photo, name and area on the left; the numbers stacked on the right */}
                <View style={{ backgroundColor: palette.card, borderRadius: 28, shadowColor: palette.ink, shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.12, shadowRadius: 20, elevation: 6 }}>
                    <View style={{ borderRadius: 28, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', paddingVertical: 22, paddingHorizontal: 18 }}>
                        <View pointerEvents="none" style={{ position: 'absolute', top: -60, left: -50, width: 200, height: 200, borderRadius: 100, backgroundColor: TINT }} />
                        <View style={{ flex: 1.1, alignItems: 'center' }}>
                            <TouchableOpacity onPress={onAvatarPress} disabled={!isMe} activeOpacity={0.85} accessibilityRole={isMe ? 'button' : undefined} accessibilityLabel={isMe ? 'Your photo, tap to view or change it' : undefined} style={{ width: 112, height: 112 }}>
                                <LinearGradient colors={RING} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={{ width: 112, height: 112, borderRadius: 56 }} />
                                <View style={{ position: 'absolute', top: 4, left: 4, right: 4, bottom: 4, borderRadius: 52, borderWidth: 3, borderColor: palette.card, overflow: 'hidden', backgroundColor: palette.canvas, alignItems: 'center', justifyContent: 'center' }}>
                                    {uploading ? (
                                        <ActivityIndicator color={palette.accent} />
                                    ) : person.avatar_url ? (
                                        <Image source={{ uri: person.avatar_url }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                                    ) : (
                                        <Text style={{ fontFamily: fonts.extrabold, fontSize: 40, color: palette.accent }}>{firstName.charAt(0).toUpperCase()}</Text>
                                    )}
                                </View>
                                {verified && (
                                    <View style={{ position: 'absolute', right: 0, bottom: 2, width: 32, height: 32, borderRadius: 16, backgroundColor: palette.card, alignItems: 'center', justifyContent: 'center' }}>
                                        <BadgeCheck size={28} color="white" fill={palette.accent} />
                                    </View>
                                )}
                                {isMe && (
                                    <View style={{ position: 'absolute', left: 2, bottom: 4, width: 30, height: 30, borderRadius: 15, backgroundColor: palette.ink, borderWidth: 2.5, borderColor: palette.card, alignItems: 'center', justifyContent: 'center' }}>
                                        <Camera size={13} color="white" />
                                    </View>
                                )}
                            </TouchableOpacity>
                            <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: fonts.extrabold, fontSize: 28, lineHeight: 34, color: palette.ink, marginTop: 12 }}>{firstName}</Text>
                            {!!person.location && (
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2, maxWidth: '100%' }}>
                                    <MapPin size={12} color={palette.accent} strokeWidth={2.25} />
                                    <Text numberOfLines={1} style={{ ...type.meta, color: palette.muted, flexShrink: 1 }}>{person.location}</Text>
                                </View>
                            )}
                            <View style={{ marginTop: 10, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 9999, backgroundColor: palette.accent }}>
                                <Text style={{ ...type.micro, fontFamily: fonts.bold, color: 'white', letterSpacing: 0.6 }}>{isHost ? 'HOST & GUEST' : 'GUEST MEMBER'}</Text>
                            </View>
                        </View>
                        <View style={{ flex: 1, paddingLeft: 16 }}>
                            {statRow(stats ? String(stats.tables) : '–', stats?.tables === 1 ? 'Table joined' : 'Tables joined')}
                            {statRow(stats ? String(stats.reviews) : '–', stats?.reviews === 1 ? 'Review' : 'Reviews')}
                            {statRow(timeStat.value, timeStat.label, true)}
                        </View>
                    </View>
                </View>

                {/* About: the taste answers as rows in a warm card, styled like When/Where on the event page */}
                {aboutRows.length > 0 && (
                    <View style={{ backgroundColor: palette.card, borderRadius: 16, paddingHorizontal: 14, marginTop: 20 }}>
                        {aboutRows.map((r, i) => {
                            const body = (
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 }}>
                                    <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: TINT }}>
                                        <r.Icon size={18} color={palette.accent} strokeWidth={2.25} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={{ ...type.micro, fontFamily: fonts.bold, color: palette.accent, letterSpacing: 0.8, marginBottom: 2 }}>{r.label}</Text>
                                        <Text style={{ ...type.body, fontFamily: fonts.semibold, color: r.action ? palette.accent : palette.ink }}>{r.value}</Text>
                                        {!!r.note && <Text style={{ ...type.meta, color: palette.muted, marginTop: 2 }}>{r.note}</Text>}
                                    </View>
                                    {!!r.onPress && <ChevronRight size={18} color={palette.accent} />}
                                </View>
                            );
                            return (
                                <React.Fragment key={r.id}>
                                    {i > 0 && <View style={{ height: 1, marginLeft: 52, backgroundColor: 'rgba(194, 83, 39,0.15)' }} />}
                                    {r.onPress ? <TouchableOpacity onPress={r.onPress} activeOpacity={0.7} accessibilityRole="button">{body}</TouchableOpacity> : body}
                                </React.Fragment>
                            );
                        })}
                    </View>
                )}

                {!!person.bio?.trim() && !isHost && (
                    <Text style={{ ...type.body, fontSize: 15, lineHeight: 23, color: palette.bodyText, marginTop: 20 }}>{person.bio.trim()}</Text>
                )}

                {/* Your taste profile isn't finished: pick up where you left off */}
                {isMe && answered < GUEST_QUESTIONS.length && (
                    <TouchableOpacity
                        onPress={() => router.push(`/onboarding/preferences?edit=1&start=${firstOpen}`)}
                        activeOpacity={0.85}
                        style={{ marginTop: 24, borderRadius: 18, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: palette.accent }}
                    >
                        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' }}>
                            <Sparkles size={20} color="white" />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={{ ...type.body, fontFamily: fonts.bold, color: 'white' }}>{answered === 0 ? 'Tell hosts what you love' : 'Finish your taste profile'}</Text>
                            <Text style={{ ...type.meta, color: 'rgba(255,255,255,0.92)', marginTop: 1 }}>{answered} of {GUEST_QUESTIONS.length} answered · helps hosts plan your night</Text>
                        </View>
                        <ChevronRight size={20} color="white" />
                    </TouchableOpacity>
                )}

                {divider}

                {/* Table stamps: your own food passport, one stamp per table you've sat at */}
                {isMe && (
                    <>
                        <Text style={{ ...type.hero, color: palette.ink }}>My table stamps</Text>
                        <Text style={{ ...type.meta, color: palette.muted, marginTop: 2, marginBottom: 18 }}>One for every table you've sat at. Only you see these.</Text>
                        {stamps && stamps.length > 0 ? (
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 22 }}>
                                {stamps.map((s, i) => (
                                    <View key={s.id} style={{ width: 132, alignItems: 'center' }}>
                                        <TableStamp area={s.area} index={i} />
                                        <Text numberOfLines={2} style={{ ...type.meta, fontFamily: fonts.semibold, color: palette.ink, textAlign: 'center', marginTop: 12 }}>{s.title}</Text>
                                        <Text style={{ ...type.micro, fontFamily: fonts.medium, color: palette.muted, marginTop: 2 }}>{s.when}</Text>
                                    </View>
                                ))}
                            </ScrollView>
                        ) : (
                            <TouchableOpacity onPress={() => router.push('/(tabs)')} activeOpacity={0.85} style={{ flexDirection: 'row', alignItems: 'center', gap: 16, padding: 16, borderRadius: 20, borderWidth: 1.5, borderStyle: 'dashed', borderColor: EDGE }}>
                                <View style={{ width: 64, height: 64, borderRadius: 32, borderWidth: 2, borderStyle: 'dashed', borderColor: palette.accent, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-8deg' }] }}>
                                    <Stamp size={26} color={palette.accent} strokeWidth={1.75} />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink }}>Your first stamp is waiting</Text>
                                    <Text style={{ ...type.meta, color: palette.muted, marginTop: 2 }}>Book a seat at a table and it lands here after dinner.</Text>
                                </View>
                                <ChevronRight size={18} color={palette.accent} />
                            </TouchableOpacity>
                        )}
                        {divider}
                    </>
                )}

                {/* Taste chips: the public picks only (TasteProfile shows allergies only when they're passed in, and they never are here) */}
                <View style={{ gap: 16 }}>
                    <SectionHeader inset={false} spacing={0} title={isMe ? 'My Taste' : `${firstName}'s Taste`} subtitle="Food, vibe and company they love at the table" />
                    <View style={{ backgroundColor: palette.card, borderRadius: 16, padding: 16 }}>
                        <TasteProfile
                            taste={taste}
                            emptyText={isMe ? 'Tell us what you love to eat so hosts know who is joining the table.' : `${firstName} hasn't shared their taste yet.`}
                        />
                    </View>
                </View>
                {divider}

                {/* Their reviews of the tables they've joined. Nothing at all shows until they've written one. */}
                {!!reviews && reviews.length > 0 && (
                    <>
                        <View style={{ gap: 16 }}>
                            <SectionHeader
                                inset={false}
                                spacing={0}
                                title={isMe ? 'My Reviews' : `${firstName}'s Reviews`}
                                subtitle={isMe ? "What you've said about the tables you joined" : `What ${firstName} said about the tables they joined`}
                                badge={`${reviews.length}`}
                            />
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={REVIEW_W + 12} decelerationRate="fast" style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}>
                                {reviews.map((r) => (
                                    <TouchableOpacity
                                        key={r.id}
                                        onPress={() => r.cookId && router.push(`/cook/${r.cookId}`)}
                                        activeOpacity={0.85}
                                        accessibilityRole="button"
                                        accessibilityLabel={`Review of ${r.kitchen}, ${r.rating} stars`}
                                        style={{ width: REVIEW_W, backgroundColor: palette.card, borderRadius: 16, padding: 16, justifyContent: 'space-between', gap: 14 }}
                                    >
                                        <View style={{ gap: 8 }}>
                                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                                <View style={{ flexDirection: 'row', gap: 2 }}>
                                                    {[1, 2, 3, 4, 5].map((n) => <Star key={n} size={14} color={palette.accent} fill={n <= r.rating ? palette.accent : 'transparent'} />)}
                                                </View>
                                                <Text style={{ ...type.micro, fontFamily: fonts.medium, color: palette.muted }}>{r.when}</Text>
                                            </View>
                                            <Text numberOfLines={4} style={{ ...type.body, fontSize: 15, lineHeight: 22, color: palette.ink }}>
                                                {r.comment ? `“${r.comment}”` : `Gave ${r.kitchen} ${r.rating} out of 5.`}
                                            </Text>
                                        </View>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                            {r.image ? (
                                                <Image source={{ uri: r.image }} style={{ width: 38, height: 38, borderRadius: 10, borderWidth: 1, borderColor: EDGE }} contentFit="cover" />
                                            ) : (
                                                <View style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: TINT, alignItems: 'center', justifyContent: 'center' }}>
                                                    <ChefHat size={18} color={palette.accent} />
                                                </View>
                                            )}
                                            <View style={{ flex: 1 }}>
                                                <Text numberOfLines={1} style={{ ...type.cardTitleSmall, color: palette.ink }}>{r.kitchen}</Text>
                                                {!!r.listing && <Text numberOfLines={1} style={{ ...type.meta, color: palette.muted }}>{r.listing}</Text>}
                                            </View>
                                        </View>
                                    </TouchableOpacity>
                                ))}
                            </ScrollView>
                        </View>
                        {isMe && divider}
                    </>
                )}

                {isMe && (
                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                        <Eye size={14} color={palette.muted} style={{ marginTop: 2 }} />
                        <Text style={{ ...type.meta, color: palette.muted, flex: 1 }}>
                            This is your public profile: hosts and guests see your photo, first name, numbers, taste and reviews. Your allergies never show here, they only go to hosts you book. Your stamps stay with you.
                        </Text>
                    </View>
                )}
            </ScrollView>
        </View>
    );
}
