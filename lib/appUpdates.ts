import * as Updates from 'expo-updates';

// Silent updates (EAS Update) download when the app opens but normally only switch on at the next full close and reopen.
// iPhones keep apps paused instead of closing them, so some people kept running a weeks-old version (free booking, prices
// in cedis). This checks when the app starts and every time someone comes back to it, and if there is a new version it
// restarts into it straight away, but only when that is harmless: a quick download, on a screen where nothing is lost.

// Screens where restarting loses nothing: browsing, not checkout, posting an event, typing a message or filling a form.
const SAFE_EXACT = ['/', '/explore', '/explore/map', '/orders', '/me', '/profile', '/basket', '/notifications', '/watchlist'];
const SAFE_PREFIX = ['/listing/', '/meal/', '/cook/', '/guest/'];

export const isSafeToRestart = (pathname: string) =>
    SAFE_EXACT.includes(pathname) || SAFE_PREFIX.some((p) => pathname.startsWith(p));

// Restart only if the new version arrived within this long of the check, so it never restarts under someone who has
// already settled into the app. A slower download is kept and used at the next return to the app (or next launch).
const QUICK_MS = 8000;
// At most one check a minute, however often the app is switched to and from.
const MIN_GAP_MS = 60 * 1000;

let busy = false;
let lastCheck = 0;
let downloaded = false;

export async function updateIfAvailable(canRestart: () => boolean) {
    if (__DEV__ || !Updates.isEnabled || busy) return;
    // A version downloaded earlier but not switched on yet: switch now if the screen allows.
    if (downloaded) {
        if (canRestart()) await Updates.reloadAsync().catch((e) => console.warn('Update restart failed:', e));
        return;
    }
    if (Date.now() - lastCheck < MIN_GAP_MS) return;
    busy = true;
    lastCheck = Date.now();
    const started = Date.now();
    try {
        const check = await Updates.checkForUpdateAsync();
        if (!check.isAvailable) return;
        const result = await Updates.fetchUpdateAsync();
        if (!result.isNew) return;
        downloaded = true;
        if (Date.now() - started < QUICK_MS && canRestart()) await Updates.reloadAsync();
    } catch (e) {
        // No connection or the update server is down: the app just carries on with the version it has.
        console.warn('Update check failed:', e);
    } finally {
        busy = false;
    }
}
