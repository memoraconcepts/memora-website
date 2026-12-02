// Supabase "Send SMS" auth hook: delivers sign-in codes through
// Africa's Talking, which is cheaper than Twilio for Ugandan numbers.
// Secrets (set in Supabase → Edge Functions → Secrets):
//   SEND_SMS_HOOK_SECRET  the secret Supabase shows when you create the hook
//   AT_USERNAME           Africa's Talking username ("sandbox" while testing)
//   AT_API_KEY            Africa's Talking API key
//   AT_SENDER_ID          optional approved sender name, e.g. TESA
import { Webhook } from 'https://esm.sh/standardwebhooks@1.0.0';

Deno.serve(async (req) => {
  const body = await req.text();
  const secret = (Deno.env.get('SEND_SMS_HOOK_SECRET') || '').replace('v1,whsec_', '');
  let payload: { user: { phone: string }; sms: { otp: string } };
  try {
    payload = new Webhook(secret).verify(body, Object.fromEntries(req.headers)) as typeof payload;
  } catch {
    return json({ error: { http_code: 401, message: 'Invalid signature' } }, 401);
  }

  const username = Deno.env.get('AT_USERNAME') || 'sandbox';
  const apiKey = Deno.env.get('AT_API_KEY');
  if (!apiKey) return json({ error: { http_code: 500, message: 'SMS is not set up yet' } }, 500);

  const host = username === 'sandbox' ? 'api.sandbox.africastalking.com' : 'api.africastalking.com';
  const form = new URLSearchParams({
    username,
    to: '+' + payload.user.phone.replace(/^\+/, ''),
    message: `Your Tesa code is ${payload.sms.otp}. It expires in 10 minutes. Never share it with anyone, including a technician.`,
  });
  const sender = Deno.env.get('AT_SENDER_ID');
  if (sender) form.set('from', sender);

  const res = await fetch(`https://${host}/version1/messaging`, {
    method: 'POST',
    headers: { apiKey, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
  });
  const out = await res.json().catch(() => null);
  const status = out?.SMSMessageData?.Recipients?.[0]?.status;
  if (!res.ok || (status && status !== 'Success')) {
    console.error('Africa\'s Talking error', res.status, JSON.stringify(out));
    return json({ error: { http_code: 502, message: 'Could not send the SMS. Please try again.' } }, 502);
  }
  return json({}, 200);
});

function json(data: unknown, status: number) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}
