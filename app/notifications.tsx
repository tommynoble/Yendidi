import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { Image } from '@/components/AppImage';
import { ArrowLeft, Bell, Check, CheckCheck, Flame, Utensils, X } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { openConversationWithGuest } from '@/lib/messaging';
import { palette, fonts } from '@/constants/theme';
import { useNotificationFeed, type NotificationItem } from '@/lib/notificationFeed';
import ScreenHeader from '@/components/ScreenHeader';

// What each order status looks like: a small icon on the host's photo, in a colour that matches the news.
const GOOD = { color: 'white', bg: palette.accent };
const STATUS_LOOK: Record<string, { Icon: any; color: string; bg: string }> = {
  New: { Icon: Bell, ...GOOD },
  Accepted: { Icon: Check, ...GOOD },
  Cooking: { Icon: Flame, ...GOOD },
  Ready: { Icon: Utensils, ...GOOD },
  Completed: { Icon: CheckCheck, color: 'white', bg: palette.ink },
  Declined: { Icon: X, color: '#B3261E', bg: '#FDEDED' },
  Cancelled: { Icon: X, color: '#B3261E', bg: '#FDEDED' },
};
const lookFor = (status: string) => STATUS_LOOK[status] ?? { Icon: Bell, ...GOOD };

type HostActions = { busy: boolean; onAccept: (item: NotificationItem) => void; onDecline: (item: NotificationItem) => void; onMessage: (item: NotificationItem) => void };

const NotificationRow = React.memo(({ item, onPress, host, first }: { item: NotificationItem; onPress: (item: NotificationItem) => void; host?: HostActions; first?: boolean }) => {
  const { Icon, color, bg } = lookFor(item.status);
  const unread = item.unread;

  return (
    <TouchableOpacity
      onPress={() => onPress(item)}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${unread ? 'Unread. ' : ''}${item.title}. ${item.message}. ${item.time}`}
      style={{
        flexDirection: 'row',
        gap: 14,
        paddingHorizontal: 14,
        paddingVertical: 16,
        backgroundColor: unread ? 'rgba(194, 83, 39, 0.07)' : 'transparent',
      }}
    >
      {/* Inset line between rows in the same card (not above the first) */}
      {!first && <View style={{ position: 'absolute', top: 0, left: 76, right: 0, height: 1, backgroundColor: 'rgba(194, 83, 39,0.12)' }} />}

      {/* Host photo (or the status icon on its own) with a small status badge */}
      <View style={{ width: 48, height: 48 }}>
        {item.image ? (
          <Image source={{ uri: item.image }} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: palette.canvas, borderWidth: 1.5, borderColor: 'rgba(194, 83, 39,0.35)' }} contentFit="cover" />
        ) : (
          <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
            <Icon size={22} color={color} />
          </View>
        )}
        {item.image && (
          <View style={{ position: 'absolute', right: -4, bottom: -4, width: 22, height: 22, borderRadius: 11, backgroundColor: bg, borderWidth: 2, borderColor: palette.card, alignItems: 'center', justifyContent: 'center' }}>
            <Icon size={11} color={color} strokeWidth={3} />
          </View>
        )}
      </View>

      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text numberOfLines={1} style={{ flex: 1, fontFamily: fonts.bold, fontSize: 15, color: palette.ink }}>
            {item.title}
          </Text>
          <Text style={{ fontFamily: unread ? fonts.semibold : fonts.regular, fontSize: 12, color: unread ? palette.accent : palette.muted }}>{item.time}</Text>
          {unread && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: palette.accent }} />}
        </View>
        <Text numberOfLines={2} style={{ fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 19, color: unread ? palette.ink : palette.bodyText, marginTop: 3 }}>
          {item.message}
        </Text>

        {/* Host actions, right on the card: answer a new booking, or message the guest */}
        {host && item.orderId && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12, opacity: host.busy ? 0.6 : 1 }}>
            {item.status === 'New' && (
              <>
                <TouchableOpacity disabled={host.busy} onPress={() => host.onAccept(item)} accessibilityRole="button" accessibilityLabel="Accept booking" style={{ paddingHorizontal: 16, paddingVertical: 9, borderRadius: 9999, backgroundColor: palette.accent }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: '#FFFFFF' }}>Accept</Text>
                </TouchableOpacity>
                <TouchableOpacity disabled={host.busy} onPress={() => host.onDecline(item)} accessibilityRole="button" accessibilityLabel="Decline booking" style={{ paddingHorizontal: 16, paddingVertical: 9, borderRadius: 9999, borderWidth: 1.5, borderColor: palette.accent }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: palette.accent }}>Decline</Text>
                </TouchableOpacity>
              </>
            )}
            {!!item.guestId && (
              <TouchableOpacity disabled={host.busy} onPress={() => host.onMessage(item)} accessibilityRole="button" accessibilityLabel="Message guest" style={{ paddingHorizontal: 16, paddingVertical: 9, borderRadius: 9999, borderWidth: 1.5, borderColor: 'rgba(194, 83, 39, 0.45)' }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: palette.accent }}>Message guest</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
});

// A group of rows on one warm card, like Account Settings on the Profile tab
function Group({ items, onPress, host }: { items: NotificationItem[]; onPress: (item: NotificationItem) => void; host?: HostActions }) {
  return (
    <View style={{ marginHorizontal: 16, backgroundColor: palette.card, borderRadius: 20, overflow: 'hidden', shadowColor: palette.ink, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.06, shadowRadius: 10, elevation: 2 }}>
      {items.map((n, i) => <NotificationRow key={n.id} item={n} onPress={onPress} host={host} first={i === 0} />)}
    </View>
  );
}

function SectionLabel({ title, count }: { title: string; count?: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 24, paddingTop: 24, paddingBottom: 10 }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1.2, color: palette.muted, textTransform: 'uppercase' }}>{title}</Text>
      {!!count && (
        <View style={{ minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: '#FFFFFF' }}>{count}</Text>
        </View>
      )}
    </View>
  );
}

export default function NotificationsScreen() {
  const router = useRouter();
  const { items, unreadCount, mode, isLoading, markRead, markAllRead } = useNotificationFeed();

  // New (unread), then the rest split into this week and earlier
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const unread = items.filter((i) => i.unread);
  const thisWeek = items.filter((i) => !i.unread && i.createdAt.getTime() >= weekAgo);
  const earlier = items.filter((i) => !i.unread && i.createdAt.getTime() < weekAgo);

  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);

  const refreshAfterAnswer = () => {
    queryClient.invalidateQueries({ queryKey: ['notifications-orders'] });
    queryClient.invalidateQueries({ queryKey: ['orders-tab'] });
    queryClient.invalidateQueries({ queryKey: ['chef-stats'] });
  };

  const setStatus = async (item: NotificationItem, status: 'Accepted' | 'Cancelled') => {
    if (!item.orderId) return;
    setBusyId(item.orderId);
    try {
      const { error } = await supabase.from('orders').update({ status }).eq('id', item.orderId);
      if (error) throw error;
      markRead(item.id);
      refreshAfterAnswer();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not update this booking');
    } finally {
      setBusyId(null);
    }
  };

  // Same wording as the Orders tab, so answering from here or there feels the same.
  const hostActions: HostActions | undefined = mode === 'host' ? {
    busy: busyId !== null,
    onAccept: (item) => Alert.alert('Accept Booking', 'Confirm these seats and start preparing?', [
      { text: 'Not Yet', style: 'cancel' },
      { text: 'Accept', onPress: () => setStatus(item, 'Accepted') },
    ]),
    onDecline: (item) => Alert.alert('Decline Booking', 'This booking is already paid. Declining cancels it, and the guest is not refunded automatically yet, so message them to sort it out. Decline anyway?', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Decline', style: 'destructive', onPress: () => setStatus(item, 'Cancelled') },
    ]),
    onMessage: async (item) => {
      if (!item.guestId) return;
      try {
        markRead(item.id);
        const conversationId = await openConversationWithGuest(item.guestId);
        router.push(`/messages/${conversationId}`);
      } catch (err: any) {
        Alert.alert("Couldn't open the chat", err?.message || 'Please try again.');
      }
    },
  } : undefined;

  // A guest's update opens that booking's Seat details (why it was cancelled, the pass, directions); a host's opens Bookings.
  const open = (item: NotificationItem) => {
    markRead(item.id);
    if (mode === 'guest' && item.orderId) { router.push(`/order/${item.orderId}`); return; }
    router.push('/(tabs)/orders');
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette.canvas }}>
      <View style={{ flex: 1, backgroundColor: palette.canvas }}>
        {/* Same header as Messages, Seats and Watchlist */}
        <ScreenHeader
          title={mode === 'host' ? 'Host notifications' : 'Notifications'}
          subtitle={unreadCount > 0 ? `${unreadCount} unread` : "You're all caught up"}
          left={
            <TouchableOpacity onPress={() => router.back()} style={{ padding: 4 }} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="Back">
              <ArrowLeft size={24} color={palette.ink} />
            </TouchableOpacity>
          }
          right={unreadCount > 0 ? (
            <TouchableOpacity
              onPress={markAllRead}
              accessibilityRole="button"
              style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 9999, backgroundColor: palette.accent }}
            >
              <Text style={{ fontFamily: fonts.bold, fontSize: 12.5, color: 'white' }}>Mark all read</Text>
            </TouchableOpacity>
          ) : undefined}
        />

        {isLoading ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator size="large" color={palette.accent} />
          </View>
        ) : (
          <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
            {unread.length > 0 && (
              <>
                <SectionLabel title="New" count={unread.length} />
                <Group items={unread} onPress={open} host={hostActions} />
              </>
            )}

            {thisWeek.length > 0 && (
              <>
                <SectionLabel title="This week" />
                <Group items={thisWeek} onPress={open} host={hostActions} />
              </>
            )}

            {earlier.length > 0 && (
              <>
                <SectionLabel title="Earlier" />
                <Group items={earlier} onPress={open} host={hostActions} />
              </>
            )}

            {items.length === 0 && (
              <View style={{ alignItems: 'center', paddingVertical: 96, paddingHorizontal: 32 }}>
                <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: 'rgba(194, 83, 39,0.12)', alignItems: 'center', justifyContent: 'center', marginBottom: 18 }}>
                  <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}>
                    <Bell size={28} color="white" />
                  </View>
                </View>
                <Text style={{ fontFamily: fonts.bold, fontSize: 18, color: palette.ink, marginBottom: 6 }}>You're all caught up</Text>
                <Text style={{ fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: palette.muted, textAlign: 'center' }}>
                  {mode === 'host' ? "When a guest books or cancels a seat at one of your gatherings, you'll see it here." : "When a host accepts, starts cooking or finishes your order, you'll see it here."}
                </Text>
              </View>
            )}

            <View style={{ height: 96 }} />
          </ScrollView>
        )}
      </View>
    </View>
  );
}
