import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { buzzNewOrder } from '@/lib/haptics';

// Draws nothing. While the app is open, a host who gets a new booking feels a buzz straight away and their order lists
// refresh by themselves. (When the app is closed, the push notification does the work.)
export default function HostOrderAlerts() {
    const queryClient = useQueryClient();
    const [userId, setUserId] = useState<string | null>(null);

    useEffect(() => {
        supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user?.id ?? null)).catch(() => {});
        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => setUserId(session?.user?.id ?? null));
        return () => subscription.unsubscribe();
    }, []);

    useEffect(() => {
        if (!userId) return;
        const channel = supabase
            .channel(`host-orders:${userId}`)
            .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders', filter: `cook_id=eq.${userId}` }, () => {
                buzzNewOrder();
                queryClient.invalidateQueries({ queryKey: ['orders-tab'] });
                queryClient.invalidateQueries({ queryKey: ['notifications-orders'] });
                queryClient.invalidateQueries({ queryKey: ['chef-stats'] });
                queryClient.invalidateQueries({ queryKey: ['kitchen-schedule'] });
            })
            .subscribe();
        return () => { supabase.removeChannel(channel); };
    }, [userId, queryClient]);

    return null;
}
