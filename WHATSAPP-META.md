# Moving WhatsApp from Click Connect to Meta directly

The ERP already sends demands, reminders, receipts, approvals and sign-in codes on WhatsApp, and files every buyer
reply on the flat's page (Inbox). Today that goes through Click Connect. After the move it goes straight to Meta's
WhatsApp Cloud API: same number, same templates, no middleman fee.

Nothing changes until `WHATSAPP_PROVIDER=meta` is set in Vercel. Removing it switches back to Click Connect.

## Where things stand (6 Dec 2026)
- The number's WhatsApp Business account is in **Click Connect's** Meta portfolio, not ours (none of Dream India
  Group, Syed Rafi Ishaq or Zuri ERP has a WhatsApp account).
- Our side: business portfolio **Dream India Group** owns the Meta app **Dream India ERP**
  and the Dream India Realty page. Old agency partners were removed from it on 6 Dec 2026.

## Steps
1. **Our WhatsApp account.** In Dream India Group → WhatsApp Manager, create a WhatsApp Business account (display
   name: Dream India Realty) and add a payment card. Complete business verification if Meta asks.
2. **App and token.** In the Dream India ERP app add the WhatsApp product. In Business settings → System users create
   a system user (Admin), give it the new WhatsApp account and the app, and generate a permanent token with
   `whatsapp_business_messaging` and `whatsapp_business_management`.
3. **Vercel settings** (do not set WHATSAPP_PROVIDER yet):
   `WHATSAPP_TOKEN`, `WHATSAPP_WABA_ID`, `WHATSAPP_APP_SECRET` (app → Settings → Basic), `WHATSAPP_VERIFY_TOKEN`
   (any long random text). `WHATSAPP_PHONE_ID` comes after step 5.
4. **Before the move:** export the chat history from the Click Connect panel (the ERP already has every message it
   sent or received); check the Click Connect contract's notice period.
5. **The move.** Ask Click Connect to turn off two-step verification on the number. Then, from our WhatsApp account,
   migrate the number in (Meta sends a 6-digit code to the SIM). Approved templates, display name, quality rating
   and messaging limit come with it. Put the new phone number ID in `WHATSAPP_PHONE_ID`.
6. **Webhook.** In the app → WhatsApp → Configuration: callback `https://erp.dreamindiarealty.com/api/whatsapp`,
   verify token = `WHATSAPP_VERIFY_TOKEN`; subscribe to `messages`. Subscribe the app to the account
   (`POST /{WABA_ID}/subscribed_apps`).
7. **Check.** ERP → Set-up → Inbox → **Check the Meta connection**: number, quality, limit, and every WhatsApp
   template the ERP uses anywhere (demand letters, reminders, receipts, registration, login codes, purchase approvals,
   the 10 am summary, daily report, new-lead welcome, sales offers, channel-partner codes) with whether it is approved
   on Meta. If a Click Connect template id is not the same name on Meta, pick its Meta template under "Send as" and
   save. Switch only when it says **Everything is ready**.
8. **Switch.** Set `WHATSAPP_PROVIDER=meta` in Vercel and redeploy (Sunday evening, when no demands go out). Send one
   reminder to the test mobile, reply to it, and confirm the reply lands in the Inbox.
9. **After a week:** remove `CCM_API_KEY` and `CCM_SENDER` from Vercel and end the Click Connect plan. (Letter links
   already sent are signed with the Click Connect key; they stop opening after their 7 days anyway.)

## What the code does (lib/whatsapp.js)
- Everyone keeps working as now: CRM, Accounts, Sales, approvals and login codes all go through lib/whatsapp.js,
  so the switch moves all of them at once, with no change to any screen or setting they use.
- Template names are the same on Meta (or mapped once in Set-up → Inbox); each is sent in its approved language.
- Photos, PDFs and voice notes buyers send open from the Inbox through `/api/comms?wamedia=…` (Meta keeps them 30 days).
- Meta's webhook calls are accepted only with a valid `x-hub-signature-256`.
- Tests: `node scripts/test-whatsapp-meta.js`.
