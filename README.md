# MGL Operations — Miami Global Lines

One web application with one login for every module:

| Module | Page | Source |
|---|---|---|
| Portal (home after sign-in), login, users & teams | `/`, `/login.html` | `modules/portal` |
| Freight Quotation | `/quotation.html` | `modules/quotation` |
| Rate Search & History — one shared library of carrier contract and spot rates (USD), plus past MGL quotes | `/rates.html` | `modules/rates`, `server/rates.js` |
| Booking | `/booking.html` | `modules/booking` |
| CRM (shared by everyone) | `/crm.html` | `modules/crm` |
| Dock Receipt | `/doc-receipt.html` | `modules/dock-receipt` |
| Documentation — Master B/L SI + MGL House B/L | `/documentation.html` | `modules/documentation` |
| Invoicing + QuickBooks Online | `/invoice.html` | `modules/invoice` |
| Dashboard & Management Reports | `/dashboard.html` | `modules/dashboard` |
| API & Integrations — email, QuickBooks, AI, INTTRA, carrier APIs (API administrators only) | `/integrations.html` | `modules/integrations`, `server/integrations` |

Access follows the company hierarchy: **Employee** → own jobs · **Team Director** → whole team · **Management (New Jersey)** → everything. It is enforced inside PostgreSQL with row-level security (`server/sql/008_mgl_auth_schema.sql`).

## Folder layout

```
server/            Node.js API (Express + PostgreSQL), login & security (auth.js), SQL migrations (sql/001–015)
server/public/     the built pages the server delivers — ready to run, no build needed
modules/<name>/    source of each page (app.js, render.js …) + its build.py
shared/            MGL logo, shared styles (quote.css), Excel helper
build.py           rebuilds every page into server/public
```

## Run it

```bash
cd server
npm install
cp .env.example .env          # DATABASE_URL, Microsoft 365 SMTP, PUBLIC_URL …
npm run migrate               # creates schema "mgl" and the security rules
node server.js --create-admin you@miamigloballines.com "Your Name" 'Str0ng-Passw0rd'
npm start                     # http://localhost:8080 → sign in
```

Full set-up, hosting, QuickBooks, email and API notes: **`server/README.md`**.
Before moving to our own server (VPS) with real data: **`server/MOVING-TO-VPS.md`** (security checklist).

## Change a module

```bash
npm install                   # once, in this folder (jsPDF, AutoTable, fflate used by the build)
# edit modules/<name>/app.js (or render.js / build.py)
python3 build.py <name>       # or: python3 build.py   (all modules)
```

The build writes the finished page into `server/public/`. Commit both the source and the built page.

> Keep this repository **private** — it contains MGL's business rules and default bank details on the invoice template.
