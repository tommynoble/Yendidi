import React from 'react';
import { View, Text, StatusBar, TouchableOpacity, ScrollView, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowRight, Utensils } from 'lucide-react-native';
import { Button } from '@/components/ui/Button';
import OnboardingSlider from '@/components/OnboardingSlider';
import { palette, fonts } from '@/constants/theme';
import { IS_TABLET } from '@/lib/layout';

// Top bar of the welcome page: name and tagline.
function WelcomeHeader({ inset = 22 }: { inset?: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: inset, paddingTop: 12, paddingBottom: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View>
          <Text style={{ fontFamily: fonts.bold, fontSize: 20, lineHeight: 24, color: '#231915', letterSpacing: -0.4 }}>Yendidii</Text>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 11, color: '#7A5C53', letterSpacing: 1.2 }}>EAT, DRINK, SOCIALIZE</Text>
        </View>
      </View>

    </View>
  );
}

// A short, honest line under the photos. No numbers: the app is new and nobody should be told it has users or tables it doesn't have yet.
function Proof() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: '#FFDBCD', alignItems: 'center', justifyContent: 'center' }}>
        <Utensils size={20} color={palette.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: '#231915' }}>Be one of our first guests</Text>
        <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: '#7A5C53', marginTop: 1 }}>Home-hosted tables, now opening in Accra</Text>
      </View>
    </View>
  );
}

function Actions({ marginTop, horizontal }: { marginTop: number; horizontal: number }) {
  const router = useRouter();
  return (
    <View style={{ gap: 12, paddingHorizontal: horizontal, marginTop }}>
      <TouchableOpacity onPress={() => router.push('/login')} activeOpacity={0.9}>
        <LinearGradient
          colors={['#C25327', '#9C3F12']}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={{
            height: 56,
            borderRadius: 9999,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            shadowColor: palette.accent,
            shadowOffset: { width: 0, height: 6 },
            shadowOpacity: 0.3,
            shadowRadius: 14,
            elevation: 5,
          }}
        >
          <Text style={{ fontFamily: fonts.semibold, fontSize: 17, color: '#FFFFFF' }}>Sign Up</Text>
          <ArrowRight size={20} color="#FFFFFF" />
        </LinearGradient>
      </TouchableOpacity>

      <Button label="Log In" onPress={() => router.push('/login')} variant="ghost" />

      {/* Browse without an account; anything that needs one (cart, messages) asks to sign in then. */}
      <TouchableOpacity onPress={() => router.replace('/(tabs)')} activeOpacity={0.7} style={{ alignItems: 'center', paddingVertical: 4 }}>
        <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: '#7A5C53' }}>
          Curious?{' '}
          <Text style={{ fontFamily: fonts.bold, color: palette.accent }}>Explore as Guest ›</Text>
        </Text>
      </TouchableOpacity>
    </View>
  );
}

// iPad only: one row under the photo. The "first guests" note and the guest link on the left,
// Log In and Sign Up side by side on the right. Same buttons, same destinations as the phone.
function TabletActions() {
  const router = useRouter();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 32 }}>
      {/* The note's centre lines up with the buttons' centre (56 tall buttons, 40 tall note, so 8 down); the guest link under it */}
      <View style={{ flex: 1, marginTop: 8, gap: 14 }}>
        <Proof />
        {/* Browse without an account; anything that needs one (cart, messages) asks to sign in then. */}
        <TouchableOpacity onPress={() => router.replace('/(tabs)')} activeOpacity={0.7} style={{ alignSelf: 'flex-start', paddingVertical: 4 }}>
          <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: '#7A5C53' }}>
            Curious?{' '}
            <Text style={{ fontFamily: fonts.bold, color: palette.accent }}>Explore as Guest ›</Text>
          </Text>
        </TouchableOpacity>
      </View>

      <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Button label="Log In" onPress={() => router.push('/login')} variant="ghost" style={{ width: 140 }} />
        <TouchableOpacity onPress={() => router.push('/login')} activeOpacity={0.9}>
          <LinearGradient
            colors={['#C25327', '#9C3F12']}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{
              height: 56,
              width: 220,
              borderRadius: 9999,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              shadowColor: palette.accent,
              shadowOffset: { width: 0, height: 6 },
              shadowOpacity: 0.3,
              shadowRadius: 14,
              elevation: 5,
            }}
          >
            <Text style={{ fontFamily: fonts.semibold, fontSize: 17, color: '#FFFFFF' }}>Sign Up</Text>
            <ArrowRight size={20} color="#FFFFFF" />
          </LinearGradient>
        </TouchableOpacity>
      </View>
      </View>
    </View>
  );
}

const INTRO ='Join a communal dinner, discover local culinary masters, and experience the timeless warmth of Ghanaian hospitality.';

export default function OnboardingCommunity() {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  // iPad: a wide photo slider across the top so the food photos show nearly whole instead of a narrow
  // crop, then the welcome text on the left and the buttons on the right underneath it.
  if (IS_TABLET) {
    const gutter = 48;
    const contentWidth = Math.min(screenWidth - gutter * 2, 960);
    const photoHeight = Math.round(Math.min(contentWidth * 0.62, screenHeight * 0.46));
    return (
      <SafeAreaView className="flex-1 bg-brand-canvas" edges={['top', 'bottom']}>
        <StatusBar barStyle="dark-content" />
        {/* Name at the top left, on the same left edge as the content below */}
        <View style={{ paddingTop: 16 }}>
          <WelcomeHeader inset={(screenWidth - contentWidth) / 2} />
        </View>
        <ScrollView
          showsVerticalScrollIndicator={false}
          bounces={false}
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 24 }}
        >
          <View style={{ width: contentWidth }}>
            {/* Greeting first, like the phone, with the intro kept to a readable line length */}
            <Text style={{ fontFamily: fonts.bold, fontSize: 46, lineHeight: 52, color: '#231915', letterSpacing: -1, marginBottom: 12 }}>Akwaaba</Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 17, lineHeight: 26, color: '#6B5148', marginBottom: 28, maxWidth: 620 }}>{INTRO}</Text>

            <OnboardingSlider height={photoHeight} horizontalMargin={0} availableWidth={contentWidth} />

            <View style={{ marginTop: 32 }}>
              <TabletActions />
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-brand-canvas" edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" />

      <WelcomeHeader />

      <ScrollView
        showsVerticalScrollIndicator={false}
        bounces={false}
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'space-between', paddingBottom: 12 }}
      >
        <View>
          <View style={{ alignItems: 'flex-start', paddingHorizontal: 22, paddingTop: 40, paddingBottom: 8 }}>
            <Text style={{ fontFamily: 'PlusJakartaSans_700Bold', fontSize: 30, color: '#231915', lineHeight: 36, textAlign: 'left', letterSpacing: -0.6, marginBottom: 10 }}>Akwaaba</Text>
            <Text style={{ fontFamily: 'PlusJakartaSans_400Regular', fontSize: 14.5, color: '#6B5148', lineHeight: 22, textAlign: 'left', paddingRight: 8 }}>{INTRO}</Text>
          </View>

          {/* Hero photo slider */}
          <OnboardingSlider height={260} horizontalMargin={20} />

          <View style={{ alignItems: 'flex-start', marginTop: 16, paddingHorizontal: 22 }}>
            <Proof />
          </View>
        </View>

        <Actions marginTop={24} horizontal={20} />
      </ScrollView>
    </SafeAreaView>
  );
}
