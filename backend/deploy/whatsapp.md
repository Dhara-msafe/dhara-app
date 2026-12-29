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
**exact** name below, and the body below. Use the WhatsApp account **calvitech**, not the Test Messaging Account (the `{{n}}` are variables; type the
sample values Meta asks for). No header, footer or buttons.

Every body starts with "Hi {{1}}," (the trusted person's first name, or
"there") and ends with fixed text: Meta rejects a template that starts or ends
with a variable.

### 1. `dhara_safety_invite`
```
Hi {{1}}, {{2}} has added you as a trusted contact on DHARA, a personal safety app. If you agree, you will get a WhatsApp update when they start a Head Out journey, if they miss a check-in, if they ask for help, and when they arrive. You do not need to install the app. Please accept or decline here: {{3}} Thank you.
```
Samples: `Anita`, `Priya`, `https://dhara.example.com/invite/abc123`

### 2. `dhara_journey_started`
```
Hi {{1}}, {{2}} has started a Head Out journey to {{3}} and expects to arrive by {{4}}. You will get another message if they do not check in on time. You are receiving this because you are their trusted contact on DHARA.
```
Samples: `Anita`, `Priya`, `Office`, `6:30 PM on 10 December`
(An earlier version with a free-text `{{5}}` was flagged by Meta as marketing.)

### 2c. `dhara_journey_live_v2` (12 Dec 2026, sent first; same variables and button as 2b)
Utility, English (`en`). Body, on separate lines:
```
Hi {{1}},

*{{2}} has started a journey* and added you as a trusted contact.

📍 *Going to:* {{3}}
🕒 *Expected to arrive by:* {{4}}

👉 Tap *View live journey* below to follow the trip on a map: the planned route, where they are now, and how long until they arrive. The page updates by itself.

If they do not check in on time, or ask for help, you will get another message.

The link works only while the journey is open. Please do not forward it.

— DHARA safety alerts
```
Button: same as 2b (Visit website, dynamic, "View live journey", same URL).

### 3. `dhara_missed_checkin`
```
Hi {{1}}, {{2}} has not checked in on their DHARA Head Out journey. They expected to arrive by {{3}}. Please try to contact them now. {{4}} You are receiving this because you are their trusted contact on DHARA.
```
Samples: `Anita`, `Priya`, `6:30 PM on 10 December`, `Last known area: Indiranagar. If you cannot reach them and are worried, call 112.`

### 4. `dhara_help_requested`
```
Hi {{1}}, {{2}} pressed the Help button on their DHARA Head Out journey at {{3}}. Please contact them now. {{4}} You are receiving this because you are their trusted contact on DHARA.
```
Samples: `Anita`, `Priya`, `6:42 PM on 10 December`, `Last known area: Indiranagar. If you cannot reach them and are worried, call 112.`

### 5. `dhara_arrived_safe`
```
Hi {{1}}, {{2}} has arrived safely and their DHARA Head Out journey has ended. Thank you for being their trusted contact.
```
Samples: `Anita`, `Priya`

### 6. Spaced-out versions with buttons: `_v3` (12 Dec 2026, sent first)
Same style as 2c: separate lines, bold labels, emojis, link in a button.
Order tried: `_v3`, then `_v2`, then the original. The `_v2` set
(`dhara_safety_invite_v2`, `dhara_journey_started_v2`, `dhara_missed_checkin_v2`,
`dhara_help_requested_v2`, `dhara_arrived_safe_v2`) was submitted on 12 Dec
in WhatsApp Manager: spaced out with emojis but the SAME variables as the
originals (links still in the text). See WhatsApp Manager for their exact text. All Utility, English (`en`). Do not reuse a variable
and keep fixed text after the last one (Meta rules).

#### 6a. `dhara_safety_invite_v3` (2 variables + button)
```
Hi {{1}},

🤝 *{{2}} would like you to be their trusted contact* on DHARA, a personal safety app.

If you accept, you will get a WhatsApp message when they:
🚶 start a journey (with a live map link)
⏰ miss a check-in
🆘 ask for help
✅ arrive safely

You do not need to install anything. Tap *View invitation* below to accept or decline.

— DHARA safety alerts
```
Samples: `Anita`, `Priya`.
Button: Visit website, dynamic, text "View invitation", URL
`https://api.askdhara.in/api/trusted-circle/invitation/email/{{1}}`, sample `AbCdEf123`.

#### 6b. `dhara_missed_checkin_v3` (4 variables + button)
```
Hi {{1}},

⏰ *{{2}} has not checked in yet*

🕒 *Was expected by:* {{3}}
📍 *Last known area:* {{4}}

📞 Please try to call them now.
🆘 If you cannot reach them and you are worried, call *112*.

👉 Tap *View live journey* below to see where they are on a map right now.

— DHARA safety alerts
```
Samples: `Anita`, `Priya`, `6:30 PM on 10 December`, `Indiranagar`.
Button: same as 2b ("View live journey", `https://api.askdhara.in/api/guardian/live/{{1}}`).

#### 6c. `dhara_help_requested_v3` (4 variables + button)
```
Hi {{1}},

🆘 *{{2}} has asked for help*

🕒 *Asked at:* {{3}}
📍 *Last known area:* {{4}}

📞 Call them right away.
🚓 If you cannot reach them, call *112* (police / emergency).

👉 Tap *View live journey* below to see where they are on a map right now.

— DHARA safety alerts
```
Samples: `Anita`, `Priya`, `6:42 PM on 10 December`, `Indiranagar`.
Button: same as 2b.

#### 6d. `dhara_arrived_safe_v3` (4 variables, no button)
```
Hi {{1}},

✅ *{{2}} has arrived safely*

📍 *Arrived at:* {{3}}
🕒 *Time:* {{4}}

The journey is over and their live location is no longer shared with you. Thank you for looking out for them 💙

— DHARA safety alerts
```
Samples: `Anita`, `Priya`, `Office`, `7:05 PM on 10 December`.

### 7. Family Journey templates (16 Dec 2026, 4 new, all Utility, English `en`)
Family wording, no location, no live map. Sent first for Family Journey; until
Meta approves them the older wording above goes out instead.

#### 7a. `dhara_family_invite` (2 variables + button)
```
Hi {{1}},

👨‍👩‍👧 *{{2}} added you as family* for their trips on DHARA.

Tap *OK* below and you will get a message when they reach their place, miss a check-in or ask for help.

You do not need to install anything.

— DHARA family updates
```
Samples: `Amma`, `Asha`.
Button: Visit website, dynamic, text "Open and tap OK", URL
`https://api.askdhara.in/api/family/ok/{{1}}`, sample `AbCdEf123`.

#### 7b. `dhara_family_missed_checkin` (4 variables, no button)
```
Hi {{1}},

⏰ *{{2}} missed a check-in*

📍 *Trip to:* {{3}}
🕒 *Check-in was due by:* {{4}}

This does not mean something is wrong. Please try to call them.
🆘 If you cannot reach them and you are worried, call *112*.

— DHARA family updates
```
Samples: `Amma`, `Asha`, `College gate`, `10:30 PM on 16 December`.

#### 7c. `dhara_family_help` (4 variables, no button)
```
Hi {{1}},

🆘 *{{2}} asked for help*

📍 *Trip to:* {{3}}
🕒 *Asked at:* {{4}}

📞 Please call them right away.
🚓 If you cannot reach them, call *112*.

— DHARA family updates
```
Samples: `Amma`, `Asha`, `College gate`, `10:42 PM on 16 December`.

#### 7d. `dhara_family_arrived` (4 variables, no button)
```
Hi {{1}},

✅ *{{2}} reached their place*

📍 *Place:* {{3}}
🕒 *Arrived at:* {{4}}

Thank you for looking out for them 💙

— DHARA family updates
```
Samples: `Amma`, `Asha`, `College gate`, `10:02 PM on 16 December`.

When a person did not allow location, missed check-in and help go out in the
older wording (no live button, no area).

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
| `WHATSAPP_TEMPLATE_LANGS` | Leave unset until Meta has approved the templates in Hindi (`hi`), Telugu (`te`), Tamil (`ta`), Kannada (`kn`), Malayalam (`ml`), Marathi (`mr`), Bengali (`bn`), Gujarati (`gu`), Punjabi (`pa`), Odia (`or`), Assamese (`as`), Nepali (`ne`), Urdu (`ur`), Sindhi (`sd`), Maithili (`mai`), Konkani (`kok`), Sanskrit (`sa`), Dogri (`doi`), Kashmiri (`ks`), Bodo (`brx`), Manipuri (`mni`) or Santali (`sat`), then list the approved ones, for example `hi,te`. People then get the language chosen for them; anything not approved still goes out in English. |
| `WHATSAPP_GRAPH_VERSION` | Optional, default `v24.0`. |
| `PUBLIC_BASE_URL` | Must already be set (https address of the server) — the invitation and "see where they are" links are built on it. Without it no WhatsApp invitation is sent. |

The channel is live in the `push_only` and `production` profiles when
`OUTBOUND_MODE=live`. Without the token and phone number id nothing is sent;
every attempt is kept in `qa_outbox` (kind `whatsapp`) instead.

Check: `GET /api/health` (outbound policy) shows `"whatsapp": "live"` and
`"whatsapp_configured": true`. Each send is logged in the `whatsapp_messages`
collection (number masked, Meta message id or error code).

## Step 3: delivery reports (webhook)

Meta accepts a message at once and only later says, by webhook, whether it
was delivered, read or failed (and why). Endpoint: `/api/whatsapp/webhook`.

1. Railway: add `WHATSAPP_VERIFY_TOKEN` (any long random word you make up) and
   `WHATSAPP_APP_SECRET` (developers.facebook.com > AskDhara > App settings >
   Basic > App secret). Both are secrets; type them yourself.
2. developers.facebook.com > AskDhara > WhatsApp > Configuration > Webhook >
   Edit: Callback URL `https://<server>/api/whatsapp/webhook`, Verify token =
   the same word > Verify and save. Then under Webhook fields subscribe
   **messages**.
3. Results land on each `whatsapp_messages` record (`delivery_status`,
   `error_code`, `error_title`) and failures are logged as
   `[whatsapp] delivery FAILED ... code=...`. A reply of STOP turns WhatsApp
   off for that number.

## Cost (India, Meta list price from 1 Oct 2026, before 18% GST)

Utility template ₹0.115 per delivered message. Example: 3 alerts to 3 people
on one journey = 9 messages ≈ ₹1.22 with GST.

## Not done yet

- Guardians who accepted before this change must be invited again to get
  WhatsApp.
- Messages are English only.

## 7. Women's Shield PIN reset code (Authentication template)

Create in WhatsApp Manager > Message templates > Create template:

- Category: **Authentication** (not Utility)
- Name: `dhara_pin_code`
- Language: English (`en`)
- Code delivery: **Copy code** (button text "Copy code")
- Tick "Add security recommendation" (adds: "For your security, do not share this code.")
- Tick "Add expiry time for the code": **10 minutes**

Meta writes the body itself: "*{{1}}* is your verification code. For your security, do not share this code." with footer "This code expires in 10 minutes."

The server sends it from `backend/api/shield_pin_router.py` (`/api/shield-pin/reset/request`) with the code as body variable 1 and as the copy-code button parameter. Until the template is approved, the code still goes by email.

## 8. Silent alert (17 Dec 2026, Utility template)

- Category: **Utility**, Name: `dhara_silent_alert`, Language: English (`en`), no header, no buttons.
- Body (4 variables):

```
Hi {{1}}, {{2}} has sent you a silent alert from DHARA and may need help.

*Time:* {{3}}
*Location:* {{4}}

Please try to reach them now. If you cannot reach them and are worried, call 112.
```

- Footer: `You get this because you are in their DHARA trusted circle.`
- Variables: contact first name, her name, time (IST), Google Maps link or "Not shared".
- Sent from `backend/api/silent_alert_router.py` (`POST /api/silent-alert/send`) to accepted no-app contacts who agreed to WhatsApp and allow emergency requests. Until it is approved, `dhara_help_requested_v2` goes out instead. App users get a push (alert type `silent_alert`).

## 9. Stop sharing + Invitation accepted (17 Dec 2026, 2 Utility templates)

Callistus: "every notification on both the app and WhatsApp". These two were app-only.

**`dhara_sharing_ended`** · Category **Utility** · English (`en`) · no header, no buttons · 2 variables

```
Hi {{1}}, {{2}} has stopped sharing their journey with you on DHARA.

You can no longer see their location. Nothing else is needed from you.
```

- Footer: `You get this because you are in their DHARA trusted circle.`
- Variables: contact first name, her name. Sent from `api/journey_router.py` (alert type `sharing_ended`) to every accepted person in the journey's circle, Head Out and Family Journey.

**`dhara_invite_accepted`** · Category **Utility** · English (`en`) · no header, no buttons · 2 variables

```
Hi {{1}}, {{2}} accepted your DHARA invitation.

They will now get your alerts. You can see them in Trusted circle in the DHARA app.
```

- Footer: `DHARA · Your legal rights. Always with you.`
- Variables: her first name, the name of the person who accepted. Sent once per invitation to her own account phone (`api/trusted_circle_router.py` `_whatsapp_owner_accepted`), never to a number that replied STOP.

Until Meta approves each one, the send fails quietly and is logged in `whatsapp_messages`; the app notification still goes.

## 10. May be off route (18 Dec 2026, Utility template)

Callistus: when she goes a different way and does not answer "Are you okay?", her circle must know, loud, on the app AND WhatsApp. Sent by `api/deadline_worker.py` `_run_deviation` 5 minutes after the phone asked her and she did not tap "I'm okay" or "Need help" (alert type `route_deviation`). Respects her "Do nothing" choice for missed responses.

**`dhara_off_route`** · Category **Utility** · English (`en`) · no header, no buttons · 4 variables

```
Hi {{1}},

↪️ *{{2}} may be off their route*

Their DHARA journey is going a different way, and they have not answered the app's "Are you okay?" check since *{{3}}*.

{{4}}

Please call them to check they are okay.
```

- Footer: `You get this because you are in their DHARA trusted circle.`
- Sample values: `Vivek`, `Asha`, `8:42 PM on 18 December`, `Last known area: Banjara Hills. Follow it live: https://api.askdhara.in/api/guardian/live/abc123 If you cannot reach them and are worried, call 112.`
- {{4}} is the same "details" line the v2 missed check-in / help messages use (area if she shares location, live link, 112).

- Submitted 19 Dec 2026 6:25 AM IST (Utility, en), In review. Meta does not allow a variable twice, so the last line says "them" instead of {{2}}.

Until Meta approves it, the send fails quietly and is logged in `whatsapp_messages`; the loud app alert still goes.

## 11. "I'm safe" after a silent alert (18 Dec 2026, Utility template)

- Category: **Utility**, Name: `dhara_all_clear`, Language: English (`en`), no header, no buttons.
- Body (3 variables):

```
Hi {{1}}, {{2}} says they are safe. The silent alert they sent at {{3}} was a false alarm.

You do not need to do anything now. If you are still worried, try to reach them, or call 112.
```

- Footer: `You get this because you are in their DHARA trusted circle.`
- Variables: contact first name, her name, time of the alert (IST, e.g. `7:42 PM on 18 December`).
- Samples for Meta: Priya / Anjali / 7:42 PM on 18 December.
- Sent from `backend/api/silent_alert_router.py` (`POST /api/silent-alert/all-clear`) to the same people the silent alert goes to (accepted, emergency requests on, agreed to WhatsApp). App users get a push (alert type `silent_alert_clear`).
- Never tells anyone to stop caring: she may have been made to tap "I'm safe".
- Until Meta approves it, WhatsApp is skipped and logged; the push still goes and the call still succeeds.


## 12. Not moving + Location lost (21 Dec 2026, 2 Utility templates)

Sent by `deadline_worker._run_stops` (push + live map banner go anyway; until
Meta approves these, the WhatsApp send fails and is logged). Same shape as
`dhara_off_route`: 4 variables, no header, no buttons, ends with fixed text.

**`dhara_not_moving`** · Category **Utility** · English (`en`)

```
Hi {{1}},

⏸ *{{2}} has not moved for a while*

Their DHARA journey has stayed in one place since *{{3}}*, and they have not answered the app's "Are you okay?" check.

{{4}}

Please call them to check they are okay.
```

**`dhara_location_lost`** · Category **Utility** · English (`en`)

```
Hi {{1}},

📍 *We lost {{2}}'s location*

Their phone stopped sending its location at *{{3}}* during a DHARA journey. It may be switched off or out of battery.

{{4}}

Please call them to check they are okay.
```

Sample values: {{1}} Ravi · {{2}} Asha · {{3}} 5:12 PM · {{4}} Last known area: Hasanparti. Follow it live: https://api.askdhara.in/api/guardian/live/… If you cannot reach them and are worried, call 112.

## 13. "I'm safe" and "ended the journey" (29 Dec 2026)

During a Head Out journey "I'm safe" no longer ends it, so it has its own
message. Both templates: category Utility, language English (`en`), no header,
footer or buttons, three variables: contact's name, traveller's name, time.

| Template | Sent when | If it is not approved yet |
|---|---|---|
| `dhara_says_safe` | she taps I'm safe and the journey goes on | nothing on WhatsApp (push and email still go) |
| `dhara_journey_ended` | she ends the journey before the destination | `dhara_sharing_ended` is sent, as before |

Go live only after `dhara_says_safe` is approved. Templates are looked up by
name, so nothing has to be set on the server.

Status 29 Dec 2026: `dhara_journey_ended` approved, `dhara_says_safe` in review. Exact text:

`dhara_says_safe`
```
Hi {{1}},

✅ *{{2}} says they are safe.*

🕒 *Time:* {{3}}

Their journey is still on. You will get another message when they arrive, or if they need help.

If you are still worried, please call them.

You are receiving this because you are their trusted contact on DHARA.

— DHARA safety alerts
```

`dhara_journey_ended`
```
Hi {{1}},

✅ *{{2}} says they are safe and has ended their journey.*

🕒 *Time:* {{3}}

You can no longer see their location. DHARA has not confirmed that they reached the destination.

If you are still worried, please call them.

You are receiving this because you are their trusted contact on DHARA.

— DHARA safety alerts
```
