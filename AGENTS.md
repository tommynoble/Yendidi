# AGENTS.md — YenDidii

Instructions for any AI coding agent (local model via Ollama/Cline, or Claude) working in this repo.

## What the app is
YɛnDidii ("Let's eat" in Twi): an Expo/React Native app for booking seats at home-hosted dining
gatherings. Two modes in one app: **guest/eater** and **host/cook** ("Kitchen Mode"), toggled by
`isCookMode` in `lib/store.ts`. Payments in GHS via Paystack. Should feel like a native Apple app.

## Stack
- Expo SDK 54, React Native 0.81 (new architecture), React 19, TypeScript strict
- Routing: expo-router 6 — file-based, screens live in `app/` (tabs in `app/(tabs)/`)
- Styling: NativeWind 4 (Tailwind classes) + `constants/theme.ts` (`palette`, `fonts`, `type`)
- Data: Supabase (`lib/supabase.ts`) + TanStack Query 5 for fetching/caching
- Client state: Zustand with AsyncStorage persistence (`lib/store.ts`)
- Icons: lucide-react-native + custom SVG icons in `components/*Icon.tsx`
- Monitoring: Sentry. Builds/updates: EAS (`eas.json` channels: development, preview, production)

## Folder map
- `app/` — screens (expo-router). `app/onboarding/` sign-up flow, `app/(tabs)/` main tabs
- `components/` — reusable UI (cards, sheets, loaders, icons); `components/ui/` primitives
- `lib/` — data + logic helpers (booking, messaging, passes, earnings, notifications, session)
- `constants/` — design tokens (`theme.ts`, `Colors.ts`), images, static lists
- `supabase/migrations/` — SQL migrations (timestamped `YYYYMMDDHHMMSS_name.sql`)
- `supabase/functions/` — Deno edge functions (place-order, paystack-initialize/verify, send-push)

## Conventions (follow these)
- Import with the `@/` alias (`@/lib/supabase`, `@/constants/theme`), never long relative paths.
- New UI: use `palette` / `type` from `constants/theme.ts` — no new raw hex values.
- Data fetching: TanStack Query with an explicit `queryKey`, sensible `staleTime`, and
  `refetchOnWindowFocus: false` for data that rarely changes (see ../PERFORMANCE_FIXES.md).
- Never query inside a loop (N+1). Collect ids, then one `.in('id', ids)` query + lookup map.
- Always `.limit()` list queries.
- Hooks at the top of components, before any early return (Rules of Hooks crashes happened).
- Prefer `useEffect` + `useRouter()` patterns that already work here; past navigation-context
  crashes came from `useFocusEffect` and `href` on Tabs.Screen.
- Prices are computed on the server (`place-order` function / server-priced checkout migration).
  Never trust a price sent from the client.
- Schema change = new timestamped file in `supabase/migrations/` + RLS policies for new tables.
- Comments explain *why*, in plain English.

## Safety rules
- Never read, print or commit `.env`, `.mcp.json`, `supabase/.temp/`, keys or tokens.
- Don't edit `ios/` or `android/` (generated). Don't touch `node_modules/`.
- Native package added → needs a new dev build (`npx eas-cli build --profile development --platform ios`).
- Web build is unsupported (react-native-maps is phone-only).

## Run it
See ../NOTES-run-on-phone.md (`npx expo start --dev-client --tunnel --clear`).
Type-check before finishing: `npx tsc --noEmit`.

## Commit style (this is also training data)
One focused change per commit. Message format: `type: what changed and why`
(e.g. `fix: decrement portions_available on order so sold-out listings hide`).
Small commits = better training examples for the YenDidii model.
