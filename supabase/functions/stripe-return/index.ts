// Where Stripe's payment page sends the guest when they finish or back out. Stripe only accepts web addresses for this,
// so this page immediately forwards to the app (yendidii://stripe-return?...), which closes the in-app browser.
// Holds nothing secret and changes nothing: the app then asks stripe-checkout to confirm the payment with Stripe itself.
// Deployed with --no-verify-jwt (a browser redirect carries no login).
Deno.serve((req) => {
    const url = new URL(req.url);
    const status = url.searchParams.get('status') === 'success' ? 'success' : 'cancel';
    const sessionId = (url.searchParams.get('session_id') || '').replace(/[^A-Za-z0-9_]/g, '');
    const appUrl = `yendidii://stripe-return?status=${status}${sessionId ? `&session_id=${sessionId}` : ''}`;
    const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="0;url=${appUrl}"><title>YenDidii</title></head>
<body style="font-family:-apple-system,sans-serif;background:#F8E4DD;color:#3D251E;text-align:center;padding:48px 24px">
<p>${status === 'success' ? 'Payment received. Taking you back to YenDidii…' : 'Payment cancelled. Taking you back to YenDidii…'}</p>
<p><a href="${appUrl}" style="color:#C25327;font-weight:700">Open YenDidii</a></p></body></html>`;
    return new Response(html, { status: 302, headers: { Location: appUrl, 'Content-Type': 'text/html; charset=utf-8' } });
});
