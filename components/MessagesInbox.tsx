import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, ActivityIndicator, RefreshControl, StyleSheet } from 'react-native';
import { Image } from '@/components/AppImage';
import ScreenHeader from '@/components/ScreenHeader';
import { useAppStore } from '@/lib/store';
import { ArrowLeft, MessageCircle } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { formatDistanceToNowStrict } from 'date-fns';
import { supabase } from '@/lib/supabase';
import { palette, type, fonts } from '@/constants/theme';
import { fetchConversations, isUnread, otherPersonId, type Conversation } from '@/lib/messaging';
import { useCurrentUserId } from '@/lib/useCurrentUserId';

// The inbox. `showBack` is on for the full-screen route and off when it is a tab.
export default function MessagesInbox({ showBack = true }: { showBack?: boolean }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useCurrentUserId();
  const { isCookMode } = useAppStore();

  // The last inbox is kept on the phone, so it shows instantly on open while the fresh one loads behind it.
  const snapshotKey = `yendidii_inbox_${me}`;
  const [snapshot, setSnapshot] = useState<Awaited<ReturnType<typeof fetchConversations>> | undefined>(undefined);
  useEffect(() => {
    if (!me) return;
    AsyncStorage.getItem(snapshotKey).then((raw) => { if (raw) setSnapshot(JSON.parse(raw)); }).catch(() => {});
  }, [me, snapshotKey]);

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ['conversations', me],
    queryFn: async () => {
      const fresh = await fetchConversations(me as string);
      AsyncStorage.setItem(snapshotKey, JSON.stringify(fresh)).catch(() => {});
      return fresh;
    },
    enabled: !!me,
    placeholderData: snapshot,
    staleTime: 30 * 1000, // new messages arrive live through the channel below
    refetchOnWindowFocus: false,
  });

  // New messages and read markers arrive live, so the list reorders and unread dots update without a refresh.
  useEffect(() => {
    if (!me) return;
    const channel = supabase
      .channel(`inbox:${me}:${Math.random().toString(36).slice(2)}`) // unique, since the tab and the full-screen inbox can both be open
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, () => {
        queryClient.invalidateQueries({ queryKey: ['conversations', me] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [me, queryClient]);

  const conversations = data?.conversations || [];
  const people = data?.people || {};
  const blockedIds = data?.blockedIds || [];

  // An All / Unread filter.
  const [onlyUnread, setOnlyUnread] = useState(false);
  const unreadCount = conversations.filter((c) => !blockedIds.includes(otherPersonId(c, me as string)) && isUnread(c, me as string)).length;
  const visible = useMemo(() => {
    if (!onlyUnread) return conversations;
    return conversations.filter((c) => !blockedIds.includes(otherPersonId(c, me as string)) && isUnread(c, me as string));
  }, [conversations, onlyUnread, blockedIds, me]);

  const renderItem = ({ item, index }: { item: Conversation; index: number }) => {
    const isFirst = index === 0;
    const isLast = index === visible.length - 1;
    const person = people[otherPersonId(item, me as string)];
    const blocked = blockedIds.includes(otherPersonId(item, me as string));
    const unread = !blocked && isUnread(item, me as string);
    const name = person?.name || 'Guest';
    return (
      <TouchableOpacity
        onPress={() => router.push(`/messages/${item.id}`)}
        activeOpacity={0.7}
        // One unified list: the rows share a single surface with rounded ends, separated by hairlines instead of a card each.
        style={{
          flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: palette.surface, paddingHorizontal: 16, paddingVertical: 14, marginHorizontal: 16,
          borderTopLeftRadius: isFirst ? 20 : 0, borderTopRightRadius: isFirst ? 20 : 0, borderBottomLeftRadius: isLast ? 20 : 0, borderBottomRightRadius: isLast ? 20 : 0,
        }}
      >
        {person?.avatarUrl ? (
          <Image source={{ uri: person.avatarUrl }} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: palette.skeleton }} />
        ) : (
          // No photo: a soft terracotta tint with a dark initial, so it sits comfortably next to real photos.
          <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(194, 83, 39, 0.14)', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ ...type.section, color: palette.ink }}>{name.charAt(0).toUpperCase()}</Text>
          </View>
        )}
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Text numberOfLines={1} style={{ ...type.card, fontFamily: unread ? fonts.bold : fonts.semibold, color: palette.ink, flex: 1 }}>{name}</Text>
            <Text style={{ ...type.meta, fontFamily: unread ? fonts.bold : fonts.medium, color: unread ? palette.accent : palette.muted }}>
              {item.last_message ? formatDistanceToNowStrict(new Date(item.last_message_at)) : ''}
            </Text>
          </View>
          <Text
            numberOfLines={1}
            style={{ ...type.body, color: unread ? palette.ink : palette.muted, fontFamily: unread ? fonts.bold : fonts.regular, marginTop: 2 }}
          >
            {blocked
              ? 'You blocked this person'
              : item.last_message
                ? `${item.last_sender_id === me ? 'You: ' : ''}${item.last_message}`
                : 'Say hello 👋'}
          </Text>
        </View>
        {unread && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: palette.accent }} />}
        {/* Hairline divider, inset so it starts under the text, not under the photo */}
        {!isLast && <View pointerEvents="none" style={{ position: 'absolute', left: 16 + 48 + 12, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(194, 83, 39, 0.25)' }} />}
      </TouchableOpacity>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette.canvas }}>
      <ScreenHeader
        flat
        title="Messages"
        subtitle={isCookMode ? 'Chat with your guests' : 'Your conversations with hosts'}
        left={showBack ? (
          <TouchableOpacity onPress={() => router.back()} style={{ padding: 4 }} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="Back">
            <ArrowLeft size={24} color={palette.ink} />
          </TouchableOpacity>
        ) : undefined}
      />

      {!me || isLoading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={palette.accent} />
        </View>
      ) : isError ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }}>
          <Text style={{ ...type.section, color: palette.ink, marginBottom: 4, textAlign: 'center' }}>Couldn't load your messages</Text>
          <Text style={{ ...type.body, color: palette.muted, textAlign: 'center', marginBottom: 16 }}>
            {(error as any)?.message || 'Please check your connection and try again.'}
          </Text>
          <TouchableOpacity onPress={() => refetch()} style={{ paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: palette.accent }}>
            <Text style={{ ...type.body, fontFamily: fonts.bold, color: palette.accent }}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : conversations.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }}>
          <View style={{ width: 80, height: 80, borderRadius: 40, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
            <MessageCircle size={32} color={palette.accent} />
          </View>
          <Text style={{ ...type.section, color: palette.ink, marginBottom: 4, textAlign: 'center' }}>No messages yet</Text>
          <Text style={{ ...type.body, color: palette.muted, textAlign: 'center' }}>
            Ask a host a question from their profile and the conversation will show up here.
          </Text>
        </View>
      ) : (
        <FlatList
          data={visible}
          keyExtractor={c => c.id}
          renderItem={renderItem}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 18 }}>
              {/* All / Unread */}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {[{ label: 'All', value: false }, { label: unreadCount > 0 ? `Unread ${unreadCount}` : 'Unread', value: true }].map((f) => {
                  const active = onlyUnread === f.value;
                  return (
                    <TouchableOpacity
                      key={f.label}
                      onPress={() => setOnlyUnread(f.value)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 9999, backgroundColor: active ? palette.accent : palette.surface }}
                    >
                      <Text style={{ ...type.body, fontFamily: fonts.bold, color: active ? palette.surface : palette.ink }}>{f.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          }
          ListEmptyComponent={
            <View style={{ alignItems: 'center', paddingVertical: 48, paddingHorizontal: 32 }}>
              <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink, textAlign: 'center' }}>No unread messages</Text>
              <Text style={{ ...type.body, color: palette.muted, textAlign: 'center', marginTop: 4 }}>You're all caught up.</Text>
            </View>
          }
          contentContainerStyle={{ paddingTop: 8, paddingBottom: showBack ? 16 : 120 }}
          refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={palette.accent} />}
        />
      )}
    </View>
  );
}
