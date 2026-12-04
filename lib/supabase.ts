import 'react-native-url-polyfill/auto';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

let storage: any = undefined;

// Only load AsyncStorage on native platforms
if (Platform.OS !== 'web') {
    try {
        const AsyncStorage = require('@react-native-async-storage/async-storage').default;
        storage = AsyncStorage;
    } catch (e) {
        // AsyncStorage not available
    }
}

// Safety net: if a database request comes back "JWT expired" (the saved sign-in token lapsed, for example after the app slept for hours),
// get a fresh token and send the same request once more, so the screen loads instead of showing an error or an empty list.
let refreshing: Promise<string | null> | null = null;
const freshToken = () => {
    if (!refreshing) {
        refreshing = supabase.auth.refreshSession()
            .then(({ data }) => data.session?.access_token ?? null)
            .catch(() => null)
            .finally(() => { refreshing = null; });
    }
    return refreshing;
};

const fetchWithRefresh: typeof fetch = async (input, init) => {
    const response = await fetch(input, init);
    const url = typeof input === 'string' ? input : (input as Request).url || String(input);
    // Only plain data requests (their body is text or empty, so it is safe to send again).
    if (response.status !== 401 || !url.includes('/rest/v1/')) return response;
    if (init?.body && typeof init.body !== 'string') return response;
    try {
        const body = await response.clone().text();
        if (!/JWT expired|PGRST303/.test(body)) return response;
    } catch {
        return response;
    }
    const token = await freshToken();
    if (!token) return response;
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${token}`);
    return fetch(input, { ...init, headers });
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { fetch: fetchWithRefresh },
    auth: {
        storage: storage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
    },
});

// On a phone the token-refresh timer is paused while the app is in the background or the device sleeps, so after a long break the saved
// sign-in token can be expired ("JWT expired") when the app wakes. Refresh as soon as the app is active again, and pause it in the background.
if (Platform.OS !== 'web') {
    AppState.addEventListener('change', (state) => {
        if (state === 'active') supabase.auth.startAutoRefresh();
        else supabase.auth.stopAutoRefresh();
    });
}
