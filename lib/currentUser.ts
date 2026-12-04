import { supabase } from '@/lib/supabase';

// The signed-in person, read from the session saved on the phone. supabase.auth.getUser() asks Supabase's auth server
// over the network every single time, which on a weak connection is a whole extra round trip before the real request even
// starts. getSession() answers instantly (and refreshes the token itself if it has expired). Every database call is still
// checked against the token on the server, so nothing here is less secure.
//
// Use supabase.auth.getUser() only when you need server-fresh account details, e.g. whether a phone number was just verified.
export async function getLocalUser() {
    const { data } = await supabase.auth.getSession();
    return data.session?.user ?? null;
}
