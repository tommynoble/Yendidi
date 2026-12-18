import React, { useCallback, useRef } from 'react';
import { Tabs, useRouter } from 'expo-router';
import { View, Text, Animated, Easing, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Compass, Plus, LayoutDashboard, MessageCircle, Settings } from 'lucide-react-native';
import { useQuery } from '@tanstack/react-query';
import { Image } from '@/components/AppImage';
import { supabase } from '@/lib/supabase';
import { useAppStore } from '@/lib/store';
import ForkKnifeIcon from '@/components/ForkKnifeIcon';
import StoolIcon from '@/components/StoolIcon';
import HutIcon from '@/components/HutIcon';
import MessagesIcon from '@/components/MessagesIcon';
import CountBadge from '@/components/CountBadge';
import { usePendingReviews } from '@/lib/usePendingReviews';
import ProfileOutlineIcon from '@/components/ProfileOutlineIcon';
import KitchenPotIcon from '@/components/KitchenPotIcon';
import { palette } from '@/constants/theme';
import { IS_TABLET } from '@/lib/layout';
import { unreadMessageCount } from '@/lib/messaging';
import { useCurrentUserId } from '@/lib/useCurrentUserId';

const fullBleedScene = { backgroundColor: palette.canvas, paddingHorizontal: 0 };

// Tab icons sized for a phone look tiny on an iPad, so they grow 20% there (labels grow via lib/tabletText).
// On a phone s(n) returns n unchanged, so the phone tab bar stays exactly as designed.
const s = (n: number) => (IS_TABLET ? Math.round(n * 1.2) : n);

export default function TabLayout() {
  const router = useRouter();
  // Android's nav bar height varies (gesture vs 3-button), so the tab bar there is sized from the real
  // bottom inset: same 44pt icon row as iPhone, plus whatever the system bar needs. iOS keeps its fixed 88.
  const insets = useSafeAreaInsets();
  const tabBarHeight = Platform.OS === 'android' ? s(10) + s(44) + insets.bottom : s(88);
  const isCookMode = useAppStore(state => state.isCookMode);
  const cartCount = useAppStore(state => state.cartItems.reduce((n, i) => n + (i.quantity || 1), 0));
  // Guests only: a finished table they haven't reviewed puts a dot on the Seats icon (the reminder card is on that tab)
  const reviewWaiting = usePendingReviews(!isCookMode).pending.length > 0;
  const currentUserId = useCurrentUserId();
  const { data: unreadChats = 0 } = useQuery({
    queryKey: ['unread-chats', currentUserId],
    queryFn: () => unreadMessageCount(currentUserId as string),
    enabled: !!currentUserId,
    refetchInterval: 60000,
  });

  // The guest's Profile tab shows their own photo. Same query key and select as Home, so the two share one cached result.
  const { data: profileData } = useQuery({
    queryKey: ['profile', currentUserId],
    queryFn: async () => {
      const { data } = await supabase.from('profiles').select('full_name, role, avatar_url, kitchen_image_url').eq('id', currentUserId as string).single();
      return data;
    },
    enabled: !!currentUserId,
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });
  const avatarUrl = (profileData as any)?.avatar_url as string | null | undefined;

  // Tapping the host's Post button spins the plus half a turn and gives the circle a quick pop.
  const plusSpin = useRef(new Animated.Value(0)).current;
  const spinPlus = useCallback(() => {
    plusSpin.setValue(0);
    Animated.timing(plusSpin, { toValue: 1, duration: 200, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [plusSpin]);

  const HomeIcon = useCallback(({ color, focused }: { color: string; focused: boolean }) => (
    <View className="items-center justify-center" style={{ width: s(64) }}>
      {isCookMode ? <LayoutDashboard size={s(22)} color={color} strokeWidth={focused ? 2 : 1.5} /> : <HutIcon size={s(24)} color={color} strokeWidth={focused ? 2 : 1.5} />}
      <Text numberOfLines={1} style={{ color, fontSize: 10, fontWeight: focused ? '600' : '500', marginTop: 2 }}>{isCookMode ? 'Dashboard' : 'Home'}</Text>
    </View>
  ), [isCookMode]);

  const ExploreIcon = useCallback(({ color, focused }: { color: string; focused: boolean }) => (
    <View className="items-center justify-center" style={{ width: s(64) }}>
      <View>
        {isCookMode ? <MessageCircle size={s(22)} color={color} strokeWidth={focused ? 2 : 1.5} /> : <Compass size={s(22)} color={color} strokeWidth={focused ? 2 : 1.5} />}
        {isCookMode && unreadChats > 0 && (
          <View style={{ position: 'absolute', top: -1, right: -3, width: 9, height: 9, borderRadius: 5, backgroundColor: palette.accent, borderWidth: 1.5, borderColor: palette.canvas }} />
        )}
      </View>
      <Text numberOfLines={1} style={{ color, fontSize: 10, fontWeight: focused ? '600' : '500', marginTop: 2 }}>{isCookMode ? 'Messages' : 'Explore'}</Text>
    </View>
  ), [isCookMode, unreadChats]);

  const CookIcon = useCallback(({ color, focused }: { color: string; focused: boolean }) => (
    <View className="items-center justify-center" style={{ width: s(64), marginTop: isCookMode ? -36 : 0 }}>
      {isCookMode ? (
        <Animated.View
          className="rounded-full items-center justify-center border-4 border-white"
          style={{
            width: 56, height: 56, top: 4, backgroundColor: '#573223', shadowColor: '#573223', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.24, shadowRadius: 9, elevation: 8,
            transform: [{ scale: plusSpin.interpolate({ inputRange: [0, 0.4, 1], outputRange: [1, 1.12, 1] }) }],
          }}
        >
          <Animated.View style={{ transform: [{ rotate: plusSpin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }] }}>
            <Plus size={23} color="white" strokeWidth={2.5} />
          </Animated.View>
        </Animated.View>
      ) : (
        <MessagesIcon size={s(24)} color={color} count={unreadChats} />
      )}
      <Text numberOfLines={1} style={{ fontSize: 10, fontWeight: isCookMode ? '500' : focused ? '600' : '500', color: isCookMode ? palette.inkSoft : color, marginTop: isCookMode ? 11 : 2 }}>{isCookMode ? 'Post' : 'Messages'}</Text>
    </View>
  ), [isCookMode, plusSpin, unreadChats]);

  const OrdersIcon = useCallback(({ color, focused }: { color: string; focused: boolean }) => (
    <View className="items-center justify-center" style={{ width: s(64) }}>
      {isCookMode
        ? <ForkKnifeIcon size={s(22)} color={color} strokeWidth={focused ? 2.6 : 2.1} />
        : (
          <View style={{ width: s(26), height: s(26), marginVertical: -1 }}>
            <StoolIcon size={s(26)} color={color} strokeWidth={focused ? 1.9 : 1.4} />
            {/* Seats waiting in the cart, like a cart counter */}
            <CountBadge count={cartCount} top={-9} right={-16} />
            {/* No cart count showing: a small dot means a finished table is waiting for a review */}
            {!cartCount && reviewWaiting && (
              <View pointerEvents="none" style={{ position: 'absolute', top: -2, right: -4, width: 9, height: 9, borderRadius: 4.5, backgroundColor: palette.accent, borderWidth: 1.5, borderColor: palette.canvas }} />
            )}
          </View>
        )}
      <Text numberOfLines={1} style={{ color, fontSize: 10, fontWeight: focused ? '600' : '500', marginTop: 2 }}>{isCookMode ? 'Bookings' : 'Seats'}</Text>
    </View>
  ), [isCookMode, cartCount, reviewWaiting]);

  const CartIcon = useCallback(({ color, focused }: { color: string; focused: boolean }) => (
    <View className="items-center justify-center" style={{ width: s(64) }}>
      <View>
        <KitchenPotIcon size={s(24)} color={color} />
        {cartCount > 0 && (
          <View style={{ position: 'absolute', top: -6, right: -10, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: palette.canvas }}>
            <Text style={{ color: '#FFFFFF', fontSize: 9, fontWeight: '700' }}>{cartCount > 9 ? '9+' : cartCount}</Text>
          </View>
        )}
      </View>
      <Text numberOfLines={1} style={{ color, fontSize: 10, fontWeight: focused ? '600' : '500', marginTop: 2 }}>Seats</Text>
    </View>
  ), [cartCount]);

  const ProfileIcon = useCallback(({ color, focused }: { color: string; focused: boolean }) => (
    <View className="items-center justify-center" style={{ width: s(64) }}>
      {isCookMode ? (
        <KitchenPotIcon size={s(24)} color={color} />
      ) : avatarUrl ? (
        <Image source={{ uri: avatarUrl }} style={{ width: s(26), height: s(26), borderRadius: s(13), ...(focused ? { borderWidth: 2, borderColor: palette.accent } : null) }} />
      ) : (
        <ProfileOutlineIcon size={s(24)} color={color} strokeWidth={focused ? 2 : 1.75} />
      )}
      <Text numberOfLines={1} style={{ color, fontSize: 10, fontWeight: focused ? '600' : '500', marginTop: 2 }}>{isCookMode ? 'Kitchen' : 'Profile'}</Text>
    </View>
  ), [isCookMode, avatarUrl]);

  const MeIcon = useCallback(({ color, focused }: { color: string; focused: boolean }) => (
    <View className="items-center justify-center" style={{ width: s(64) }}>
      {/* The host's profile and account page: a gear, called Settings, so it isn't confused with the Kitchen tab */}
      <Settings size={s(22)} color={color} strokeWidth={focused ? 2 : 1.5} />
      <Text numberOfLines={1} style={{ color, fontSize: 10, fontWeight: focused ? '600' : '500', marginTop: 2 }}>Settings</Text>
    </View>
  ), []);

  // Guests: Home, Explore, Seats (their bookings), Messages, Profile (their avatar). The watchlist is the heart at the top of Home. The old Seats/cart tab is gone; the cart screen still opens from the listing page. Hosts: Dashboard, Bookings, Post (centre), Kitchen, Profile.
  // Old note: Guests: Home, Explore, Watchlist, Orders, Profile. Hosts: Dashboard, Bookings, Post (centre), Kitchen, Profile.
  // The host's Messages tab (explore) is hidden, and the `me` tab is host-only.
  const screenOptions: Record<string, any> = {
    index: { tabBarIcon: HomeIcon },
    explore: { href: isCookMode ? null : undefined, tabBarIcon: ExploreIcon, sceneStyle: fullBleedScene },
    cook: { tabBarIcon: CookIcon, sceneStyle: fullBleedScene },
    orders: { tabBarIcon: OrdersIcon, sceneStyle: fullBleedScene },
    basket: { href: null, tabBarIcon: CartIcon },
    profile: { tabBarIcon: ProfileIcon },
    me: { href: isCookMode ? undefined : null, tabBarIcon: MeIcon },
  };
  const tabOrder = isCookMode
    ? ['index', 'orders', 'cook', 'profile', 'me', 'explore', 'basket']
    : ['index', 'explore', 'orders', 'cook', 'profile', 'basket', 'me'];

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        // No outer side margin: each page sets its own padding, and the tab bar spans the full screen width.
        sceneStyle: { backgroundColor: palette.canvas, paddingHorizontal: 0 },
        tabBarStyle: {
          backgroundColor: palette.canvas,
          borderTopColor: '#DDC1B6',
          borderTopWidth: 1,
          height: tabBarHeight,
          paddingTop: s(10),
          zIndex: 9999,
          elevation: 24,
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          shadowColor: '#231915',
          shadowOffset: { width: 0, height: -4 },
          shadowOpacity: 0.11,
          shadowRadius: 12,
        },
        tabBarShowLabel: false,
        tabBarActiveTintColor: palette.accent,
        tabBarInactiveTintColor: palette.inkSoft,
      }}
    >
      {tabOrder.map((name) => (
        <Tabs.Screen key={name} name={name} options={screenOptions[name]} listeners={
          name === 'cook' && isCookMode ? { tabPress: spinPlus }
          : name === 'basket' ? { tabPress: (e: any) => { e.preventDefault(); router.push('/cart'); } }
          : undefined
        }
      />
      ))}
    </Tabs>
  );
}
