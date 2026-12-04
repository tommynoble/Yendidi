import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

// The signed-in person's id, or null while loading / signed out. It follows sign-ins and sign-outs: the tab screens stay mounted, so a guest who
// browses first and then signs up used to keep a stale "nobody" here, and nothing that needs the id (message and bell counts) ever loaded.
export function useCurrentUserId() {
    const [userId, setUserId] = useState<string | null>(null);
    useEffect(() => {
        let active = true;
        supabase.auth.getSession().then(({ data }) => { if (active) setUserId(data.session?.user.id ?? null); });
        const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
            if (active) setUserId(session?.user.id ?? null);
        });
        return () => {
            active = false;
            sub.subscription.unsubscribe();
        };
    }, []);
    return userId;
}
