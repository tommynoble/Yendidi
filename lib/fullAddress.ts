import type { LocationGeocodedAddress } from 'expo-location';

// Turns what the phone's map lookup returns for a pin (Apple on iPhone, Google on Android, free) into words.
//  * fullAddress: everything, for the locked host location: "5 Reed Lane, Didcot, Oxfordshire, OX11 7AB, United Kingdom"
//  * areaOnly: the general area, safe to show before anyone books: "Didcot, Oxfordshire"

const clean = (v?: string | null) => (v ?? '').trim();

/** Drops empty parts and parts already said (e.g. a city that is also the region). */
function join(parts: (string | null | undefined)[]): string {
    const out: string[] = [];
    for (const raw of parts) {
        const part = clean(raw);
        if (part && !out.some(p => p.toLowerCase() === part.toLowerCase())) out.push(part);
    }
    return out.join(', ');
}

/**
 * The full address of a pin. When the host typed the address and the first part they typed names the same street,
 * their first line is kept (so their exact house number survives a pin that lands a few doors away).
 */
export function fullAddress(geo: LocationGeocodedAddress, typed?: string | null): string {
    const street = clean(geo.street);
    const number = clean(geo.streetNumber);
    let line1 = street ? (number ? `${number} ${street}` : street) : clean(geo.name);
    const typedFirst = clean(typed?.split(',')[0]);
    if (typedFirst && street && typedFirst.toLowerCase().includes(street.toLowerCase())) line1 = typedFirst;
    return join([line1, geo.district, geo.city || geo.subregion, geo.region, geo.postalCode, geo.country]);
}

/** The general area only: neighbourhood and town, never the street. */
export function areaOnly(geo: LocationGeocodedAddress): string {
    return join([geo.district || geo.subregion, geo.city || geo.region]);
}
