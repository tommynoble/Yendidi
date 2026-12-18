import { supabase } from '@/lib/supabase';

// Brings this person's bookings (as guest or host) up to date before they are shown:
//   - a confirmed booking whose dinner ended 4+ hours ago becomes Completed (complete_finished_bookings)
//   - a request the host didn't accept in time expires, with a full refund queued for a paid one (expire_unanswered_bookings)
// The server's schedule does both every 15 minutes; this makes it happen the moment someone opens their bookings, even if the
// schedule is off. Quiet on failure (a database function may not exist yet), and at most once a minute.
let lastRun = 0;

export async function settleBookings(): Promise<void> {
    if (Date.now() - lastRun < 60 * 1000) return;
    lastRun = Date.now();
    await Promise.all([
        supabase.rpc('complete_finished_bookings').then(() => {}, () => {}),
        supabase.rpc('expire_unanswered_bookings').then(() => {}, () => {}),
    ]);
}
