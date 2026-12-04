import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

export type ListingGuest = { name: string; avatarUrl: string | null; seats: number };

// The guests whose booking the host has confirmed, for the avatar stack and "Who's at the Table" on a posting.
// A first name and photo only (the database function never returns more). If the function isn't in the database yet,
// this quietly returns nobody, so a posting still loads.
export function useListingGuests(listingId?: string | null) {
    const { data } = useQuery({
        queryKey: ['listing-guests', listingId],
        enabled: !!listingId,
        staleTime: 60 * 1000,
        queryFn: async (): Promise<ListingGuest[]> => {
            const { data, error } = await supabase.rpc('listing_guests', { p_listing_id: listingId });
            if (error || !Array.isArray(data)) return [];
            return data.map((g: any) => ({ name: g.first_name || 'Guest', avatarUrl: g.avatar_url || null, seats: Number(g.seats) || 1 }));
        },
    });
    return data ?? [];
}
