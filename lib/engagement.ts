import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { getLocalUser } from '@/lib/currentUser';

// What the server needs for the "Almost full" and "New near you" pushes (supabase/migrations/20261218120000_promo_pushes.sql):
//   * which events someone is watching (the heart), which used to live only on the phone
//   * their time zone, so nothing arrives between 9 PM and 9 AM their time
//   * whether they said yes to "Tips & new tables" (Apple only allows promotional pushes after an explicit yes)
// Every call here is best effort: a failure never gets in the way of what the person was doing.

const FAVORITES_KEY = 'yendidii_favorites';
const ACTIVE_KEY = 'yendidii_last_active_saved';
const ASKED_KEY = (userId: string) => `yendidii_promo_asked:${userId}`;

/** Call after hearting or un-hearting an event, so "Almost full" knows who to tell. */
export function syncWatch(listingId: string, watching: boolean) {
    getLocalUser()
        .then((user) => {
            if (!user) return;
            return watching
                ? supabase.from('watched_listings').upsert({ user_id: user.id, listing_id: listingId }, { onConflict: 'user_id,listing_id', ignoreDuplicates: true })
                : supabase.from('watched_listings').delete().eq('user_id', user.id).eq('listing_id', listingId);
        })
        .catch(() => {});
}

/** On start-up (at most twice a day): saves the time zone and "last opened", and uploads hearts made before this existed. */
export async function touchActivity(userId: string) {
    try {
        const last = Number(await AsyncStorage.getItem(ACTIVE_KEY)) || 0;
        if (Date.now() - last < 12 * 60 * 60 * 1000) return;
        await AsyncStorage.setItem(ACTIVE_KEY, String(Date.now()));
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || null;
        await supabase.from('profiles').update({ timezone, last_active_at: new Date().toISOString() }).eq('id', userId);
        const raw = await AsyncStorage.getItem(FAVORITES_KEY);
        const ids: string[] = raw ? JSON.parse(raw) : [];
        if (ids.length) {
            await supabase
                .from('watched_listings')
                .upsert(ids.slice(0, 200).map((listing_id) => ({ user_id: userId, listing_id })), { onConflict: 'user_id,listing_id', ignoreDuplicates: true });
        }
    } catch {
        // try again next time
    }
}

/** The "Tips & new tables" switch. */
export async function setPromoPush(on: boolean): Promise<boolean> {
    const user = await getLocalUser();
    if (!user) return false;
    const { error } = await supabase.from('profiles').update({ promo_push: on }).eq('id', user.id);
    return !error;
}

/** Asked once, right after someone's booking goes through: the moment they're most likely to want more tables. */
export async function askPromoOptInOnce() {
    try {
        const user = await getLocalUser();
        if (!user) return;
        if (await AsyncStorage.getItem(ASKED_KEY(user.id))) return;
        const { data } = await supabase.from('profiles').select('promo_push').eq('id', user.id).maybeSingle();
        await AsyncStorage.setItem(ASKED_KEY(user.id), '1');
        if ((data as any)?.promo_push) return;
        Alert.alert(
            'Want a heads-up on new tables?',
            "We'll tell you when new tables open near you, at most once a week. You can turn this off any time in your profile.",
            [
                { text: 'Not now', style: 'cancel' },
                { text: 'Yes, tell me', onPress: () => { setPromoPush(true).catch(() => {}); } },
            ],
        );
    } catch {
        // never mind
    }
}
