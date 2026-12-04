// Shortens a typed or geocoded address to the part guests actually need on a card:
//   "Red Lodge, Bury St Edmunds, Suffolk IP33 1AA, UK"  ->  "Bury St Edmunds"
//   "East Legon, Accra, Ghana"                           ->  "East Legon, Accra"   (short enough to keep both)
//   "14 Palm Street, Osu, Accra"                         ->  "Osu, Accra"
// Order in these strings runs small to large (street, neighbourhood, city, region, country), so after dropping the noise the
// last part is the city. The neighbourhood is kept in front of it only when the two together stay short.
const COUNTRIES = new Set([
    'ghana', 'gh', 'united kingdom', 'uk', 'england', 'scotland', 'wales', 'northern ireland', 'united states', 'united states of america',
    'usa', 'us', 'nigeria', 'ng', 'kenya', 'ke', 'canada', 'ca', 'germany', 'france', 'netherlands', 'ireland',
]);

const looksLikePostcode = (p: string) => /^[A-Z]{1,2}\d[A-Z\d]?\s*\d?[A-Z]{0,2}$/i.test(p.replace(/\s+/g, ' ')) || /^\d{4,6}(-\d{4})?$/.test(p);
const looksLikeStreet = (p: string) => /^\d+[A-Za-z]?\s/.test(p) || /\b(street|st\.?|road|rd\.?|avenue|ave\.?|lane|close|drive|crescent)\s*$/i.test(p) && /\d/.test(p);
const looksLikeRegion = (p: string) => /\b(region|county|district|municipality|metropolis|province|state)\b/i.test(p);

export function shortPlace(raw?: string | null, maxLength = 20): string {
    if (!raw) return '';
    const parts = raw
        .split(',')
        .map((p) => p.replace(/\s+/g, ' ').trim())
        // a part like "Suffolk IP33 1AA" is a county plus a postcode: keep the county, lose the code
        .map((p) => p.replace(/\s+[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i, '').trim())
        .filter(Boolean)
        .filter((p) => !COUNTRIES.has(p.toLowerCase()) && !looksLikePostcode(p) && !looksLikeStreet(p) && !looksLikeRegion(p));

    if (parts.length === 0) return raw.split(',')[0].trim();
    if (parts.length === 1) return parts[0];

    // With three or more parts left, the last is most likely a county or region ("Suffolk", "Greater Accra"), not the city.
    const trimmed = parts.length >= 3 ? parts.slice(0, -1) : parts;
    const city = trimmed[trimmed.length - 1];
    const neighbourhood = trimmed.length >= 2 ? trimmed[trimmed.length - 2] : '';
    const both = neighbourhood ? `${neighbourhood}, ${city}` : city;
    return both.length <= maxLength ? both : city;
}
