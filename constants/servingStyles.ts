import { HandPlatter, CookingPot, Salad, Utensils, type LucideIcon } from 'lucide-react-native';

// How the food is served at an event (listings.serving_style). The host picks one when posting (PostDishForm);
// guests see it in Gathering Notes. To add a style, add it here and to the check in
// supabase/migrations/20261217100000_listing_serving_style.sql.
export type ServingStyleId = 'plated' | 'family' | 'buffet' | 'small_plates';

export const SERVING_STYLES: { id: ServingStyleId; label: string; hint: string; icon: LucideIcon }[] = [
    { id: 'plated', label: 'Plated', hint: 'Everyone gets their own plate', icon: Utensils },
    { id: 'family', label: 'Family style', hint: 'Big shared dishes on the table', icon: CookingPot },
    { id: 'buffet', label: 'Buffet', hint: 'Help yourself from the spread', icon: HandPlatter },
    { id: 'small_plates', label: 'Small plates', hint: 'Lots of little dishes to share', icon: Salad },
];

export const servingStyleOf = (id?: string | null) => SERVING_STYLES.find((s) => s.id === id) ?? null;
