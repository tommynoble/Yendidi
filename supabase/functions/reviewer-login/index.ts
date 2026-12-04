import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// App Store review sign-in. Apple's reviewer cannot open an inbox, so ONE named review account signs in with a fixed code.
//   - Both the review email and the code live in secrets (REVIEWER_EMAIL, REVIEWER_CODE), not in the code.
//   - With either secret missing the function is OFF and answers 404: switch the bypass off by deleting REVIEWER_CODE.
//   - Any other email, or a wrong code, is refused (after a short delay). Nobody else can be signed in this way.
// The app then trades the returned one-time token for a real session with supabase.auth.verifyOtp.
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

    const reviewerEmail = (Deno.env.get('REVIEWER_EMAIL') || '').trim().toLowerCase();
    const reviewerCode = Deno.env.get('REVIEWER_CODE') || '';
    if (!reviewerEmail || !reviewerCode) return json({ ok: false, error: 'disabled' }, 404);

    try {
        const { email, code } = await req.json();
        const okEmail = String(email || '').trim().toLowerCase() === reviewerEmail;
        const okCode = String(code || '') === reviewerCode;
        if (!okEmail || !okCode) {
            await new Promise((resolve) => setTimeout(resolve, 800));
            return json({ ok: false, error: 'invalid' }, 401);
        }

        const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email: reviewerEmail });
        const tokenHash = data?.properties?.hashed_token;
        if (error || !tokenHash) return json({ ok: false, error: 'link_failed' }, 500);
        return json({ ok: true, token_hash: tokenHash });
    } catch {
        return json({ ok: false, error: 'bad_request' }, 400);
    }
});
