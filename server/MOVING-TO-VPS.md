# Moving to our own server (VPS) — security checklist

Written 5 December 2026, after the 20-point security audit. The system runs on Vercel + Neon during the testing phase.
The items below were **deliberately left for the move to our own server, when real data starts**. Work through
every box before staff use the new server.

Nothing here needs a code change — only server settings (`server/.env`) and the server set-up.
Never put real values in this file, in chat, or in the repository: generate them on the server.

---

## 1. Parked during testing — switch on at the move

- [ ] **Two-step sign-in back on.** Do **not** copy `TWO_STEP_SIGNIN=off` to the new `.env` (testing only — it pauses two-step sign-in for everyone).
      To make it compulsory, set `MFA_REQUIRED_ROLES=management,director,employee` (or `management` only).
      Each person then sets it up once under **My account** with an authenticator app (Microsoft / Google Authenticator, 1Password …).
- [ ] **Encryption key for saved API keys.** Set `MGL_SECRET_KEY` before anyone enters QuickBooks, carrier, INTTRA or AI keys in
      **API & Integrations** (without it the server refuses to save them):
      ```bash
      openssl rand -hex 32        # paste the output into server/.env as MGL_SECRET_KEY=…
      ```
      Keep a copy in the company password manager. **If this key is lost, every saved API key must be typed in again.**
      Never change it once keys are saved.
- [ ] **Retire the shared starting password.** Accounts that have never signed in still open with the common starting password
      (set at go-live on 4 Dec 2026). In **Users & teams**, find everyone with no *Last sign-in* and reset their password
      (or deactivate the account). Do not set `INITIAL_PASSWORD`, `ADMIN_PASSWORD` or `DEMO_PASSWORD` on the new server, and keep `DEMO_SEED` unset.
- [ ] **Real email.** Production currently runs with `SMTP_HOST=json` (test mode: emails are logged, not sent). Set the
      Microsoft 365 mailbox in **API & Integrations → Email** (or the `SMTP_*` settings) and send a test.

## 2. The scheduled tracking and AES checks (were done by Vercel)

Vercel called `GET /api/tracking/cron` and `GET /api/aes/cron` once a day with a secret. On the VPS a timer on the server does it.

- [ ] Generate a **new** secret on the server (the Vercel one is write-only and cannot be read back):
      `openssl rand -hex 32` → `CRON_SECRET=…` in `server/.env`.
- [ ] Give the same value to the timer in a file only root can read, e.g. `/etc/mgl/cron.env` (`chmod 600`) containing
      `CRON_SECRET=…`, then add to root's crontab (`crontab -e`) — on our own server it can run every hour:
      ```
      17 * * * *  . /etc/mgl/cron.env && curl -fsS -m 120 -H "Authorization: Bearer $CRON_SECRET" https://<our-domain>/api/tracking/cron > /dev/null
      */10 * * * *  . /etc/mgl/cron.env && curl -fsS -m 120 -H "Authorization: Bearer $CRON_SECRET" https://<our-domain>/api/aes/cron > /dev/null
      ```
      The second line asks the AES filing provider for answers still pending (only does anything when filings go through a provider's API — README §17).
- [ ] Check it: the same `curl` **without** the header must answer `{"error":"Not allowed"}`; with it, `{"ok":true,…}`.

## 3. HTTPS and the web proxy

The app must never be reached directly from the internet — only through the proxy.

- [ ] nginx (or Caddy) in front, with a free Let's Encrypt certificate; plain `http://` redirects to `https://`.
- [ ] Port 8080 (the app's own port, `PORT`) is closed in the firewall, so the app can only be reached through the proxy.
- [ ] In `server/.env`: `COOKIE_SECURE=1`, `TRUST_PROXY=true` (exactly one proxy in front), `PUBLIC_URL=https://<our-domain>`.
- [ ] nginx passes the visitor's real address, so the sign-in limits count per visitor and the sign-in log is correct:
      ```nginx
      location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 26m;       # e-mail attachments; the app's own limit is 25 MB
      }
      ```
- [ ] QuickBooks: change the Redirect URI to `https://<our-domain>/api/qbo/callback` in **API & Integrations** *and* in the Intuit developer app.

## 4. The database

- [ ] PostgreSQL is **not reachable from the internet**: on the same server it listens on `localhost` only; port 5432 closed in the firewall.
- [ ] The app's database login (`mgl_api`) has its own strong password and is not a superuser. The security role exists
      before data is restored: `CREATE ROLE mgl_rls NOLOGIN; GRANT mgl_rls TO mgl_api;` (row-level security depends on it).
- [ ] Database on the same server: leave `PGSSL` unset. Database on another server / managed service: do **not** use
      `PGSSL=true` (it encrypts but does not check the certificate); put `?sslmode=verify-full` at the end of `DATABASE_URL` instead.
- [ ] Moving the data from Neon: `pg_dump -Fc` from Neon → `pg_restore` into the new database, then `npm run migrate`.
      Afterwards sign in as each role (employee, director, management) and check each sees only what they should.
- [ ] **Automatic backups**, kept **off** the server: nightly `pg_dump -Fc mgl > mgl_$(date +%F).dump` copied to separate storage,
      keep at least 30 days. Test a restore once before going live, then every few months.

## 5. The server itself

- [ ] Firewall open only for 443 (HTTPS), 80 (redirect to HTTPS) and SSH.
- [ ] SSH with keys only (password log-in and root log-in switched off).
- [ ] Automatic operating-system security updates switched on.
- [ ] Node.js 20 or newer; the app runs as its own non-root user under systemd (restarts after a crash or reboot).
- [ ] `server/.env` readable only by that user (`chmod 600`); it is never committed (`.env` is in `.gitignore`).
- [ ] `npm audit` in the project folder and in `server/` shows no vulnerabilities before going live — repeat monthly.

## 6. Last check before staff start

- [ ] Sign in, sign out, wrong password ×5 (the account locks for 15 minutes), forgot-password email arrives.
- [ ] Two-step sign-in asks for the code.
- [ ] The tracking timer ran (Shipment Tracking shows the last check time).
- [ ] A quotation PDF email reaches an outside address.
- [ ] Remove the old Vercel environment settings that are no longer needed, then pause or delete the Vercel project once
      everyone uses the new address.
