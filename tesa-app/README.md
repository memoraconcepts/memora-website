# Tesa app, version 1 (Ntinda pilot)

One installable web app with four parts, all on one database:

| Address | Who it is for |
|---|---|
| `/` | Public website: services, prices, how it works |
| `/app` | Customer app: book, pay, track, gate code, approve quotes and parts, confirm and rate, report a problem, cancel |
| `/pro` | Tesa Pro for technicians: apply, go online, accept jobs, trip and gate code, quotes and parts, mark done, earnings and withdrawals |
| `/admin` | Tesa team: overview, jobs and dispatch, problems, money, technicians and applications, prices, team and access, activity log |

Live at https://tesa-kampala.netlify.app (Netlify project `tesa-kampala`).
Database: Supabase project **Tesa** (`yvjzyfrvhusqhkqcjsxr`, London region, free plan).

On a phone, open the address in Chrome and choose **Add to Home screen** to install it like an app.

## How it is built

- React + Vite, installable as a PWA. Brand: navy #1B2A4A, camel #C49A6C, Outfit and Inter.
- Supabase for the database, sign-in by SMS code, and live updates.
- **Every rule lives in the database**, not in the app (`supabase/migrations`). The apps can only read
  what row level security allows, and every job move goes through a database function that checks who
  is asking, applies the money rules from the developer brief and writes the activity log, which can
  never be edited or deleted.
- The gate code sits in its own table that nobody can read directly: only the customer sees it, and
  the technician must enter it to start work.
- Escrow release after 48 hours runs every 15 minutes inside the database.
- Team pages are checked on the server for each of the seven roles, and the admin page signs out after
  30 minutes idle.

## Money in the pilot

Mobile money is not connected yet, so money moves by hand with a reference for every shilling:

1. The customer books and sees "Pay UGX X to Tesa" with the Tesa number and the job number as reference.
2. Finance or Operations opens **Admin → Jobs**, picks the job and enters the MoMo transaction ID.
   The job then goes to technicians of that trade.
3. Refunds, technician withdrawals and money owed for approved quotes or parts appear in
   **Admin → Money → To do**. Send or collect each one by MoMo, then enter the transaction ID.

When MTN/Airtel (or an aggregator such as Flutterwave or Pesapal) is approved, a payment webhook will
call the same `record_payment` / `settle_payment` functions instead of a person.

## One-time setup (Supabase dashboard)

### 1. Turn on phone sign-in (needed before anyone can sign in)

For testing today, without paying for SMS:

1. Supabase → **Authentication → Sign In / Providers → Phone** → enable.
2. Choose any SMS provider in the list (for example Twilio) and fill its fields with placeholder
   text if you have no account yet; the Send SMS hook below replaces it.
3. In **Test phone numbers and OTPs** add your numbers with a fixed code, for example
   `256772123456=123456`. Those numbers sign in with that code and no SMS is sent.

For real SMS codes (Africa's Talking, pay per SMS):

1. Create an account at Africa's Talking, get the API key (use username `sandbox` to test).
2. Supabase → **Edge Functions → Secrets**: add `AT_USERNAME`, `AT_API_KEY` and, once approved,
   `AT_SENDER_ID` (e.g. TESA).
3. Supabase → **Authentication → Hooks → Send SMS hook** → HTTPS →
   `https://yvjzyfrvhusqhkqcjsxr.supabase.co/functions/v1/send-sms` → generate a secret, copy it into
   Edge Function secret `SEND_SMS_HOOK_SECRET`, save.

### 2. Make yourself the Owner

Sign in once at `/admin` with your phone. You will see "No team access yet". Then run this once in
Supabase → **SQL editor** (replace the number):

```sql
insert into public.staff_members (user_id, role)
select id, 'owner' from public.profiles where phone = '256772123456';
update public.profiles set kind = 'staff' where phone = '256772123456';
```

After that you add everyone else from **Admin → Team and access**.

### 3. Set the payment number

**Admin → Prices**: enter the Tesa mobile money number or merchant code and check the instructions text.

### 4. Add your first technicians

Each technician opens `/pro`, signs in and fills in the application. In **Admin → Technicians**,
move them through the stages, enter the police clearance expiry date and press **Approve and badge**.

## Working on the code

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check and build into dist/
```

`.env` holds only public values: the publishable key is safe in a browser because every table is
protected on the server. Never put the service role key in this app.

## Not built yet (from the brief)

- Mobile money API (waiting for merchant approval), card payments
- WhatsApp and SMS job messages (the 12 automatic messages), in-app chat and masked calls
- Before and after photos, receipt photos, map pin and live technician location
- 60-second job offers pushed to one technician at a time (today: open list per trade, first to accept)
- Legal pages: terms, privacy notice, refund policy, technician agreement
- Reports with downloads, business accounts and invoices (version 2)
