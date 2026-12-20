import React from 'react';
import { View, Text, TouchableOpacity, Pressable, Dimensions, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Calendar as CalendarIcon, MapPin, Plus, Users } from 'lucide-react-native';
import { format } from 'date-fns';
import { getDishImage } from '@/constants/Images';
import { formatPotCountdownShort, isPotCountdownActive } from '@/lib/countdown';
import { palette, type, fonts } from '@/constants/theme';
import { cardCurrencyLabel } from '@/lib/money';
import { SESSION_SERVING_CAP } from '@/lib/schedule';
import HeartButton from '@/components/HeartButton';
import LandscapePhoto from '@/components/LandscapePhoto';
import SeatStack from '@/components/SeatStack';
import { useListingGuests } from '@/lib/useListingGuests';
import AnimatedHeartOverlay from '@/components/AnimatedHeartOverlay';
import { CONTENT_W, IS_TABLET } from '@/lib/layout';
import { isBookingClosed } from '@/lib/eventTiming';
import StoolIcon from '@/components/StoolIcon';
import PulseBadge from '@/components/PulseBadge';
import { tidyTitle } from '@/lib/tidyTitle';

const width = CONTENT_W;
// On an iPad the big cards sit two to a row (the Home list wraps them), so each is half the screen.
const cardWidth = IS_TABLET ? width / 2 : width;

// The photo is sized from the phone's height so the top of the next card always peeks in under this one (a hint to scroll).
// Measured on an iPhone Pro Max: the first card of a section starts ~236pt below the top safe area (header, search, chips,
// section title), the tab bar takes ~54pt above the bottom safe area, the first two cards are 24pt apart, and the card without its photo
// is ~233pt tall. The photo gets whatever is left after a 56pt peek, between 178 (small phones) and 238 (the full size).
const PEEK = 56;
const ABOVE_CARD = 236;
const TAB_BAR = 54;
const CARD_GAP = 24;
const CARD_WITHOUT_PHOTO = 233;
export function cardPhotoHeight(screenHeight: number, safeTop: number, safeBottom: number): number {
    if (IS_TABLET) return 238;
    const room = screenHeight - safeTop - ABOVE_CARD - safeBottom - TAB_BAR - CARD_GAP - PEEK - CARD_WITHOUT_PHOTO;
    return Math.round(Math.max(178, Math.min(238, room)));
}

type Props = {
    /** a listing row from Supabase, with its `profiles` join */
    item: any;
    saved: boolean;
    onToggleSaved: () => void;
    /** true while the "liked" heart animation should play over the photo */
    animatingLike?: boolean;
    onPress: () => void;
    marginBottom?: number;
};

// STYLE 2 — the readability layout: big landscape photo, title and date left with the price right, then a "Book a Seat" button, then the guest chips, seats-left pill and a "View Details" link.
export default function EventCardStyle2({ item, saved, onToggleSaved, animatingLike = false, onPress, marginBottom = 36 }: Props) {
    const guests = useListingGuests(item.id);
    const { height: screenHeight } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const photoHeight = cardPhotoHeight(screenHeight, insets.top, insets.bottom);
    return (
        <View
            style={{
                width: IS_TABLET ? '50%' : undefined,
                marginHorizontal: IS_TABLET ? 0 : 16,
                paddingHorizontal: IS_TABLET ? 12 : 0,
                marginBottom,
                shadowColor: palette.ink,
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: 0.26,
                shadowRadius: 20,
                elevation: 8,
            }}
        >
              <Pressable
                onPress={() => onPress()}
                style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.97 : 1 }] })}
              >
                <View style={{ backgroundColor: palette.surface, borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.35)' }}>
                  {/* the photo height comes from the screen (cardPhotoHeight above) so the next card peeks in under it */}
                  <LandscapePhoto source={getDishImage(item.title || item.name, item.image)} ratio={(cardWidth - 34) / photoHeight}>
                    <HeartButton saved={saved} onPress={() => onToggleSaved()} size={36} iconSize={18} style={{ position: 'absolute', top: 10, right: 10 }} />
                    <AnimatedHeartOverlay visible={animatingLike} />
                {!!item.order_deadline && isPotCountdownActive(item.order_deadline) && (
                    <PulseBadge active={new Date(item.order_deadline).getTime() - Date.now() < 7 * 86400000 /* "6d left" or less, not "14d left" */} style={{ position: 'absolute', top: 12, left: 12, backgroundColor: palette.accent, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 9999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' }}>
                        <Text style={{ fontFamily: fonts.extrabold, fontSize: 12, color: 'white' }}>{formatPotCountdownShort(item.order_deadline)}</Text>
                    </PulseBadge>
                )}
                  </LandscapePhoto>

                  <View style={{ paddingHorizontal: 14, paddingBottom: 12, paddingTop: 0 }}>
                  {/* Where, above the title */}
                  {!!item.location_text?.trim() && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 11 }}>
                      <MapPin size={12} color={palette.accent} strokeWidth={2.25} />
                      <Text style={{ ...type.meta, fontSize: 11.5, lineHeight: 15, fontFamily: fonts.medium, color: palette.bodyText, flex: 1, minWidth: 0 }} numberOfLines={1} ellipsizeMode="tail">{item.location_text.trim()}</Text>
                    </View>
                  )}
                  {/* Title left, price right */}
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginTop: item.location_text?.trim() ? 12 : 8 }}>
                    {/* Title with the date right under it, on the left; the price sits beside them */}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ fontFamily: fonts.bold, fontSize: 20, lineHeight: 26, color: palette.accent }} numberOfLines={2} ellipsizeMode="tail">{tidyTitle(item.title || item.name)}</Text>
                      {!!item.order_deadline && (
                        <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 9999, backgroundColor: '#FFF1EC', borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.35)' }}>
                          <CalendarIcon size={14} color={palette.accent} strokeWidth={2.25} />
                          <Text style={{ ...type.body, fontSize: 13, lineHeight: 18, fontFamily: fonts.semibold, color: palette.ink, flexShrink: 1 }}>
                            {format(new Date(item.order_deadline), "EEE, MMM d '•' h:mm a")}
                          </Text>
                        </View>
                      )}
                    </View>
                    <View style={{ alignItems: 'flex-end', minWidth: 70 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
                        <Text style={{ ...type.card, fontSize: 19, fontFamily: fonts.bold, color: palette.ink }}>{cardCurrencyLabel(item.currency)}</Text>
                        <Text style={{ ...type.hero, fontSize: 38, lineHeight: 44, fontFamily: fonts.bold, color: palette.ink }}>{item.price}</Text>
                      </View>
                      <Text style={{ ...type.meta, color: palette.bodyText }}>/seat</Text>
                    </View>
                  </View>

                  {/* Booking button, full width under the date */}
                  {!isBookingClosed(item) ? (
                    <TouchableOpacity
                      onPress={() => onPress()}
                      activeOpacity={0.85}
                      accessibilityLabel="Book a seat"
                      style={{ marginTop: 14, paddingVertical: 11, borderRadius: 10, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}
                    >
                      <Text style={{ ...type.body, fontSize: 14, lineHeight: 19, fontFamily: fonts.semibold, color: 'white' }} numberOfLines={1}>Book a Seat</Text>
                    </TouchableOpacity>
                  ) : (
                    <View style={{ marginTop: 14, paddingVertical: 11, borderRadius: 10, backgroundColor: '#EADBD3', alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ ...type.body, fontSize: 14, lineHeight: 19, fontFamily: fonts.semibold, color: palette.muted }} numberOfLines={1}>{item.portions_available === 0 ? 'Fully booked' : 'Booking closed'}</Text>
                    </View>
                  )}

                  {/* Who is coming (left, the people icon instead of faces) and how many seats are left (right) */}
                  {(() => {
                    const total = SESSION_SERVING_CAP;
                    const left = Math.max(0, item.portions_available ?? total);
                    const taken = Math.max(0, total - left);
                    const urgent = left > 0 && left <= 2;
                    const bold = { fontFamily: fonts.bold, color: palette.ink } as const;
                    const first = guests[0]?.name;
                    const second = guests[1]?.name;
                    const others = Math.max(0, taken - 2);
                    return (
                      <View style={{ marginTop: 12, paddingTop: 14, borderTopWidth: 1, borderTopColor: 'rgba(219,193,184,0.6)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                        {/* The people */}
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                          {guests.length === 0 && taken === 0 ? (
                            <View style={{ width: 32, height: 32, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#A89289', alignItems: 'center', justifyContent: 'center' }}>
                              <Plus size={16} color="#8A7269" />
                            </View>
                          ) : guests.length === 0 ? (
                            // Someone booked but we have no face to show: a people icon instead of a "+1" bubble
                            <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: '#EADBD3', alignItems: 'center', justifyContent: 'center' }}>
                              <Users size={16} color={palette.muted} strokeWidth={2} />
                            </View>
                          ) : (
                            <SeatStack id={item.id} guests={guests} booked={taken} size={32} maxFaces={3} overlapPx={14} />
                          )}
                          <Text style={{ ...type.body, fontFamily: fonts.regular, color: palette.bodyText, flex: 1, minWidth: 0 }} numberOfLines={2}>
                            {left === 0
                              ? <><Text style={bold}>{taken} guests</Text> going</>
                              : guests.length === 0 && taken === 0
                                ? <><Text style={bold}>Be the first</Text> at the table</>
                                : guests.length >= 2
                                  ? <><Text style={bold}>{first}</Text>, <Text style={bold}>{second}</Text>{others > 0 ? ` & ${others} other${others === 1 ? '' : 's'}` : ''} going</>
                                  : guests.length === 1
                                    ? <><Text style={bold}>{first}</Text> is going · be next</>
                                    : <><Text style={bold}>{taken} guest{taken === 1 ? '' : 's'}</Text> going</>}
                          </Text>
                        </View>

                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                          <StoolIcon size={16} color={palette.accent} strokeWidth={1.8} />
                          <Text style={{ ...type.meta, fontFamily: urgent || left === 0 ? fonts.bold : fonts.semibold, color: urgent ? palette.accent : palette.muted }}>
                            {left === 0 ? 'Table full' : urgent ? `Only ${left} seat${left === 1 ? '' : 's'} left` : `${left} seats left`}
                          </Text>
                        </View>
                      </View>
                    );
                  })()}
                  </View>
                </View>
              </Pressable>
        </View>
    );
}
