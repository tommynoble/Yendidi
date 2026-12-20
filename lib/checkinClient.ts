// The app side of guest check-in: one call to the database function check_in_guest(), used by the Check in button in
// Bookings and by the pass scanner (app/scan.tsx). The function does every check (this host's event, accepted, used once).
import { requireOptionalNativeModule } from 'expo';
import { supabase } from '@/lib/supabase';
import type { CheckinResult } from '@/lib/checkin';

export type CheckinMethod = 'qr_photo' | 'qr_live' | 'deep_link' | 'manual_code';

// allowEarly: the host saw "Too early to check in" and chose to check the guest in anyway.
export async function checkInBooking(orderId: string, method: CheckinMethod, allowEarly = false): Promise<CheckinResult> {
    // Newest database first. If it doesn't take an argument yet (a migration not run), PostgREST answers PGRST202 and the
    // call is repeated without it, so check-in keeps working either way.
    const attempts: Record<string, unknown>[] = [
        { p_order_id: orderId, p_method: method, p_allow_early: allowEarly },
        { p_order_id: orderId, p_method: method },
        { p_order_id: orderId },
    ];
    try {
        for (const args of attempts) {
            const { data, error } = await supabase.rpc('check_in_guest', args);
            if (error?.code === 'PGRST202') continue;
            // No signal or a server problem is not the same as a bad pass: say so, so a valid guest isn't turned away.
            return error ? { status: 'connection_error' } : data?.status ? data : { status: 'not_found' };
        }
        return { status: 'connection_error' };
    } catch {
        return { status: 'connection_error' };
    }
}

// The scanner needs the camera module, which only exists in app builds made after it was added (version 1.0.3 on).
// Older builds and dev builds without it hide the Scan button instead of crashing.
export const canScanPasses = !!requireOptionalNativeModule('ExpoCamera');
