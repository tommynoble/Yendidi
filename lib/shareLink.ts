// Share links for events: yendidii.com/e/<event-name>-<first 8 characters of the listing id>, e.g. yendidii.com/e/chop-play-vibe-5a21d67a.
// The short code at the end finds the event, so the link keeps working if the host renames it.
// The website (YenDidii_Website/api/event.js) uses the same slugify rule and shows the event's photo, date and price as the link preview.

const SITE = 'https://yendidii.com';

export function slugify(title?: string | null): string {
  const words = String(title || '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/ɛ/g, 'e').replace(/ɔ/g, 'o').replace(/ŋ/g, 'n').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ')
    .trim().split(/\s+/).filter(Boolean);
  let out = '';
  for (const w of words) {
    if ((out ? out.length + 1 : 0) + w.length > 40) break;
    out = out ? `${out}-${w}` : w;
  }
  return out;
}

export function eventShareLink(listing: { id: string | number; title?: string | null }): string {
  const code = String(listing.id).slice(0, 8);
  const slug = slugify(listing.title);
  return `${SITE}/e/${slug ? `${slug}-${code}` : code}`;
}
