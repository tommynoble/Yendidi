import { Stack } from 'expo-router';

// The Explore tab is the guest's map. Hosts don't see this tab at all (it is hidden in Kitchen Mode), so this layout always
// renders its stack. It used to swap the whole stack for a different screen when Kitchen Mode switched on, and switching back
// then rebuilt the stack from a stale saved state, which crashed with "Cannot read property 'stale' of undefined".
export default function ExploreLayout() {
    return (
        <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="index" />
            <Stack.Screen name="map" />
        </Stack>
    );
}
