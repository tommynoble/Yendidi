import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { hasPrimedPermissions } from '@/lib/permissionsOnboarding';
import { markAppOpen } from '@/lib/notificationTap';

// Entry route: works out where the user belongs and redirects there straight away. It draws nothing itself. The intro
// video is a layer over the whole app (components/IntroOverlay, mounted in app/_layout.tsx), so the destination screen
// opens underneath it while it plays and the video lifts only once that screen is up.
export default function Index() {
    const router = useRouter();

    useEffect(() => {
        let done = false;

        const go = async (hasSession: boolean) => {
            if (done) return;
            done = true;
            if (!hasSession) {
                router.replace('/onboarding/community');
                return;
            }
            // Signed in but never gave a name (closed the app on the name step): ask for it before anything else.
            // Only when the check really says "no name"; a network error lets them in as before.
            try {
                const { data: { session } } = await supabase.auth.getSession();
                if (session?.user) {
                    const { data, error } = await supabase.from('profiles').select('full_name').eq('id', session.user.id).maybeSingle();
                    if (!error && !String(data?.full_name ?? '').trim()) {
                        router.replace('/login?step=name');
                        return;
                    }
                }
            } catch {
                // fall through to the app
            }
            const primed = await hasPrimedPermissions();
            router.replace(primed ? '/(tabs)' : '/onboarding/permissions');
            // A notification tapped to open the app now opens on top of Home (lib/notificationTap.ts)
            if (primed) markAppOpen(router);
        };

        // Last-resort safety net only: if the session check hangs (e.g. a slow network refreshing an expired token), treat
        // the user as logged out instead of leaving the intro up forever.
        const timeout = setTimeout(() => go(false), 8000);

        supabase.auth
            .getSession()
            .then(({ data: { session }, error }) => {
                if (error) {
                    console.warn('Session recovery error, clearing tokens:', error.message);
                    supabase.auth.signOut();
                    go(false);
                } else {
                    go(!!session);
                }
            })
            .catch(() => {
                supabase.auth.signOut();
                go(false);
            })
            .finally(() => clearTimeout(timeout));

        return () => clearTimeout(timeout);
    }, []);

    return null;
}
