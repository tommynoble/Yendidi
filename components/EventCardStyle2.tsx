import React from 'react';
import { View, Text, TouchableOpacity, Pressable, Dimensions } from 'react-native';
import { Calendar as CalendarIcon, MapPin, Plus } from 'lucide-react-native';
import { format } from 'date-fns';
import { getDishImage } from '@/constants/Images';
import { formatPotCountdownShort, isPotCountdownActive } from '@/lib/countdown';
import { palette, type, fonts } from '@/constants/theme';
import { SESSION_SERVING_CAP } from '@/lib/schedule';
import HeartButton from '@/components/HeartButton';
import LandscapePhoto from '@/components/LandscapePhoto';
import SeatStack from '@/components/SeatStack';
import { useListingGuests } from '@/lib/useListingGuests';
import AnimatedHeartOverlay from '@/components/AnimatedHeartOverlay';
import { CONTENT_W, IS_TABLET } from '@/lib/layout';

const width = CONTENT_W;
// On an iPad the big cards sit two to a row (the Home list wraps them), so each is half the screen.
const cardWidth = IS_TABLET ? width / 2 : width;

// One dot per seat: filled when taken, outlined when open.
function SeatDots({ total, taken }: { total: number; taken: number }) {
    return (
        <View style={{ flexDirection: 'row', gap: 4 }}>
            {Array.from({ length: total }).map((_, i) => (
                <View key={i} style={{ width: 9, height: 9, borderRadius: 4.5, backgroundColor: i < taken ? '#8A7269' : 'transparent', borderWidth: 1.5, borderColor: i < taken ? '#8A7269' : '#B9A59C' }} />
            ))}
        </View>
    );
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

// STYLE 2 — the readability layout: big landscape photo, title left with the price right, description, date and
// location beside a "Book a Seat" button, then the guest chips, seats-left pill and a "View Details" link.
export default function EventCardStyle2({ item, saved, onToggleSaved, animatingLike = false, onPress, marginBottom = 36 }: Props) {
    const guests = useListingGuests(item.id);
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
                  {/* a shorter photo (210px at this width, was 300) so the next card peeks in under it */}
                  <LandscapePhoto source={getDishImage(item.title || item.name, item.image)} ratio={(cardWidth - 34) / 210}>
                    <HeartButton saved={saved} onPress={() => onToggleSaved()} size={36} iconSize={18} style={{ position: 'absolute', top: 10, right: 10 }} />
                    <AnimatedHeartOverlay visible={animatingLike} />
                {!!item.order_deadline && isPotCountdownActive(item.order_deadline) && (
                    <View style={{ position: 'absolute', top: 12, left: 12, backgroundColor: palette.accent, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 9999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' }}>
                        <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: 'white' }}>{formatPotCountdownShort(item.order_deadline)}</Text>
                    </View>
                )}
                  </LandscapePhoto>

                  <View style={{ paddingHorizontal: 14, paddingBottom: 12, paddingTop: 0 }}>
                  {/* Title left, price right */}
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginTop: 10 }}>
                    <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 21, lineHeight: 27, color: palette.accent }} numberOfLines={2} ellipsizeMode="tail">{item.title || item.name}</Text>
                    <View style={{ alignItems: 'flex-end', minWidth: 70 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
                        <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink }}>GH₵</Text>
                        <Text style={{ ...type.hero, fontFamily: fonts.bold, color: palette.ink }}>{item.price}</Text>
                      </View>
                      <Text style={{ ...type.meta, color: palette.bodyText }}>per seat</Text>
                    </View>
                  </View>

                  {!!item.description?.trim() && (
                    <Text style={{ ...type.body, fontFamily: fonts.medium, color: palette.bodyText, marginTop: 6 }} numberOfLines={2} ellipsizeMode="tail">{item.description.trim()}</Text>
                  )}

                  {/* When, where and the booking button */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 12 }}>
                    <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                      {!!item.order_deadline && (
                        <View style={{ flexDirection: 'row', alignItems: 'flex-start', alignSelf: 'stretch', gap: 6 }}>
                          <View style={{ marginTop: 2 }}><CalendarIcon size={16} color={palette.accent} strokeWidth={2.25} /></View>
                          <Text style={{ ...type.body, fontFamily: fonts.medium, color: palette.ink, flex: 1, minWidth: 0 }}>
                            {format(new Date(item.order_deadline), "EEE, MMM d '•' h:mm a")}
                          </Text>
                        </View>
                      )}
                      {!!item.location_text?.trim() && (
                        <View style={{ flexDirection: 'row', alignItems: 'flex-start', alignSelf: 'stretch', gap: 6 }}>
                          <View style={{ marginTop: 2 }}><MapPin size={16} color={palette.accent} strokeWidth={2.25} /></View>
                          <Text style={{ ...type.body, fontFamily: fonts.medium, color: palette.ink, flex: 1, minWidth: 0 }} numberOfLines={2} ellipsizeMode="tail">{item.location_text.trim()}</Text>
                        </View>
                      )}
                    </View>
                    {(item.portions_available ?? 1) > 0 ? (
                      <TouchableOpacity
                        onPress={() => onPress()}
                        activeOpacity={0.85}
                        accessibilityLabel="Book a seat"
                        style={{ paddingHorizontal: 22, paddingVertical: 9, borderRadius: 8, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}
                      >
                        <Text style={{ ...type.body, fontSize: 13, lineHeight: 18, fontFamily: fonts.semibold, color: 'white' }} numberOfLines={1}>Book a Seat</Text>
                      </TouchableOpacity>
                    ) : (
                      <View style={{ paddingHorizontal: 18, paddingVertical: 9, borderRadius: 8, backgroundColor: '#EADBD3', alignItems: 'center', justifyContent: 'center' }}>
                        <Text style={{ ...type.body, fontSize: 13, lineHeight: 18, fontFamily: fonts.semibold, color: palette.muted }} numberOfLines={1}>Fully booked</Text>
                      </View>
                    )}
                  </View>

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
                      <View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: 'rgba(219,193,184,0.6)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                        {/* The people */}
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                          {guests.length === 0 && taken === 0 ? (
                            <View style={{ width: 32, height: 32, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#A89289', alignItems: 'center', justifyContent: 'center' }}>
                              <Plus size={16} color="#8A7269" />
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

                        <View style={{ alignItems: 'flex-end', gap: 5 }}>
                          <SeatDots total={total} taken={taken} />
                          <Text style={{ ...type.meta, fontFamily: fonts.regular, color: palette.muted, textAlign: 'right' }}>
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
