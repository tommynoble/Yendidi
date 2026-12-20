// The app side of guest check-in: one call to the database function check_in_guest(), used by the Check in button in
// Bookings and by the pass scanner (app/scan.tsx). The function does every check (this host's event, accepted, used once).
import { requireOptionalNativeModule } from 'expo';
import { supabase } from '@/lib/supabase';
import type { CheckinResult } from '@/lib/checkin';

export type CheckinMethod = 'qr_photo' | 'qr_live' | 'deep_link' | 'manual_code';

export async function checkInBooking(orderId: string, method: CheckinMethod): Promise<CheckinResult> {
    try {
        let { data, error } = await supabase.rpc('check_in_guest', { p_order_id: orderId, p_method: method });
        // The database doesn't take p_method yet (migration 20261220190000 not run): check in without recording how.
        if (error?.code === 'PGRST202') ({ data, error } = await supabase.rpc('check_in_guest', { p_order_id: orderId }));
        // No signal or a server problem is not the same as a bad pass: say so, so a valid guest isn't turned away.
        return error ? { status: 'connection_error' } : data?.status ? data : { status: 'not_found' };
    } catch {
        return { status: 'connection_error' };
    }
}

// The scanner needs the camera module, which only exists in app builds made after it was added (version 1.0.3 on).
// Older builds and dev builds without it hide the Scan button instead of crashing.
export const canScanPasses = !!requireOptionalNativeModule('ExpoCamera');
