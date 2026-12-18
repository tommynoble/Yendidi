// The countries YenDidii runs in. A host's country decides their dinners' currency (copied onto each dinner when it
// is posted), the symbol shown in the price box and on every screen, and which payment service takes the money.
// To open a new country, add one line here.
//
// checkout: who charges the guest. GHS goes through Paystack (Mobile Money and cards); USD and GBP through Stripe,
// which also pays hosts out locally in the US and UK. Not wired to checkout yet (step 3 of the Stripe plan).
export type CountryConfig = {
    name: string;
    currency: string; // ISO 4217 code, as stored in listings.currency / orders.currency
    symbol: string;
    checkout: 'paystack' | 'stripe';
    exampleArea: string; // a familiar neighbourhood, for placeholders like the host location box
};

export const COUNTRIES = {
    GH: { name: 'Ghana', currency: 'GHS', symbol: '₵', checkout: 'paystack', exampleArea: 'East Legon, Accra' },
    US: { name: 'United States', currency: 'USD', symbol: '$', checkout: 'stripe', exampleArea: 'Brooklyn, New York' },
    GB: { name: 'United Kingdom', currency: 'GBP', symbol: '£', checkout: 'stripe', exampleArea: 'Shoreditch, London' },
} as const satisfies Record<string, CountryConfig>;

export type CountryCode = keyof typeof COUNTRIES;

// Everyone today is in Ghana, so a host with no country set yet is treated as Ghana.
export const DEFAULT_COUNTRY: CountryCode = 'GH';

export const isSupportedCountry = (code?: string | null): code is CountryCode =>
    !!code && Object.prototype.hasOwnProperty.call(COUNTRIES, code.toUpperCase());

export const countryConfig = (code?: string | null): CountryConfig =>
    COUNTRIES[isSupportedCountry(code) ? (code.toUpperCase() as CountryCode) : DEFAULT_COUNTRY];

/** The currency a host in this country prices dinners in. */
export const currencyForCountry = (code?: string | null) => countryConfig(code).currency;

/** The country config for a currency (e.g. "USD" → United States), or undefined if no country uses it. */
export const configForCurrency = (currency?: string | null): CountryConfig | undefined =>
    (Object.values(COUNTRIES) as CountryConfig[]).find(c => c.currency === (currency || '').toUpperCase());
