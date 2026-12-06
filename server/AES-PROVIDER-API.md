# AES provider API — the `mgl-eei/1` contract

This document is for an **AES filing provider** (a CBP-certified AES software company) that
transmits MGL's EEI filings to AESDirect / ACE. MGL Operations sends each filing as one JSON
document and reads AES's answer (ITN, warning or fatal error) back. The provider maps these
fields to its own AES message.

MGL does **not** need a provider to file. By default (`Keyed into ACE AESDirect by staff`) the
same worksheet is keyed into ACE by hand and AES's answer is recorded on the filing. The provider
API is switched on in **API & Integrations → AES / ITN**, and only an API administrator can do that.

Code: `server/integrations/aes.js` (connector), `server/aes.js` (routes, statuses),
`server/aes-rules.js` (field rules, `eei()` builds the body below).

---

## 1. Settings (API & Integrations → AES / ITN)

| Setting | Server variable (fallback) | Meaning |
|---|---|---|
| How EEI filings are sent | `AES_CHANNEL` | `ace` (default, keyed by staff) or `api` (this contract) |
| AES environment | `AES_ENV` | `test` (default: certification, nothing reaches CBP) or `production` |
| Filing API address | `AES_API_URL` | `https://…` — filings are `POST`ed here |
| Status address | `AES_STATUS_URL` | Optional. `GET` for one filing's answer; `{id}` is replaced by the provider's filing id. Without it: `<Filing API address>/<id>` |
| How the key is sent | `AES_API_AUTH` | `bearer` (default: `Authorization: Bearer <key>`), `header` (key in its own header), `none` |
| Header name for the key | `AES_API_HEADER` | For `header`, e.g. `X-Api-Key` |
| API key / token | `AES_API_KEY` | Issued by the provider. Stored encrypted; never shown again or sent to the browser |
| Call-back signing secret | `AES_WEBHOOK_SECRET` | At least 32 characters, the same value at the provider. *Generate signing secret* makes a 64-character one. Without it, answers are polled |

Values saved in API & Integrations override the server variables.

**Outbound safety.** Calls go to `https://` public addresses only (no localhost, private networks
or cloud metadata addresses), redirects are not followed, and the timeout is 30 seconds.
`AES_ALLOW_LOCAL=1` allows `http://localhost` for a local mock provider. It is for testing only
and is ignored when `NODE_ENV=production`.

**Test button.** *Test connection* sends `GET` to the status address (with `connection-test` as the
id) or to the filing address. No filing is sent. 401 / 403 means the key was refused, 5xx a provider
error, and 3xx a redirect (enter the final address). Any other answer means the provider was reached.

---

## 2. Sending a filing

`POST <Filing API address>`, `Content-Type: application/json`, with the key as configured.

Three actions, the same body shape:

| `action` | When | Notes |
|---|---|---|
| `add` | First filing of a shipment | `shipment.itn` absent |
| `replace` | Correction of an accepted filing | `shipment.itn` = the ITN AES gave; the full corrected filing is sent |
| `cancel` | Shipment not exported | `shipment.itn` and `shipment.cancel_reason` set |

Before sending, MGL checks the filing with the usual AES fatal-error rules. Every send also needs:

- a second check by another person, or the sender explicitly confirms sending without one;
- the sender confirms the environment (`test` / `production`).

### Body

Empty values are left out. Codes are the ACE / AES codes (Schedule B, Schedule D / K ports, ISO
countries, MOT, EIC, license codes, UOM).

```json
{
  "schema": "mgl-eei/1",
  "environment": "test",
  "action": "add",
  "filer": { "id_type": "E", "id": "651234567", "name": "MIAMI GLOBAL LINES LLC" },
  "shipment": {
    "srn": "MGL26000017",
    "filing_option": "2",
    "routed": false, "related": false, "hazmat": false,
    "mot": "10", "port_export": "5201", "port_unlading": "45313",
    "country_destination": "NG", "state_origin": "FL",
    "departure_date": "2026-12-20",
    "carrier_id": "MAEU", "conveyance": "GRANDE TEXAS", "transport_ref": "GR8801015",
    "inbond_code": "70"
  },
  "parties": {
    "usppi": { "name": "…", "id_type": "E", "id": "…", "contact": "…", "phone": "…", "email": "…",
               "address1": "…", "city": "…", "state": "FL", "postal": "33172", "country": "US" },
    "ultimate_consignee": { "name": "…", "consignee_type": "R", "address1": "…", "city": "…", "country": "NG" },
    "intermediate_consignee": { "…": "only when there is one" },
    "authorized_agent": { "name": "MIAMI GLOBAL LINES LLC", "id_type": "E", "id": "…", "…": "…" },
    "fppi": { "…": "only for a routed export" }
  },
  "commodities": [
    { "line": 1, "eic": "OS", "schedule_b": "8703230190", "description": "USED PASSENGER MOTOR VEHICLES",
      "qty1": 2, "uom1": "NO", "weight_kg": 3850, "value_usd": 24000, "origin": "D", "license_type": "C33",
      "used_vehicles": [
        { "id_type": "V", "id": "1FTFW1E50NFA12345", "title_no": "…", "title_state": "TX" }
      ] }
  ],
  "equipment": [ { "number": "MSKU1234565", "seal": "…" } ],
  "reference": { "mgl_ref": "MGL-2026-01015", "filing_id": 17 },
  "callback_url": "https://<mgl-server>/api/aes/callback"
}
```

- `shipment.srn` is MGL's Shipment Reference Number (prefix + year + 6 digits). It is unique and
  never reused. Use it to match answers to filings.
- `filing_option` is always `2` (predeparture).
- `callback_url` is only sent when a signing secret is set.
- The year, make / model and value per vehicle are MGL's own notes and are not sent.

### Response to the POST

Any 2xx answer means the filing was **delivered**. The provider can answer at once with AES's
answer (see §3), or return its own filing id and answer later.

| HTTP | MGL does |
|---|---|
| 2xx with an answer | Records it (ITN, warning, fatal) |
| 2xx without an answer | Stores the provider's id; waits for a call-back, and polls the status address after 2, 3, 5, 10, 15, 30 and 60 minutes, then hourly for about 3 days |
| 400 / 422 | The filing was refused: recorded as **FATAL** with the message, the filing goes back to the user to fix |
| 401 / 403, 3xx, 5xx, timeout | **Not delivered.** The filing goes back to *ready* (or *accepted* for a correction) and can be sent again |

---

## 3. AES's answer

The same JSON shape is accepted in the `POST` response, from the status address, and in a
call-back. The fields are read flexibly, and a `data` object is merged into the top level.

| Field (any of) | Meaning |
|---|---|
| `id`, `filing_id`, `provider_ref`, `reference`, `transaction_id` | The provider's id for this filing |
| `srn` | MGL's SRN (used to match a call-back when the provider id is not known yet) |
| `status`, `response`, `result`, `response_type`, `state` | See below |
| `itn`, `ITN`, `internal_transaction_number` | `X` + 14 digits |
| `code` | AES response code |
| `message` | Text, plus `messages[]` or `errors[]` (strings or `{code, severity, text}`), up to 20 |
| `event_id`, `message_id`, `notification_id` | Unique id of this answer; a repeated id is ignored (replay protection) |
| `action` | `add`, `replace` or `cancel`, when the answer is for a specific transmission |

`status` values (case and `-` / space do not matter):

| Provider says | MGL records |
|---|---|
| `accepted`, `accept`, `ok`, `success`, `approved` | ACCEPTED |
| `warning`, `accepted_with_warning` | WARNING (accepted, with an ITN) |
| `verify` | VERIFY |
| `compliance`, `compliance_alert` | COMPLIANCE ALERT |
| `informational`, `info` | INFORMATIONAL (a note; no status change unless it carries an ITN) |
| `rejected`, `reject`, `fatal`, `error`, `failed` | FATAL |
| `pending`, `queued`, `submitted`, `received`, `processing`, `in_progress`, `sent`, `transmitted`, `awaiting_response` | Still waiting |

An answer with a valid ITN and no pending status counts as accepted.

**What MGL does with it.**

- **Accepted / warning / verify / compliance:** the ITN is stored on the filing and written to
  the dock receipt and B/L linked to the filing (their ITN field).
- **Fatal:**
  - for an `add`: the filing becomes *rejected*;
  - for a `replace`: *correction needed*;
  - for a `cancel`: the filing stays accepted.
- **Cancel accepted:** the filing becomes *cancelled* and the ITN is removed from the dock receipt
  and B/L.
- **An ITN that is already on another MGL filing:** not applied; the filing gets a warning instead.

---

## 4. Call-back (optional, recommended)

`POST https://<mgl-server>/api/aes/callback` with the answer JSON above and two headers:

```
X-MGL-Timestamp: <Unix time in seconds>
X-MGL-Signature: sha256=<hex HMAC-SHA256(secret, "<X-MGL-Timestamp>." + <raw request body>)>
```

- The signature is computed over the exact bytes sent.
- A timestamp more than 5 minutes off is refused, and so is a wrong signature (401).
- Without a secret set at MGL: 503. An unknown filing: 404.
- A repeated `event_id` answers `{"ok":true,"duplicate":true}` and changes nothing.
- A "still processing" call-back is logged on the filing's history.
- The address accepts at most 600 calls an hour from one IP address.

Example (Node):

```js
const ts = Math.floor(Date.now() / 1000), raw = JSON.stringify(answer);
const sig = 'sha256=' + crypto.createHmac('sha256', SECRET).update(ts + '.' + raw).digest('hex');
await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MGL-Timestamp': String(ts), 'X-MGL-Signature': sig }, body: raw });
```

---

## 5. Going live

1. The provider gives MGL a test address, a key and its status address. Set them and click *Test connection*.
2. Generate the signing secret, give it to the provider, and give them the call-back address shown on the page.
3. Send test filings (`environment: "test"`): an accepted one, one with a fatal error, a correction and a cancellation.
4. When the provider confirms MGL is certified, switch the environment to **Production**.
   Every send then shows *PRODUCTION* and must be confirmed.
