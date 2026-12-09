# WhatsApp alerts for Head Out (Meta WhatsApp Cloud API)

Trusted people who do **not** have the DHARA app get Head Out alerts on
WhatsApp. People who have the app keep getting the push notification only, so
nobody gets the same news twice. Code: `backend/services/whatsapp.py`, called
from `api/journey_router.py` (`_whatsapp_linked_recipient`) and
`api/trusted_circle_router.py` (invitation).

## Who gets a message

- A trusted person with no DHARA account, who was invited with a phone number
  the server can read as a mobile number (stored as `+91XXXXXXXXXX` in
  `contact_phone_e164`).
- Only after they press **"Yes, I will be her contact"** on the invitation page.
  That page now says they will get WhatsApp messages; accepting stores
  `whatsapp_consent_at`. People who accepted before this change have no consent
  saved and get **no** WhatsApp until they are invited again.
- Only for the alert types their permissions allow (missed check-in needs
  "missed check-in", help needs "emergency requests", and so on).
- A muted person still gets missed check-in and help, not routine updates.
- Each alert at most **once** per person (same once-only memory as push/email).

## Step 1: create these 5 templates in WhatsApp Manager

WhatsApp Manager > Account tools > Message templates > Create template.
For each one: Category **Utility**, Language **English** (code `en`), the
**exact** name below, and the body below (the `{{n}}` are variables; type the
sample values Meta asks for). No header, footer or buttons.

### 1. `dhara_safety_invite`
```
{{1}} has asked you to be their safety contact on DHARA. If you agree, you will get a WhatsApp message when they start a journey, if they do not check in on time, if they ask for help, and when they arrive. You do not need the app. Please answer here: {{2}}
```
Samples: `Priya`, `https://example.com/invite/abc`

### 2. `dhara_journey_started`
```
{{1}} has started a journey to {{2}} and expects to arrive by {{3}}. You are their safety contact on DHARA. {{4}}
```
Samples: `Priya`, `Office`, `6:30 PM on 10 December`, `You will get a message if they do not check in on time.`

### 3. `dhara_missed_checkin`
```
Safety alert: {{1}} has not checked in on DHARA. They expected to arrive by {{2}}. Please try to contact them now. {{3}}
```
Samples: `Priya`, `6:30 PM on 10 December`, `Last known area: Indiranagar. If you cannot reach them and are worried, call 112.`

### 4. `dhara_help_requested`
```
Safety alert: {{1}} asked for help on DHARA at {{2}}. Please contact them now. {{3}}
```
Samples: `Priya`, `6:42 PM on 10 December`, `Last known area: Indiranagar. If you cannot reach them and are worried, call 112.`

### 5. `dhara_arrived_safe`
```
{{1}} has arrived safely. Their DHARA journey has ended. Thank you for being their safety contact.
```
Sample: `Priya`

If Meta approves a template under a different language code (for example
`en_US`), set `WHATSAPP_TEMPLATE_LANG` to that code. If you change any wording
or the number of variables, the code in `services/whatsapp.py` (`TEMPLATES`)
must change too.

## Step 2: settings on Railway (the owner types these)

| Setting | What it is |
|---|---|
| `WHATSAPP_ACCESS_TOKEN` | Permanent token of a **System User** (Business Settings > Users > System users > Generate token, permissions `whatsapp_business_messaging` and `whatsapp_business_management`). Not the 24-hour test token. Secret. |
| `WHATSAPP_PHONE_NUMBER_ID` | WhatsApp Manager > Phone numbers > the sending number > **Phone number ID** (a long number, not the phone number itself). |
| `PILOT_WHATSAPP_NUMBERS` | Optional while testing: only these numbers get real messages, separated by commas, e.g. `+91 98765 43210, +91 91234 56780`. Remove it to message everyone. |
| `WHATSAPP_TEMPLATE_LANG` | Optional, default `en`. |
| `WHATSAPP_GRAPH_VERSION` | Optional, default `v24.0`. |
| `PUBLIC_BASE_URL` | Must already be set (https address of the server) — the invitation and "see where they are" links are built on it. Without it no WhatsApp invitation is sent. |

The channel is live in the `push_only` and `production` profiles when
`OUTBOUND_MODE=live`. Without the token and phone number id nothing is sent;
every attempt is kept in `qa_outbox` (kind `whatsapp`) instead.

Check: `GET /api/health` (outbound policy) shows `"whatsapp": "live"` and
`"whatsapp_configured": true`. Each send is logged in the `whatsapp_messages`
collection (number masked, Meta message id or error code).

## Cost (India, Meta list price from 1 Oct 2026, before 18% GST)

Utility template ₹0.115 per delivered message. Example: 3 alerts to 3 people
on one journey = 9 messages ≈ ₹1.22 with GST.

## Not done yet

- Delivery/read receipts and STOP replies (needs a Meta webhook).
- Guardians who accepted before this change must be invited again to get
  WhatsApp.
- Messages are English only.
