# MGL Freight Quotation, Booking, CRM, Dock Receipt, Documentation (B/L) & Management Dashboard — PostgreSQL backend

This folder holds the server side of the **Freight Quotation module**. The page (`public/index.html`) works on its own in "Browser only" mode. Point it at this API and every quotation is saved in PostgreSQL, shared by all users.

```
backend/
├── server.js                         Express API (Node 18+)
├── sql/001_mgl_quotation_schema.sql  Quotation schema + master job register (safe to re-run)
├── sql/002_mgl_booking_schema.sql    Booking module schema (safe to re-run)
├── sql/003_mgl_crm_schema.sql        CRM module schema (safe to re-run)
├── sql/004_mgl_dock_receipt_schema.sql  Dock Receipt module schema (safe to re-run)
├── sql/005_mgl_mis_schema.sql        Dashboard / management reports schema (safe to re-run)
├── sql/006_mgl_documentation_schema.sql  Master & House B/L schema (safe to re-run)
├── public/index.html                 Freight Quotation module (served at /)
├── public/booking.html               Booking module (served at /booking.html)
├── public/crm.html                   CRM module (served at /crm.html)
├── public/doc-receipt.html           Documentation / Dock Receipt module (served at /doc-receipt.html)
├── public/dashboard.html             Dashboard + Management Report System (served at /dashboard.html)
├── public/documentation.html         Documentation — Master B/L SI + MGL House B/L (served at /documentation.html)
├── .env.example                      Configuration template
└── package.json
```

## 1. Install (about 10 minutes)

1. **Database.** Use PostgreSQL 15 or newer (tested on 16), on your own server or a managed service (Azure, AWS RDS, Supabase). Create the database and the API's login user:
   ```sql
   CREATE DATABASE mgl;
   CREATE USER mgl_api WITH PASSWORD 'strong-password' CREATEROLE;   -- CREATEROLE lets the migration create the security role
   GRANT ALL ON DATABASE mgl TO mgl_api;
   ```
   If your provider does not allow CREATEROLE, ask the DBA to run `CREATE ROLE mgl_rls NOLOGIN; GRANT mgl_rls TO mgl_api;` once.
2. **API.**
   ```bash
   npm install
   cp .env.example .env        # set DATABASE_URL, SMTP (Microsoft 365) and the first admin
   npm run migrate             # creates schema "mgl" and the security rules
   node server.js --create-admin owner@miamigloballines.com "Owner Name" 'Str0ng-Passw0rd'
   npm start                   # http://localhost:8080
   ```
3. **Sign in.** Open `https://<server>/`, sign in as the Management user, then go to **Users & teams**: add the teams, each Team Director and the employees (their Microsoft 365 email is their login). Each person gets a temporary password and chooses their own at first sign-in.
4. **Old records.** Records saved before sign-in existed have no owner and only Management can see them. In **Users & teams → Records without an owner**, assign each group to its person.

Put HTTPS in front of the API (nginx, Caddy, IIS, or your cloud's load balancer) and set `COOKIE_SECURE=1` and `TRUST_PROXY=true`.
Moving to our own server (VPS): follow the security checklist in **`MOVING-TO-VPS.md`**.

## 1a. Sign-in and access by hierarchy

| Role | Sees and edits | Extra rights |
|---|---|---|
| Employee | Only their own jobs | — |
| Team Director | Their own jobs and every job of their team members | Reassign jobs within the team, delete CRM companies, edit the carrier list |
| Management (New Jersey) | Every team and every record | Users and teams, hand-over of jobs, company settings, targets, QuickBooks connection, sign-in log |

- **Ownership.** A job (MGL Ref) belongs to the person who created it and to their team. Everything under that MGL Ref follows the job: quotation, booking, dock receipt, B/L and invoices. So a Team Director who prepares the B/L or invoice for an employee's job keeps it in that employee's file.
- **Shared data.** The CRM (customers and vendors), carrier list and invoice billing contacts are shared by everyone.
- **Cost and margin.** Visible to anyone who can see the job, so employees see buy rates and profit on their own jobs.
- **Team changes.** When someone moves team, their past jobs stay with the old team. **Users & teams → Hand over or move jobs** moves them if needed, and also hands over a leaver's jobs.
- **Enforced in the database.** Every signed-in request runs in PostgreSQL as role `mgl_rls`, with the user, role and team set. Row-level security policies (`sql/008`) filter every table and view. So the rule holds in every module, report and export, even if a route forgets to filter.
- **Sessions and passwords.**
  - Passwords are hashed with scrypt.
  - Sessions use an HttpOnly cookie; only a hash of the token is stored.
  - Sessions expire after 2 hours idle and 12 hours at most (`SESSION_IDLE_MIN`, `SESSION_MAX_HOURS`).
  - 5 wrong passwords lock the account for 15 minutes.
  - Cross-site requests are refused.
  - Forgot-password emails a 1-hour link through SMTP (Microsoft 365: `smtp.office365.com:587`).
- **Same PC, different person.** When another person signs in on a shared computer, the previous person's cached records are removed from the browser.

**Security hardening (sql/009)**
- Rate limits are counted in PostgreSQL, so every server instance shares them:
  - sign-in: 30 per IP and 15 per email per 15 minutes;
  - password reset: 5 per IP and 3 per email per hour;
  - outbound email and carrier submissions: 60 per user per hour;
  - AI: 150 per user per hour;
  - API: 3,000 requests per user per 5 minutes.
- The request role `mgl_rls` cannot read password hashes, sessions, the sign-in log or the QuickBooks token.
- Emailing, carrier submission and QuickBooks actions first check that the record is visible to the user.
- Passwords use scrypt with N=2^17, r=8, p=1. Older hashes are upgraded at the next sign-in.
- Every response carries a Content-Security-Policy and other security headers.
- State-changing requests must be same-origin JSON.
- 500 errors return a reference code only; the details stay in the server log.

**Security hardening (sql/012–013)**
- **Strict script policy.** Scripts run only from this server or with a one-time nonce stamped on each page per request (no `'unsafe-inline'`, `script-src-attr 'none'`). Injected markup such as `onerror=` or `javascript:` links cannot run. Pages must not use inline `on…=` handlers.
- **Record ids** sent by the browser must be plain (`A-Z a-z 0-9 - _ . :`, 80 characters at most). Document numbers (invoice, HBL/MBL, DR, CRM code) may not contain `< > " ' \``. Carrier portal links must be `http(s)`.
- **QuickBooks links.** An invoice can only be linked to a QuickBooks id that this server created (`mgl.qbo_doc`), and each id to one invoice.
- **Two-step sign-in (TOTP).** Each user can turn it on under **My account**: scan the QR code with Microsoft Authenticator, Google Authenticator or 1Password, then keep the 10 one-time recovery codes.
  - Set `MFA_REQUIRED_ROLES=management` (or `management,director,employee`) to make it mandatory. Users in those roles must set it up before they can work, and cannot turn it off.
  - Management can reset it for a user who lost their phone (**Users & teams → Edit → Reset two-step sign-in**).
  - **Pause for a testing phase:** `TWO_STEP_SIGNIN=off` lets everyone sign in with the password only, and API & Integrations opens without it. My account shows "Paused". Authenticator apps already set up are kept; remove the setting (and redeploy) to switch it back on.
  - `node server.js --create-admin …` also clears it, as the break-glass for a locked-out Management account.
- More rate limits: changing your password allows 10 attempts per 15 minutes; two-step codes allow 5 per sign-in, and wrong codes count towards the account lock.
- Management report emails accept real PDF, XLSX and CSV attachments only.
- `DEMO_SEED=1` creates demo users only when `DEMO_PASSWORD` is set. There is no default password in the code.
- **Go-live (December 2026, `server/golive.js`).** On the first start-up after it was deployed, the demo company was replaced, once (marker `golive_v1` in `mgl.app_setting`, logged as `GO_LIVE` in the audit log): a full copy of every table went to schema `mgl_backup_golive`; jobs, quotations, bookings, dock receipts, B/Ls, invoices, clients, CRM companies and targets were deleted and MGL Ref numbering restarted; the demo users and teams were switched off; Team Montclair, Team Empire State and the MGL accounts were created. Settings, API keys, charge codes, carriers, the rate library and the logs were kept. New accounts have no known password: Management gives each person a one-time password with **Users & teams → Edit → Reset password**. Demo data is never created again, whatever `DEMO_SEED` says. Drop the copy once nobody needs it: `DROP SCHEMA mgl_backup_golive CASCADE;`
- **Common starting password (testing phase).** Setting `INITIAL_PASSWORD` (8+ characters, kept only in the server settings, never in the code) gives every go-live account that has **never signed in** that password, once (marker `first_password_v1`, logged as `FIRST_PASSWORD_SET` with the account list, never the password). Each person must still choose their own password at first sign-in, after which the common one no longer opens their account; accounts that already signed in are left alone. Overwrite or remove the setting after the deploy that applies it.
- **Demo accounts removed (`removeDemo` in `server/golive.js`).** After go-live the switched-off demo users and the demo teams (Team Mumbai, Team Miami) are deleted outright at the next start-up, so they no longer appear in Users & teams, filters or people lists (marker `demo_removed_v1`). The setup account (NJ Management, `ADMIN_EMAIL`) is deleted later, only once a real Management account has signed in with its own password, so nobody is ever locked out (marker `setup_removed_v1`; checked at each start-up until then). Anything they still owned is handed to the first real Management account (Top Management first); a demo team still referenced somewhere is kept switched off instead of deleted. Both steps are logged as `DEMO_REMOVED`; the rows as they were before go-live remain in `mgl_backup_golive`. The setup account's settings (`ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD`) are then unused and can be deleted — they only matter on an empty database.

| Route | Purpose |
|---|---|
| `POST /api/auth/login`, `/mfa`, `/logout`, `/forgot`, `/reset` | Sign-in (then the two-step code when it is on), sign-out, password reset |
| `GET /api/auth/me`, `POST /api/auth/password`, `/logout-all` | Current user, change password, sign out everywhere |
| `POST /api/auth/mfa/setup`, `/enable`, `/disable`, `/recovery` | Two-step sign-in: start set-up (password), confirm with a code, turn off, new recovery codes |
| `GET /api/portal/summary`, `/api/portal/people` | Home KPIs and team table, each for the caller's scope |
| `POST /api/jobs/:ref/owner` | Reassign a job and its linked records (Team Director within the team, Management anywhere) |
| `/api/admin/users`, `/teams`, `/unassigned`, `/assign`, `/transfer`, `/logins` | Management only |

## 2. How MGL Ref numbering works

- `mgl.next_mgl_ref(prefix, digits, reset_yearly)` issues numbers such as **MGL-2611-00001**. It uses a row-locked counter, so two users can never get the same number.
- In PostgreSQL mode the page **only** gets new refs from the server. If the server is unreachable, it refuses to create a quotation rather than risk a duplicate. Edits to existing quotations made while offline are queued in the browser and sync automatically.
- `mgl.job` is the **master register**, with one row per MGL Ref. Booking, Documentation, Doc Receipt and Invoicing should each get their own tables with `mgl_ref REFERENCES mgl.job(mgl_ref)`. The dashboard then joins everything on that one key; extend the starter view `mgl.v_job_pipeline` as modules are added.
- When a quotation is handed off to Booking, `mgl.job.stage` moves from `QUOTATION` to `BOOKING`.

## 3. What is stored

| Table | Contents |
|---|---|
| `mgl.job` | MGL Ref, mode, client, origin/destination, stage, sales person |
| `mgl.client` | Client master (unique by company name), QuickBooks customer ID |
| `mgl.quotation` | One row per revision (Q1, Q2…). `is_current` marks the live one. Normalised columns for reporting, plus `payload` JSONB for the full page record |
| `mgl.quotation_charge` | Every charge line: section, code, basis, qty, currency, buy/sell, amounts |
| `mgl.quotation_equipment`, `mgl.quotation_term` | Equipment lines and terms |
| `mgl.charge_code` | Charge code master (add `qb_item` to map to QuickBooks) |
| `mgl.audit_log` | Who created/saved/posted what, and when |
| `mgl.app_setting` | Company-wide page settings and the rotated QuickBooks token |

Reporting views: `mgl.v_quotation_register` (one row per quotation), `mgl.v_lane_rates` (rate history by lane) and `mgl.v_job_pipeline` (dashboard starter).

**Two users editing the same quotation.** Saves use optimistic locking (`version`). The second person gets a "Changed by someone else" prompt and can either load the server version or keep their own.

## 4. API

All routes need a signed-in session (cookie from `/api/auth/login`). The signed-in user's email is recorded in the audit trail.

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/health` | Connectivity check |
| POST | `/api/mgl-refs` | Issue a new MGL Ref `{prefix, digits, resetYearly, mode}` → `{ref}` |
| GET | `/api/quotations` | All current quotations (`?since=ISO-time` for changes only) |
| GET | `/api/quotations/:ref` | One quotation |
| PUT | `/api/quotations/:ref` | Save `{record, calc, version, force}`; returns 409 on conflict |
| GET | `/api/register` | `v_quotation_register` rows for BI/Excel |
| GET/PUT | `/api/settings` | Company-wide page settings (secrets are stripped) |
| POST | `/api/email` | Email the quotation PDF `{mglRef, to[], cc[], subject, text, filename, pdfBase64}` |
| POST | `/api/qbo` | QuickBooks: `{action:'ping'}` or `{action:'createEstimate', mglRef, payload}` |
| POST | `/api/ai` | AI assistant tasks: `extract_inquiry`, `draft_quote_email`, `ask`, `ping`; Rate Search uses `rate_map_columns` and `rate_extract` |

## 4a. API & Integrations — one place for every outside connection

Email (SMTP), QuickBooks Online, the AI assistant, INTTRA and carrier booking APIs are set up once, in the **API & Integrations** module (`/integrations.html`, a tile on the Portal). No module has its own key fields any more.

- **Who:** Management users with the **API administrator** tick (Portal → Users & teams → Edit). Only an API administrator can give or remove the tick; the very first one can be given by any Management user. `node server.js --create-admin …` also makes that account an API administrator. Two-step sign-in is required to open the module.
- **Protection of those accounts:** only another API administrator can change an API administrator's email, role, status, password or two-step sign-in. At least one active API administrator must remain.
- **Keys are encrypted** in `mgl.integration_config` with AES-256-GCM. The key comes from `MGL_SECRET_KEY` in the server `.env` (32+ random characters, e.g. `openssl rand -hex 32`). Without it, keys cannot be saved in the module, and the `.env` values are used.
  **Back up `MGL_SECRET_KEY` separately from the database.** If it is lost or changed, keys saved in the module can no longer be read and must be entered again (the module marks them "Cannot be read").
- **Write-only:** the module never shows a saved key again, only its last 4 characters.
- **Saving** needs the person's password. Every change is written to `mgl.audit_log` (field names only, never values) and emailed to all API administrators.
- **Module first, `.env` second:** a value saved in the module wins. A value not saved there comes from the `.env` (`SMTP_*`, `QBO_*`, `ANTHROPIC_API_KEY`, `AI_MODEL`, `INTTRA_*`, `CARRIER_API_<ID>_URL / _TOKEN`, `CARRIER_TRACK_<ID>_*`), so the developer can keep managing a value in the server file. Each field shows which one is in use. Changes in the module apply within 30 seconds on every server instance, without a restart.
- **Test buttons** send a test email to yourself, check the QuickBooks company, make a tiny AI call, or check that a carrier / INTTRA address answers. The last result of each test and of real use is shown on the overview.
- **QuickBooks item mapping** (charge code → QuickBooks item), the default item and how invoice lines are posted are kept here once. Quotation (estimates) and Invoice both use it. The mapping saved earlier in Quotation's company settings was carried over (sql/014).
- **Addresses** for carrier APIs and INTTRA must start with `https://`.
- Code: `server/integrations/` — `config.js` (store + encryption), `email.js`, `quickbooks.js`, `ai.js`, `carriers.js` (carrier APIs + INTTRA), `admin.js` (the module's routes).
- **Carrier Track & Trace** (per carrier, under Carriers → Edit) feeds Shipment Tracking (section 16): the carrier's DCSA events address and how its key is sent. *Check tracking* asks the address for a made-up booking no. and reports whether it answers.
- **AES / ITN** feeds the AES / ITN module (section 17): how EEI filings are sent (keyed into ACE by staff, or through an AES filing provider's API), the test / production environment, the provider's addresses and key, and the call-back signing secret (*Generate signing secret*). *Test connection* checks that the provider answers and accepts the key, without sending a filing. Contract for the provider: `AES-PROVIDER-API.md`.

| Route | Purpose |
|---|---|
| `GET /api/integrations` | Everything the module shows (keys only as "set · ends …") |
| `PUT /api/integrations/:section` | Save one section: `email`, `quickbooks`, `ai`, `inttra`, `aes`, or `carrier` with `carrier_id` (password required) |
| `POST /api/integrations/:section/test` | Test buttons |
| `POST /api/integrations/quickbooks/disconnect` | Disconnect QuickBooks (password required) |
| `GET /api/qbo/connect` | Connect QuickBooks (opens Intuit sign-in; API administrators only) |

## 5. Email quotations with the PDF attached (optional)

The page always creates the PDF itself. The **Email quotation (PDF)** window offers these ways to send it:

| Option | Needs |
|---|---|
| **Send now from MGL server.** Sends immediately and logs `EMAIL_SENT` in `mgl.audit_log` | Email set up in **API & Integrations → Email** (or `SMTP_*` in `.env`). Office 365: `smtp.office365.com:587`; Google Workspace: `smtp.gmail.com:587` with an app password |
| **Open in Outlook with PDF attached.** Downloads an `.eml` draft | Outlook desktop or Apple Mail |
| **Share…** Uses the phone / Windows share sheet | A supported browser (option only appears where available) |
| **Gmail / web mail.** Downloads the PDF and opens a pre-filled email | Nothing; the user drags the PDF in |

The archive copy (BCC) keeps a copy of every quotation sent. SMTP server `json` is a test mode that "sends" without delivering anything and logs the recipient and subject instead.

## 6. QuickBooks Online (optional)

1. Create an app at developer.intuit.com with the Accounting scope, and get its Client ID and Secret.
2. In the Intuit app, add the redirect URI `https://<your server>/api/qbo/callback`.
3. Enter the Client ID, Client secret and Redirect URI in **API & Integrations → QuickBooks** (or set `QBO_*` in `.env`).
4. Press **Connect to QuickBooks** there and sign in to the MGL company once. The server stores the company ID, and the refresh token (encrypted when `MGL_SECRET_KEY` is set). The older `QBO_REALM_ID` / `QBO_REFRESH_TOKEN` env values still work as a fallback.
5. Customers and items are matched by name:
   - Customer DisplayName = the bill-to company. New customers are created automatically when an invoice is posted.
   - Item Name = the charge-code mapping in API & Integrations → QuickBooks. Unmapped charges use the default item.

Intuit rotates refresh tokens. The server saves the newest one automatically.

> The QuickBooks and AI routes are written against Intuit's and Anthropic's published APIs but have **not been run against live accounts**. Test them in the QuickBooks **sandbox** first.

## 7. AI assistant (optional)

Enter the Anthropic API key in **API & Integrations → AI assistant** (or set `ANTHROPIC_API_KEY` / `AI_MODEL` in `.env`). The key stays on the server. The page's built-in assistant works without it; the key adds free-form questions, AI-written cover emails and better inquiry reading.

## 8. Booking module

- **One MGL Ref per job.** "Hand off to Booking module" on an accepted quotation opens `booking.html` with the same MGL Ref. Bookings created directly get a new ref from the same `mgl.next_mgl_ref()` sequence.
- **IATA.** Set the MGL IATA agent code once (Booking → Settings). It is included on every booking request (switchable per booking), together with CASS, FMC OTI and SCAC if entered. Air bookings warn when it's missing.
- **Carrier connections** (stored in `mgl.carrier`) set each carrier's channel:

| Channel | What happens |
|---|---|
| Email (mail app) | Pre-filled email opens in the user's mail program |
| Email via MGL server | `POST /api/bookings/:ref/email` sends via SMTP and logs to `mgl.booking_message` |
| Carrier API (DCSA Booking 2.0) | The page builds a DCSA Booking 2.0 message; `POST /api/bookings/:ref/submit` forwards it to `CARRIER_API_<ID>_URL` with `CARRIER_API_<ID>_TOKEN`. Until those are set it answers 501 and logs `NOT_CONFIGURED` |
| INTTRA / e2open | Same gateway using `INTTRA_API_URL` / `INTTRA_API_TOKEN` (needs an INTTRA-format adapter) |
| Portal / IATA ONE Record / air marketplaces | Placeholders. Sending falls back to email until an adapter is added |

  The DCSA mapping is a draft. Confirm the ISO equipment codes, location codes and party codes with each carrier during onboarding.
- **Replies.** Each carrier's status (Sent, Confirmed, Declined, Rolled), booking number, vessel, ETD and rate go to `mgl.booking_request`. The views `mgl.v_booking_register` and `mgl.v_carrier_scorecard` (confirmation % and average reply hours) feed the register. `mgl.v_job_pipeline` now shows quotation and booking status side by side for the dashboard.
- **AI.** Built-in tools run in the browser: reading shipper instructions, suggesting carriers from history, booking checks (IATA, DG, reefer, US AES/ISF, RoRo title, cut-offs) and register insights. With `ANTHROPIC_API_KEY` set, `/api/ai` also handles `extract_booking`, `draft_booking_email`, `booking_insights`, `ask_bookings` and `ask_booking`.

Booking API routes: `GET/PUT /api/bookings[/:ref]`, `GET /api/booking-register`, `GET/PUT /api/carriers`, `POST /api/bookings/:ref/email`, `POST /api/bookings/:ref/submit`.

## 9. CRM module

- **Company types (17):** Customer/Shipper/Consignee, Ocean carrier, NVOCC, Airline/GSA, Overseas agent, Customs broker, Trucker/Drayage, Rail, Warehouse/CFS/3PL, Marine insurance, Surveyor, Packing/Fumigation, Chassis/Equipment, Port/Terminal, Courier, Heavy-lift/OOG, Other. A company can have several types.
- **Type-specific fields:** SCAC, IATA/CASS, FMC OTI, USDOT/MC, customs licence and CBP filer code, bonded no., TSA IAC, ISPM-15, C-TPAT/AEO, hazmat, temperature control, equipment, fleet, warehouse area, insurance cover and expiry, contract expiry, W-9, network membership.
- **Minimum compliance rules** (used by alerts and AI checks):

| Type | Required fields |
|---|---|
| Carrier | SCAC |
| NVOCC | FMC + SCAC |
| Airline | IATA |
| Broker | licence + filer code |
| Trucker | USDOT + MC + insurance expiry |
| Warehouse, Heavy-lift, Chassis | insurance expiry |

  Edit `REQUIRED` in the page to change them.
- **Import:** upload `.csv` or `.xlsx`. Old `.xls` must be saved as `.xlsx` first. The import:
  - auto-detects the header row and matches columns (built-in synonyms, or AI via `crm_map_columns`);
  - validates the data and finds duplicates on name, tax ID, SCAC, USDOT or FMC, then updates, skips or creates;
  - merges duplicates found within the same file;
  - logs every batch to `mgl.crm_import_batch`.

  Excel templates per vendor type (with a field guide) download from the Import screen.
- **Tables:**

| Table | Contents |
|---|---|
| `mgl.crm_org` | One row per company: normalised columns plus `payload` JSONB |
| `mgl.crm_contact` | People at each company |
| `mgl.crm_activity` | Notes, calls, emails, meetings, tasks |
| `mgl.crm_import_batch` | Every CSV / Excel import (who, when, counts, errors) |

  Codes `ORG-000001…` come from `mgl.crm_org_code_seq`.
- **Views:**

| View | Shows |
|---|---|
| `mgl.v_crm_directory` | Company directory with main contact and last activity |
| `mgl.v_crm_compliance` | Insurance and contract expiry with days left |
| `mgl.v_crm_type_summary` | Companies per type, and how many are active |
| `mgl.v_crm_customer_jobs` | Links each CRM customer to its quotations and bookings by MGL Ref (for the combined dashboard) |

- **API:** `GET /api/crm/orgs`, `POST /api/crm/orgs/bulk` (up to 500 per call, with optimistic locking), `DELETE /api/crm/orgs/:id`, `POST /api/crm/import-batches`, `GET /api/crm/compliance?days=60`.
- **AI tasks** (with `ANTHROPIC_API_KEY`): `crm_map_columns`, `crm_extract_contact`, `crm_search`, `crm_summary`, `crm_draft_email`, `crm_insights`, `crm_ask`. Without a key, the built-in tools still work: column matching, duplicate and compliance checks, clean-up, business-card reader, vendor search and insights.
- **Large lists:** in browser-only mode a browser holds a few thousand companies. Use PostgreSQL mode for bigger vendor databases.

## 10. Documentation / Dock Receipt module

`public/doc-receipt.html` is the Documentation Receipt module, served at `/doc-receipt.html`. It produces Vehicle, RoRo and Container dock receipts on the original MGL templates.

**Storage:** in Settings, choose **PostgreSQL server**, enter the API URL and key. Schema `sql/004_mgl_dock_receipt_schema.sql` (run `npm run migrate`) adds:

| Object | Purpose |
|---|---|
| `mgl.dock_receipt` | one row per receipt: key columns for reporting plus the full form (`payload` JSONB), with optimistic locking (`version`) |
| `mgl.dock_receipt_item` | each vehicle (VIN, year, title, fuel) or container (number, seal, size, weights) |
| `mgl.dock_receipt_event` | status history (Draft → Issued → Received at warehouse → Delivered to terminal / Cancelled) |
| `mgl.v_dock_receipt_register` | register for reports |
| `mgl.v_dock_receipt_cutoffs` | open receipts with cut-offs in the next 7 days |
| `mgl.v_job_pipeline` | now also shows `dr_no`, `dr_status`, `dr_port_cutoff`, `dr_units` per MGL Ref |

**Numbering and job link:** DR numbers `MGL-DR-000001…` come from `mgl.dock_receipt_no_seq`, so they are unique across users. A receipt with an MGL Ref moves the job (`mgl.job`) to stage `DOC_RECEIPT`.

**API:**

| Route | Purpose |
|---|---|
| `GET /api/dr` | all receipts |
| `POST /api/dr/bulk` | save `{records, versions, force}`; returns `dr_no` / `version`, or a conflict |
| `DELETE /api/dr/:id` | delete a receipt |
| `GET /api/dr-register` | register view |
| `GET /api/dr-cutoffs` | cut-off view |
| `GET /api/dr/:id/events` | status history |
| `POST /api/dr/:id/email` | sends PDF / Word / Excel attachments over SMTP (max 3 files, 12 MB) |

**AI tasks on `/api/ai`:**

- `dr_extract`: reads booking confirmations and VIN lists.
- `dr_review`: supervisor-style check of a receipt.
- `dr_ask`: answers questions about receipts.
- `dr_insights`: management summary.

**Exports:** PDF, Word and Excel are generated in the browser, so no server is needed:

- **Excel** fills the original template workbook, keeping its formulas.
- **PDF** and **Word** reproduce the same form one-to-one.

## 11. Dashboard + Management Report System

`public/dashboard.html`, served at `/dashboard.html`, reads every module **read-only** and links them by MGL Ref.

**Setup.** In Settings, set *Source = PostgreSQL server*, the API URL and the key. Run `npm run migrate` to apply `sql/005_mgl_mis_schema.sql` and `sql/018_mgl_mis_invoiced.sql`.

**Database objects**

| Object | Purpose |
|---|---|
| `mgl.mis_report` | Saved custom reports, shared with the team; `pinned` puts a report on My dashboard |
| `mgl.mis_target` | Monthly targets: revenue, gp, margin, win_rate, bookings, teu, receipts, new_customers |
| `mgl.v_mis_job_360` | One row per MGL Ref across quotation, booking and dock receipt |
| `mgl.v_mis_job_chain` | `v_mis_job_360` plus every later step: booking confirmed, dock receipt received, EEI filing / ITN and its deadline, departed (tracking), House B/L released, invoiced and paid, with invoiced USD, GP and open balance per job |
| `mgl.v_mis_monthly` | 24-month KPI roll-up on won quotations (the sales pipeline), ready for Power BI, Excel or Metabase |
| `mgl.v_mis_monthly_finance` | 24 months on invoiced actuals: invoiced revenue, GP, margin, invoices, credit notes, invoices paid, days to pay, won quotations and the revenue / GP targets |
| `mgl.fx_usd(currency)`, `mgl.inv_revenue_usd(...)`, `mgl.inv_gp_usd(...)` | The USD conversion and the signed revenue / GP of one invoice (a credit note is negative), shared by the views |

All views use the caller's row-level security (`security_invoker`), so a director sees only their team's jobs and invoices.

**API**

| Route | Purpose |
|---|---|
| `GET /api/mis/data` | One call returning quotes, bookings, carrier requests, scorecard, dock receipts, CRM companies, activities, jobs (full chain), invoices, EEI filings, AES rejections / corrections, used vehicles (VINs), compliance, targets and the monthly view |
| `GET/PUT/DELETE /api/mis/reports[/:id]` | Saved reports |
| `PUT /api/mis/targets` | Body `{items:[{period:"2026-11", metric:"revenue", value:150000}]}` |
| `POST /api/mis/email` | Emails PDF / Excel / CSV attachments (max 3 files, 15 MB) |
| `/api/ai` tasks `mis_insights`, `mis_ask`, `mis_build_report` | Management commentary, Q&A, plain-English → report spec |

**Revenue definition.**

- **Revenue and gross profit = invoiced**, from the Invoice module, by invoice date. Revenue is net of tax (the subtotal), converted to USD. Credit notes are deducted. Draft and void invoices do not count.
- **Won quotations** (accepted quotations, sell in USD, by quote date) are the **sales pipeline**, shown separately as *Won quotations* and *Win rate*.
- Targets compare against invoiced revenue and invoiced GP.
- USD rates for invoices in other currencies: EUR 1.08, GBP 1.27, AED 0.2723, INR 0.0119, CNY 0.138, CAD 0.72, MXN 0.05 (`mgl.fx_usd`).

**Job chain (Job tracker 360).** Every MGL Ref is followed through Quotation → Booking → Dock receipt → ITN → Departed → B/L released → Invoiced → Paid, with the date of each step and the days between steps. *Billing* is one of: Paid, Invoiced — open, Shipped — invoice in draft, Shipped — not invoiced, Not shipped yet. A job counts as shipped when it has departed (tracking) or its House B/L is released.

**Prebuilt reports added with invoiced revenue**

| Group | Reports |
|---|---|
| Finance | Invoiced revenue & GP vs target · Invoiced revenue & GP by month and team · Quoted vs invoiced profit per job · Quoted vs invoiced profit by customer · Shipped but not invoiced · Receivables by customer & days to pay · Receivables aging by customer |
| AES / ITN (compliance) | ITN on time by team · ITN on time by month · Late and overdue ITNs · AES rejections & corrections by cause · Used vehicles exported by destination & month · VIN register (used vehicles) · Control report — second check & authorizations (sent without a second check, authorization missing or expired) · Control findings by team |
| Jobs | Jobs by billing status (plus the existing stage and job list) |

*ITN on time* means AES accepted the filing (ITN received) before the filing deadline (New York time). A filing under an exemption is not counted.

## 12. Documentation — Master B/L (SI) + MGL House B/L

`public/documentation.html` is served at `/documentation.html`. Each shipment is entered once and produces two documents:

- **Master B/L shipping instruction** for the carrier, in INTTRA "Create Shipping Instruction" field order. Export it as PDF, Word or Excel, email it to the carrier, or key it into INTTRA with the copy assistant.
- **MGL House B/L** on the exact MGL layout (632 × 842 pt, Calibri-metric Carlito font embedded). Export it as PDF, Word or Excel.
  - It can be printed as Draft, an Original set or a non-negotiable Copy, with a Telex or Express release stamp.
  - The logo is off by default because MGL paper is preprinted. A printer offset (mm) can be set in Settings.

**Schema.** `sql/006_mgl_documentation_schema.sql` (apply with `npm run migrate`) adds:

| Object | Contents |
|---|---|
| `mgl.bl_file` | Key columns plus the full record in `payload` (jsonb), with optimistic locking via `version` |
| `mgl.bl_container` | Container lines |
| `mgl.bl_event` | Status history: Draft → SI submitted → MBL draft received → MBL approved → HBL draft sent → HBL approved → Released |
| `mgl.v_bl_register` | Register view |

`mgl.v_job_pipeline` now also shows `hbl_no`, `mbl_no`, `bl_status` and `bl_released_at`. Saving a file with an MGL Ref moves the job to stage `DOCUMENTATION`.

**API**

| Route | Purpose |
|---|---|
| `GET /api/bl` | List files |
| `POST /api/bl/bulk` | Save files: `{records, versions, force}` |
| `DELETE /api/bl/:id` | Delete a file |
| `GET /api/bl-register` | Register view |
| `GET /api/bl/:id/events` | Status history |
| `POST /api/bl/:id/email` | Email up to 3 PDF / Word / Excel attachments |
| `POST /api/bl/:id/inttra` | INTTRA SI submission. Returns 501 until `INTTRA_API_URL`, `INTTRA_API_TOKEN` and optionally `INTTRA_COMPANY_ID` are set |

AI tasks on `/api/ai`: `bl_extract`, `bl_review`, `bl_compare` (carrier MBL draft vs our SI), `bl_describe` and `bl_ask`.

## 13. Invoice module — QuickBooks, 12 email IDs, breakup / lumpsum

`public/invoice.html` is served at `/invoice.html`. An invoice is built in one click from an accepted Freight Quotation:
- Sell rates, quantities (auto from basis) and costs come from the quotation, with FX conversion.
- Booking no., B/L no., containers, vessel and consignee come from the Booking, Dock Receipt and Documentation modules, linked by MGL Ref.

**Display control.** Each invoice is shown to the customer in one of three ways:
- **Breakup**: every charge, with optional qty and rate columns.
- **Grouped**: Origin, Freight and Destination totals.
- **Lumpsum**: one all-in line with editable text.

The internal lines never change, so margin checks and QuickBooks always see the full breakup. Settings can switch QuickBooks posting to "same as customer view".

**Sending**
- Up to 12 email IDs per invoice, each set as To, Cc or Bcc and ticked on or off. They can be saved as the customer's default.
- Email goes through the server's SMTP with the PDF plus up to 5 extra attachments. Without a server, an `.eml` file is created instead.
- **PDF** downloads the invoice for WhatsApp, a portal or any manual attachment. **Share text** copies a summary.

**Schema.** `sql/007_mgl_invoice_schema.sql` adds:

| Object | Contents |
|---|---|
| `mgl.invoice` | Key columns plus the full record in `payload`, with optimistic locking via `version` |
| `mgl.invoice_line` | Charge lines (internal breakup, with cost) |
| `mgl.invoice_payment` | Payments received |
| `mgl.invoice_event` | Status history |
| `mgl.invoice_customer` | Billing contacts; the check constraint allows at most 12 emails |
| `mgl.v_invoice_register` | Register with effective status (Overdue) and margin |
| `mgl.v_ar_aging` | Aging buckets by customer |

`mgl.v_job_pipeline` now also shows `inv_nos`, `invoiced`, `inv_balance` and `inv_status`. Saving an invoice moves the job to `INVOICING`; the job moves to `CLOSED` when all of its invoices are paid.

**API**

| Route | Purpose |
|---|---|
| `GET /api/invoices`, `POST /api/invoices/bulk`, `DELETE /api/invoices/:id` | Invoices. Only drafts can be deleted |
| `GET /api/invoice-register`, `GET /api/ar-aging`, `GET /api/invoices/:id/events` | Reports |
| `GET` / `PUT /api/invoice-customers` | Billing contacts |
| `POST /api/invoices/:id/email` | Email: To/Cc/Bcc, PDF / Word / Excel / PNG / JPG, up to 6 files |
| `GET /api/qbo/connect`, `GET /api/qbo/callback` | QuickBooks OAuth |
| `POST /api/qbo` | QuickBooks actions: `ping`, `createInvoice`, `updateInvoice`, `getInvoice` (balance, payments and Pay-now link), `sendInvoice`, and `createEstimate` (quotation module). `entity: creditmemo` handles credit notes |

AI tasks on `/api/ai`: `inv_review`, `inv_reminder` (friendly, firm or final tone, using payment history) and `inv_ask`.

## 14. Backups

Run `pg_dump -Fc mgl > mgl_$(date +%F).dump` nightly. The page's **Backup (.json)** button is a convenience, not a replacement.

## 15. Rate Search & History

`/rates.html` (tile on the Portal) keeps **one rate library for every MGL team**. Every signed-in user can search it, add to it and see who saved what. All amounts are **USD**; rows in another currency are skipped on import and the count is shown.

**Where the rates come from**

| Source | How it gets in |
|---|---|
| Carrier **contract** sheets | *Upload contract sheet*: Excel (.xlsx) or CSV. Columns are matched automatically (origin, destination, 20GP/40GP/40HC… columns, surcharge columns such as BAF / LSS, validity dates, transit, free time, via, commodity); anyone can correct a match. PDFs and photos are read by the AI assistant (about 10 pages at a time, files under 4 MB). |
| Carrier **spot** quotes | *Save a spot rate*: type it, paste the text from the carrier's site or email, or paste a screenshot (Ctrl+V) for the AI to read. Besides carrier, ports and validity (from / until) it keeps the carrier's quote no., place of receipt and final delivery (inland points or doors), transshipment port, transit, free time, commodity and remarks, and a **freight breakup**: one row per charge (code, description, paid at origin / freight / destination, per container or per B/L, an amount or *incl*) and one column per container type, with subtotals and the all-in worked out as you type. The breakup uses the same charge codes as Freight Quotation, so *Use in new quotation* puts each charge under the right heading with its basis. Spot rates without a date stay valid for 7 days. |
| **Past MGL quotes** | Read live from Freight Quotation (sent or accepted FCL/LCL quotes, current revision, one container type): the buy rate per container, carrier, transit and who quoted it. The customer and the sell price are never shown here. |

**Ports.** Every rate is stored against a UN/LOCODE (e.g. `USEWR`, `INNSA`). Names in a carrier's sheet are matched against the UN/LOCODE list; ones the system cannot settle (e.g. "NEW YORK/NEWARK", "JNPT", "CHARLESTON") are shown for a person to choose, and that choice is remembered for everyone in `mgl.port_alias`, so the next upload of that carrier's sheet needs no work.

**New amendment of a contract.** When a sheet is uploaded for a carrier that already has an active sheet, the user can mark the older one as replaced. Replaced rates drop out of Search but stay in Rate history. Deleting a sheet brings back the sheets it replaced. A sheet can be deleted by the person who saved it, a Team Director or Management.

**Search** by origin and destination (a port, or a 2-letter country code such as `US` for every port in it), equipment and cargo-ready date, and optionally by **place of receipt** and **final delivery** (inland points). Rates keep those as the carrier wrote them ("CHICAGO, IL"), so they are matched on the place name — punctuation and case ignored — and on the UN/LOCODE when one is picked from the list or typed (`USCHI`). With an inland point asked, the rates that name it come first and port rates (no inland point, or the port itself) follow, marked "Port rate · inland not included"; rates for another inland point are left out. Past MGL quotes are matched on their own receipt / delivery too, but those are never shown (they can be a client's door). Results are otherwise sorted by all-in price (ocean + surcharges not marked "included") and show validity, transit, free time and who saved the rate. Up to 3 results can be sent to **Freight Quotation**, which opens a new quotation with the route, equipment, carrier, buy rates and validity filled in (sell rates left for the user).

**From a quotation.** *Find rates* (Carriers, rates & sailing schedule — FCL, LCL and OOG) opens Rate Search with the quotation's ports, place of receipt and final delivery (not a door address), container type and cargo-ready date, and searches straight away. *Add to MGL-…* brings up to 3 chosen rates back into **that** quotation: option 1 is filled only while it has no carrier and no prices; the others become carrier options (6 at most), each with option 1's origin / destination charges except those the rate prices itself. Nothing already typed is overwritten, a rate already in the quotation is not added twice, the valid-until date is shortened to the earliest rate end, and the user is warned when the rates are for another port or container type. *New quotation* still makes a separate quotation.

**Rate history** charts every rate on a lane over the last 24 months (Search looks back 12 months for past MGL quotes) (contract, spot and past MGL quotes in different colours, with a table view). **Expiring soon** lists active rates that end within 7–60 days and how often MGL quoted that lane in the last 90 days.

**Tables** (`sql/015_mgl_rates.sql`): `mgl.rate_sheet` (one per uploaded sheet or spot quote: kind, carrier, contract no., validity, status active / replaced, saved by), `mgl.rate` (one row per lane and container type: ports, place of receipt / final delivery, via, equipment, ocean, surcharges JSON (`[{code, amount, included, desc?, sec? O/F/D, per? 'bl'}]`), all-in, transit, free time, validity), `mgl.port_alias` (name in a carrier's sheet → UN/LOCODE). Saving and deleting are written to `mgl.audit_log` (`RATE_SHEET_SAVED`, `RATE_SHEET_DELETED`).

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/rates/search` | `?pol=&pod=&por=&fnd=&equipment=&date=&kinds=contract,spot&expired=1&history=1` (`por` / `fnd`: place of receipt / final delivery, free text or UN/LOCODE; each result has `port_only` when it does not cover the inland point asked) |
| GET / POST | `/api/rates/sheets` | List sheets (`?q=&status=all`) / save a sheet with its rates (up to 20,000 rows) |
| GET / DELETE | `/api/rates/sheets/:id` | One sheet with its rates / delete it |
| GET | `/api/rates/replaceable` | Active contract sheets of a carrier (`?carrier=&contract_no=`) |
| GET | `/api/rates/expiring` | `?days=7` (1–60) |
| POST | `/api/rates/resolve-ports` | `{names:[…]}` → UN/LOCODE for each name, or the candidates to choose from |
| POST | `/api/rates/aliases` | `{items:[{alias, unlocode}]}` remember port names |

The AI assistant (section 7) is only needed for PDFs, photos and the *Match with AI* button. Excel and CSV import, typed spot rates and search work without it.

## 16. Shipment Tracking

`/tracking.html` (tile on the Portal, after Documentation) follows every confirmed sea booking from the empty container leaving the depot until it is back at the line's yard:

**Empty picked up → Gated in → Loaded → Departed → Arrived → Discharged → Picked up (full) → Delivered → Empty returned to line**

LCL, break-bulk and RoRo use *Received at CFS / terminal → Loaded → Departed → Arrived → Discharged → Delivered* (no empty container moves). Steps are counted per container: "Picked up · 1 of 3" means one of three containers has left the port. A shipment is **completed** when every container has reached the last step, or 45 days after arrival with no news.

**What gets tracked.** Every booking that is *Confirmed* or *Rolled*, sea mode (FCL, LCL, OOG, break-bulk, RoRo), with an ETD in the last 60 days or none, is tracked automatically. If the booking is cancelled or declined, tracking stops (and starts again if it is confirmed again). *Track a shipment* starts tracking for a job booked outside the Booking module (an import, a co-loader's shipment). Everyone sees the shipments of the jobs they see (same row-level rule as the job).

**Where the updates come from** — each update shows its source; when two sources report the same step, the carrier wins over staff, staff over Dock Receipt, Dock Receipt over Booking.

| Source | What it gives |
|---|---|
| Booking | Planned ETD / ETA and vessel / voyage (every change is kept, so the ETA history shows each move) |
| Dock Receipt | *Received at warehouse*, and *Gated in* per container when the receipt is *Delivered to terminal* |
| Staff | *Add update*: any step, actual or estimated, for some or all containers, with port (UN/LOCODE), terminal, vessel, note. An actual date cannot be in the future; container numbers are checked (ISO 6346 check digit). Only the person who added it, a Team Director or Management can delete it |
| Carrier Track & Trace API (DCSA) | All container and vessel events. Asked with the carrier booking no., then the MBL, then up to 6 container numbers; every 4 hours (2 h after a failure). A change of the planned vessel before loading is recorded as **Rolled**. When every container of a dock receipt is gated in, the receipt is set to *Delivered to terminal* automatically |

**Needs attention** lists only what someone has to act on: rolled, port cut-off within 24 h and not gated in, ETA moved later, departure or arrival not confirmed a day after the date, B/L not released 2 days after departure, containers discharged 5+ days and not picked up (demurrage), empties not returned 7+ days after pick-up (detention), carrier check failing. *Handled* hides an item; a new date makes a new item.

**Customer emails** are **off until turned on** — per customer (*Customer emails*, used for all their shipments) or per shipment. Recipients are typed by staff (the CRM address is only offered as a suggestion). Default updates: departed, arrived, ETA moved 1+ day, rolled; any step can be added, including *Empty returned*. One email per update, only for fresh news (no email for events older than 72 h), sent 30 min after a vessel move / 2 h after a container move so corrections settle, never between 22:00 and 06:00 New York time. Sent through the mailbox in API & Integrations → Email; the reply-to is the booking's creator or the sales person. Every email is logged on the shipment.

**When the checks run.** On Vercel's Hobby plan a cron job may run once a day: `vercel.json` calls `GET /api/tracking/cron` at 11:17 UTC. In between, the Tracking page and the Portal start a round (at most every 15 minutes per person) while someone has them open. On Pro, the schedule can be made hourly. Set **`CRON_SECRET`** in Vercel (any long random string): Vercel then sends it with the cron call and the route refuses calls without it. Without `CRON_SECRET` the route still works but at most 3 times per 30 minutes. On our own server (VPS) a server timer makes this call instead — see `MOVING-TO-VPS.md` §2.

**Connecting a carrier** (API & Integrations → Carriers → Edit → Track & Trace, or in the server file):

| Variable | Meaning |
|---|---|
| `CARRIER_TRACK_<ID>_URL` | The carrier's DCSA Track & Trace events address, e.g. `https://…/v2/events` (https only) |
| `CARRIER_TRACK_<ID>_AUTH` | `bearer` (default: `Authorization: Bearer <key>`), `header` (key in its own header), `oauth` (client credentials), `none` |
| `CARRIER_TRACK_<ID>_KEY` | The key (bearer / header) or the OAuth client secret |
| `CARRIER_TRACK_<ID>_HEADER` | Header name for `header`, e.g. `Consumer-Key` |
| `CARRIER_TRACK_<ID>_HEADER2` / `_KEY2` | A second header some carriers need (e.g. Hapag-Lloyd `X-IBM-Client-Id` + `X-IBM-Client-Secret`) |
| `CARRIER_TRACK_<ID>_TOKEN_URL` / `_CLIENT_ID` | OAuth token address and client ID |

`<ID>` is the carrier's id from Booking in capitals (`MAERSK`, `MSC`, `CMA`, `HAPAG`, `ONE`, `EVERGREEN`, `COSCO`, `HMM`, `YANGMING`, `ZIM` …). Each carrier issues its own key through its developer portal; a paid aggregator can be added the same way if it speaks DCSA. Without any carrier key, tracking still works from Booking, Dock Receipt and staff updates.

**Links.** The shipment page links to the quotation (`/quotation.html#open=REF`), booking (`/booking.html#open=REF`), dock receipts, B/Ls and invoices (`…#find=REF`). Booking shows a tracking chip next to the MGL Ref.

**Tables** (`sql/016_mgl_tracking.sql`): `mgl.track_shipment` (status, carrier / booking / MBL / port codes typed here, email settings, handled items, last / next carrier check), `mgl.track_container` (containers typed here or reported by the carrier; those on dock receipts and B/Ls are read from there), `mgl.track_event` (one row per update: step, actual / estimated / planned, local time, place, vessel, source, the source's id so an update is stored once), `mgl.track_email` (one row per email per update), `mgl.track_customer` (each customer's email defaults). Code: `server/tracking.js`, page `modules/tracking/`.

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/tracking` | `?status=active\|completed\|stopped\|all` — shipments with steps, ETD / ETA, attention items |
| POST | `/api/tracking` | Track a job by hand `{mgl_ref, carrier_id, booking_no, mbl_no, containers}` |
| GET / PUT | `/api/tracking/:ref` | One shipment (`?brief=1` for the short form) / save details, email settings, status |
| POST | `/api/tracking/:ref/events` · DELETE `/api/tracking/:ref/events/:id` | Add / delete a staff update |
| POST | `/api/tracking/:ref/containers` · DELETE `…/containers/:no` | Add / remove a container typed here |
| POST | `/api/tracking/:ref/check` | Ask the carrier now |
| POST | `/api/tracking/:ref/handled` | `{key, on}` mark an attention item handled (or not) |
| GET | `/api/tracking/:ref/email-preview` | `?kind=DEPARTED` — what the customer would receive |
| GET / PUT | `/api/tracking/customers` · `/api/tracking/customers/:id` | Customers' email defaults |
| POST | `/api/tracking/refresh` | A round of carrier checks and emails (the page and Portal call it) |
| GET | `/api/tracking/cron` | The scheduled round (Vercel cron; `Authorization: Bearer CRON_SECRET`) |

## 17. AES / ITN — export filing (EEI)

`/aes.html` (tile on the Portal, after Tracking) prepares, checks and records every **Electronic Export Information** filing, and puts the ITN on the dock receipt and B/L. It follows CBP's public AESDirect / ACE guidance and the Foreign Trade Regulations (15 CFR Part 30).

**Where a filing comes from.**
- *To prepare* lists export jobs with a dock receipt or a confirmed booking and no EEI yet: no filing, no ITN and no exemption legend on the dock receipt or B/L. It covers jobs departing from 14 days ago onwards, plus any job whose dock receipt changed in the last 30 days.
- *Prepare filing* builds the worksheet from MGL's records:
  - the booking: route, vessel, voyage, cut-offs;
  - the dock receipt: USPPI, consignee, cargo, containers, seals, VINs and titles;
  - the B/L;
  - the CRM: addresses, EIN, contact.
- Typed values are never overwritten. *Fill from records* fills only empty fields.
- *New filing* finds any MGL ref and lets the user pick which dock receipt / B/L it belongs to.

**The worksheet** follows ACE's AESDirect screens in order: Shipment → Parties (USPPI, ultimate / intermediate consignee, FPPI for routed exports, authorized agent = MGL from Settings) → Commodities (Schedule B, quantities, value, origin, license / exemption code, used vehicles with VIN / title / state) → Transportation (SCAC / IATA, vessel, booking no., containers and seals) → Send.

- Every field has a **Copy** button, and *Copy all (ACE order)* copies the whole filing as text for keying into ACE.
- **Ports.**
  - *Port of Export* holds the full Census Schedule D list (April 2025, plus CBP's 4601 / 4701). The official port name shows under the code. Staff can type the code or the city (e.g. `Baltimore` becomes `1303`), and the pick list puts MGL's usual ports first.
  - The checks warn on:
    - a code that is not on Schedule D;
    - an airport used for a vessel shipment;
    - a seaport used for an air shipment when the same city has an airport code (e.g. 5201 → 5206), which AES rejects with fatal error 133.
  - *Port of Unlading* (5-digit Schedule K) shows the foreign port taken from the records (booking → dock receipt → B/L → job).
  - Only exports by sea report a Port of Unlading (15 CFR 30.6(b)(4)). For air, truck, rail and mail the field says *Not needed* and nothing is checked.
  - Staff can type a port name instead of the code. It becomes the code AES already accepted from MGL for that port. If MGL has never filed to the port, the field says so and points to Schedule K.
  - It also lists the codes AES already accepted from MGL: first for that port (matched by UN/LOCODE from tracking, else by port name and country), then for other ports in the same country. One click fills the field.
  - *Prepare filing* and *Fill from records* fill the code AES accepted for the same port before.
  - New ports are looked up in CBP's Schedule K list, linked under the field. The US Army Corps of Engineers maintains Schedule K, and Census announces changes in its AES bulletins.
  - The learned list reads every branch's accepted filings, but only port names and codes are shown.
- **Checks run on every change.** They cover the usual AES fatal errors and warnings:
  - missing or invalid USPPI / consignee details, EIN 9 digits, ZIP;
  - Schedule B 10 digits, value in whole dollars, quantities per UOM, license code vs. ECCN;
  - VIN check digit and title state for used vehicles;
  - container check digits, ports for vessel shipments;
  - embargoed / restricted destinations;
  - a departure date that has passed;
  - and MGL's own rules (written authorization on file, stale dock receipt cut-off).
- Errors block sending; warnings do not.
- The **deadline** is shown everywhere:
  - vessel: 24 h before loading;
  - air: 2 h before departure;
  - truck: 1 h before arrival at the border;
  - rail: 2 h before arrival at the border;
  - used vehicles: 72 h before export, with the titles to CBP (19 CFR 192.2);
  - an earlier dock receipt cut-off wins.

**Exemptions.** When the goods do not need EEI, *File exemption* records the legend (e.g. `NOEEI 30.37(a)`, value of $2,500 or less per Schedule B and no license) and writes it to the dock receipt and B/L. Typical cases are low value and shipments to Canada. Used vehicles always need EEI.

**Statuses:** draft → ready (second check done) → sent → accepted (ITN) / rejected. After acceptance: correction needed (a field AES sees was changed), cancel sent → cancelled. Exempt filings carry a legend instead of an ITN.

**Second check (maker-checker).**
- Before sending, a colleague other than the person who last changed the filing ticks *Second check*.
- Sending without one needs an explicit tick and is recorded.
- Every send asks the user to confirm the environment (*test* or *PRODUCTION*).
- `AES_SELF_CHECK=1` lets one person check their own filing. It is for a one-person test setup only; leave it unset in production.

**How filings reach AES** (API & Integrations → AES / ITN, section 4a):

| Channel | What happens |
|---|---|
| Keyed into ACE AESDirect by staff (default) | The worksheet is keyed into ACE. *Send → Keyed into ACE* records the transmission, and AES's answer (ITN, warning, fatal error with the code) is typed from the ACE screen |
| AES filing provider API | The filing is POSTed to a CBP-certified provider as `mgl-eei/1` JSON. The answer comes in the same call, by a signed call-back to `/api/aes/callback`, or from the provider's status address. Contract: `AES-PROVIDER-API.md` |

**After acceptance.**
- The ITN is written to the linked dock receipt and B/L.
- If a field AES sees changes later, the filing becomes *correction needed*, with a task to send a correction. MGL's own notes, such as the value per vehicle, do not count.
- Cancelling an accepted filing removes the ITN from the dock receipt and B/L.
- *Needs attention* lists what someone has to act on:
  - deadlines within 72 h, or overdue;
  - filings rejected by AES, corrections due, VERIFY / COMPLIANCE answers, no answer from AES;
  - the booking cancelled, on another vessel or ETD, or rolled (Tracking);
  - the dock receipt's VINs differing from the filing, or a VIN on two open filings;
  - departed, or House B/L released, without an ITN;
  - a missing or expired authorization;
  - sent without a second check.
- *Handled* hides an item; a new date or change makes a new item.

**Authorizations (POA).**
- *Authorizations* keeps each USPPI's written authorization for MGL to file (15 CFR 30.3(f)), with signed and expiry dates.
- A missing or expired one is a warning on the filing.
- Adding and withdrawing one are written to the audit log.

**Settings.**
- MGL's details as authorized agent (name, EIN, contact, address), the default state of origin and the SRN prefix.
- Everyone can see them; only Management can change them.
- The SRN is `prefix + 2-digit year + 6 digits` (e.g. `MGL26000123`) and is never reused.

**Records are kept 5 years** (15 CFR 30.10). A filing that was ever sent, and every transmission and answer, cannot be deleted — database triggers refuse it. Cancel the filing instead. A draft that was never sent can be deleted.

**Who sees what.** Filings follow the job's row-level rule (the same people who see the job). *Settings* and the API channel are shared.

**When answers are fetched** (provider API only):
- A call-back is immediate.
- Otherwise MGL asks the status address 2, 3, 5, 10, 15, 30 and 60 minutes after sending, then every hour for about 3 days.
- The AES page does this every 10 minutes while open.
- `vercel.json` calls `GET /api/aes/cron` once a day at 12:47 UTC. It uses the same **`CRON_SECRET`** as Tracking; without it, the route runs at most 3 times per 30 minutes.
- On our own server, a timer calls it every 10 minutes — see `MOVING-TO-VPS.md` §2.

**Settings in the server file** (fallbacks; values saved in API & Integrations win):

| Variable | Meaning |
|---|---|
| `AES_CHANNEL` | `ace` (default) or `api` |
| `AES_ENV` | `test` (default) or `production` |
| `AES_API_URL` / `AES_STATUS_URL` | Provider's filing address / status address (`{id}` = provider's filing id) — https only |
| `AES_API_AUTH` / `AES_API_HEADER` / `AES_API_KEY` | How the key is sent (`bearer`, `header`, `none`), header name, key |
| `AES_WEBHOOK_SECRET` | Call-back signing secret (32+ characters, same value at the provider) |
| `PUBLIC_URL` | Used to build the call-back address sent to the provider |
| `AES_ALLOW_LOCAL=1` | Testing only: allows an `http://localhost` mock provider (ignored when `NODE_ENV=production`) |
| `AES_SELF_CHECK=1` | Testing only: lets one person do their own second check |

**Links.**
- The filing page links to the dock receipt (`/doc-receipt.html#find=REF`), the House B/L (`/documentation.html#find=REF`) and Shipment Tracking (`/tracking.html#ship=REF`), and shows the booking's status.
- `/aes.html#ref=REF` opens or prepares the filing for a job; `#f=ID` opens one filing.
- The dock receipt's ITN field also accepts an exemption legend (`NOEEI …`), except for used vehicles.

**Tables** (`sql/017_mgl_aes.sql`):

| Table | Holds |
|---|---|
| `mgl.aes_filing` | One per shipment: SRN, status, ITN / exemption, deadline, worksheet, version, second check |
| `mgl.aes_party` | USPPI, consignees, FPPI, agent |
| `mgl.aes_line` | Commodity lines |
| `mgl.aes_vehicle` | Used vehicles |
| `mgl.aes_equipment` | Containers and seals |
| `mgl.aes_transmission` | Every add / replace / cancel sent, with its body and who sent it |
| `mgl.aes_response` | Every AES answer, unique per provider event id |
| `mgl.aes_event` | History |
| `mgl.aes_poa` | Authorizations |

Code: `server/aes.js` (routes), `server/aes-rules.js` (rules shared with the page), `server/integrations/aes.js` (provider connector), page `modules/aes/`.

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/aes` | Filings with attention items, plus the *to prepare* list |
| POST | `/api/aes` | New filing `{mgl_ref, dr_id?, bl_id?}` (filled from MGL's records) |
| GET | `/api/aes/sources` | `?ref=` — dock receipts / B/Ls / booking of a job |
| GET / PUT / DELETE | `/api/aes/:id` | One filing / save (with `version`; 409 if someone else changed it) / delete a never-sent draft |
| GET | `/api/aes/:id/prefill` | Values from MGL's records for empty fields |
| POST | `/api/aes/:id/check` | Second check (another person) |
| POST | `/api/aes/:id/send` | `{action: add\|replace\|cancel, confirm_env, skip_check?, reason?, answer?}` |
| POST | `/api/aes/:id/response` | AES's answer typed from ACE |
| POST | `/api/aes/:id/exempt` | Record / undo an exemption legend |
| POST | `/api/aes/:id/writeback` | Write the ITN / legend to the dock receipt and B/L again |
| POST | `/api/aes/:id/handled` | Mark an attention item handled |
| GET / POST | `/api/aes/poa` · POST `/api/aes/poa/:id/revoke` | Authorizations |
| GET / PUT | `/api/aes/settings` | MGL's agent details and defaults (PUT: Management) |
| GET | `/api/aes/crm` | `?q=` — CRM look-up for parties |
| POST | `/api/aes/refresh` | Ask the provider for pending answers (the page calls it) |
| GET | `/api/aes/cron` | The scheduled round (Vercel cron; `Authorization: Bearer CRON_SECRET`) |
| POST | `/api/aes/callback` | Signed call-back from the provider (no session; HMAC signature) |

## Trucking (USA) and Import

- **Freight Quotation** has a seventh mode, **Trucking (USA)**, for local US moves: FTL, LTL, drayage (port / rail container), flatbed / heavy haul and expedited. It uses pick-up / delivery locations, distance in miles (`Per mile` basis), truck / trailer equipment, line haul, fuel surcharge and accessorials (detention, liftgate, lumper, chassis, pier pass, TONU…).
- Every international quote has a **Direction**: Export (from the USA) or Import (into the USA). Import loads its own standard charges (ISF 10+2, customs clearance, customs bond, import handling, delivery) and the quote check warns about ISF, bond, PGA filings and export-only lines. Trucking is stored as Domestic.
- The database stores `direction` (EXPORT / IMPORT / DOMESTIC) on `mgl.job`, `mgl.quotation` and `mgl.booking`, plus `distance_miles` on `mgl.quotation`; the register, booking and job-360 views expose it.
- **Booking** sends a **load tender** to trucking companies for Trucking jobs (built-in truckers plus every active TRUCKER in the CRM), and carries Direction for ocean / air bookings.
- **Dock Receipt** lists export bookings only; **Documentation** hides trucking bookings (trucking moves on the trucker's BOL). **Invoice** prices per-mile and per-truck lines. The **Dashboard** has a Direction filter and a Trucking mode.

## Location look-up (UN/LOCODE)

- `sql/010_mgl_unlocode.sql` creates `public.unlocode_maritime_locations`, `public.unlocode_rail_locations` and the combined view `mgl.v_location` (port / rail / airport flags).
- The data file `sql/data/unlocode_maritime_rail_2025-1.sql` (17,520 maritime + 13,143 rail rows, edition 2025-1) is loaded automatically on start-up when the tables are empty. To load a newer edition, add the new `sql/data/unlocode_*.sql` file and redeploy; it is applied once (upsert by code).
- `GET /api/locations?q=…&kind=port|rail|air|any&country=US` (signed-in users) feeds the pick lists on Place of receipt, Port of loading, Port of discharge, Final delivery and Via in Freight Quotation, and on the routing fields in Booking. Free text is still accepted for door addresses.
