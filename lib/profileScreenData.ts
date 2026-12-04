import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';

export const FAVORITES_KEY = 'yendidii_favorites';

export type ProfileScreenData = {
    userId: string;
    profile: any;
    stats: { orders: number; reviews: number; saved: number };
    pendingApp: any;
};

// The last loaded Profile page data. The page shows this at once on opening and refreshes it behind the scenes, and Home loads it
// early (warmProfileScreen) so the first tap on the avatar doesn't wait for the network.
let cache: ProfileScreenData | null = null;
let inFlight: Promise<ProfileScreenData | null> | null = null;

export const getCachedProfileScreen = (): ProfileScreenData | null => cache;
export const clearProfileScreenCache = () => { cache = null; inFlight = null; };
export const patchCachedProfile = (patch: Record<string, any>) => { if (cache) cache = { ...cache, profile: { ...cache.profile, ...patch } }; };

// getSession reads the saved sign-in from the phone, where getUser makes a network call first.
export function loadProfileScreen(): Promise<ProfileScreenData | null> {
    if (inFlight) return inFlight;
    inFlight = (async () => {
        const { data: { session } } = await supabase.auth.getSession();
        const user = session?.user;
        if (!user) return null;

        const [profileResult, ordersResult, reviewsResult, savedRaw] = await Promise.all([
            supabase.from('profiles').select('*').eq('id', user.id).single(),
            supabase.from('orders').select('*', { count: 'exact', head: true }).eq('user_id', user.id),
            supabase.from('reviews').select('*', { count: 'exact', head: true }).eq('user_id', user.id),
            AsyncStorage.getItem(FAVORITES_KEY),
        ]);
        if (profileResult.error) throw profileResult.error;
        const profile = profileResult.data;

        let pendingApp: any = null;
        if (profile?.cook_application_status === 'pending') {
            const { data, error } = await supabase.from('cook_applications').select('*').eq('user_id', user.id).eq('status', 'pending').single();
            if (!error) pendingApp = data;
        }

        const savedIds: string[] = savedRaw ? JSON.parse(savedRaw) : [];
        cache = {
            userId: user.id,
            profile,
            stats: { orders: ordersResult.error ? 0 : (ordersResult.count || 0), reviews: reviewsResult.error ? 0 : (reviewsResult.count || 0), saved: savedIds.length },
            pendingApp,
        };
        return cache;
    })().finally(() => { inFlight = null; });
    return inFlight;
}

// Called from Home once it is on screen: quietly loads the Profile page data so it is ready when the avatar is tapped.
export function warmProfileScreen() {
    loadProfileScreen().catch(() => {});
}
