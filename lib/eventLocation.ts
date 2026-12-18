import { supabase } from '@/lib/supabase';

// Where an event happens (see supabase/migrations/20261217110000_listing_private_location.sql):
//  * the exact spot and full address live in listing_locations, readable only by the host, booked guests and admins;
//  * the public listing keeps the area name and a point moved 150-350 m (fuzzPoint), so maps and distances work before
//    booking without giving away the door.

export type EventPlace = {
    method: 'home' | 'other';
    /** full address: "12 Reed Lane, Bury St Edmunds, Suffolk, IP33 1AB, United Kingdom" */
    full: string;
    /** the general area, safe to show anyone: "Bury St Edmunds, Suffolk" */
    area: string;
    latitude: number;
    longitude: number;
    /** true for the home the team checked on the host's application; false for a home the host locked in themselves */
    verified?: boolean;
};

/** Moves a point a fixed 150-350 m in a direction picked from `seed`, so the same seed always gives the same shift
 *  (no averaging several shifted points back to the door). Also used by the event map's shaded area. */
export function fuzzPoint(lat: number, lng: number, seed: string) {
    let h = 0;
    for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
    const angle = ((Math.abs(h) % 360) * Math.PI) / 180;
    const meters = 150 + (Math.abs(h >> 8) % 200);
    const dLat = (meters * Math.cos(angle)) / 111_320;
    const dLng = (meters * Math.sin(angle)) / (111_320 * Math.cos((lat * Math.PI) / 180));
    return { latitude: lat + dLat, longitude: lng + dLng };
}

/** The host's home: the one locked on their approved application (verified), else the home they locked in on their
 *  last event, else null (e.g. approved before addresses were locked and never posted since). */
export async function loadHostHome(userId: string): Promise<EventPlace | null> {
    const verified = await loadApplicationHome(userId);
    if (verified) return verified;
    const { data: last } = await supabase
        .from('listing_locations')
        .select('location_full, latitude, longitude, confirmed_at, listings(location_text)')
        .eq('host_id', userId)
        .eq('method', 'home')
        .order('confirmed_at', { ascending: false })
        .limit(1)
        .maybeSingle();
    if (!last) return null;
    const full = String(last.location_full);
    // The area guests saw on that event ("Bury St Edmunds, Suffolk")
    const listing: any = Array.isArray((last as any).listings) ? (last as any).listings[0] : (last as any).listings;
    const area = String(listing?.location_text || full);
    return { method: 'home', full, area, latitude: Number(last.latitude), longitude: Number(last.longitude), verified: false };
}

async function loadApplicationHome(userId: string): Promise<EventPlace | null> {
    const { data, error } = await supabase
        .from('cook_applications')
        .select('status, location, location_full, location_lat, location_lng, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(5);
    if (error || !data) return null;
    const app = data.find((a: any) => a.status === 'approved' && a.location_lat != null && a.location_lng != null && (a.location_full || a.location));
    if (!app) return null;
    return {
        method: 'home',
        full: app.location_full || app.location,
        area: app.location || app.location_full,
        latitude: Number(app.location_lat),
        longitude: Number(app.location_lng),
        verified: true,
    };
}

/** The exact spot of an event, when the signed-in person may see it (host, booked guest, admin); otherwise null. */
export async function loadEventSpot(listingId: string): Promise<{ full: string; latitude: number; longitude: number; method: 'home' | 'other' } | null> {
    const { data, error } = await supabase
        .from('listing_locations')
        .select('location_full, latitude, longitude, method')
        .eq('listing_id', listingId)
        .maybeSingle();
    if (error || !data) return null;
    return { full: data.location_full, latitude: Number(data.latitude), longitude: Number(data.longitude), method: data.method };
}
