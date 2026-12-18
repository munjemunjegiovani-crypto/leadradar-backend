# LeadRadar — Backend (API)

This is the **backend** of LeadRadar: the API, the database logic, the credit ledger, payments and AI messages.
The website that people see is a **separate repo** (`leadradar-frontend`, hosted on Netlify).

```
 visitor's browser ──► Netlify (frontend)  ──/api/*──►  Vercel (this backend)  ──►  Neon Postgres
                                                              │
                                        Outscraper (lead data), Anthropic (AI messages), Flutterwave (payments)
```

The browser only ever talks to the Netlify address. Netlify forwards every `/api/...` call to this backend
(one line in the frontend's `netlify.toml`). That keeps login cookies on your own website address.

Stack: Next.js (API routes only, no pages) · Postgres · Drizzle ORM · zod · Flutterwave · Anthropic API.

---

## 1. Settings (environment variables)

Set these in **Vercel → your backend project → Settings → Environment Variables**. Never put real values in the repo or in chat.
Locally, copy `.env.example` to `.env.local`.

| Name | Required? | What it is |
|---|---|---|
| `DATABASE_URL` | **Yes** | Postgres connection string from Neon's **Connect** dialog (starts with `postgresql://`, includes the password) |
| `FRONTEND_URL` | **Yes** | Your website's address, e.g. `https://leadradar.netlify.app`. Several allowed, separated by commas. Used for security checks and to send people back after paying |
| `ADMIN_EMAILS` | Recommended | Emails that get admin rights when they sign up |
| `LEAD_PROVIDER` | Optional | `mock` (fake data, default) or `outscraper` |
| `OUTSCRAPER_API_KEY` | For real leads | From your Outscraper account |
| `SCRAPER_DAILY_RECORD_CAP` | Optional | Max records scraped per day across all users (protects your wallet). Default 200 |
| `ANTHROPIC_API_KEY` | For AI messages | Without it, a simple template message is used instead |
| `FLUTTERWAVE_SECRET_KEY` | For payments | Flutterwave secret key |
| `FLUTTERWAVE_WEBHOOK_HASH` | For payments | A secret you choose; set the same value in Flutterwave's webhook settings |
| `XAF_PER_USD` | Optional | Exchange rate used for XAF prices. Default 600. Update it now and then |
| `APP_URL` | Optional | This backend's own address (detected automatically on Vercel) |
| `SMTP_HOST` | For emails | Mail server for confirmation and password-reset emails, e.g. `smtp.gmail.com` (Gmail with an app password) or `smtp-relay.brevo.com`. Without it no emails are sent; locally the link is shown on screen instead |
| `SMTP_PORT` | Optional | Default 465 (secure). Use 587 if your provider says so |
| `SMTP_USER` / `SMTP_PASS` | For emails | Login for the mail server (for Gmail: the address and a 16-letter app password) |
| `EMAIL_FROM` | Optional | Sender shown to users, e.g. `LeadRadar <hello@yourdomain.com>`. Defaults to `SMTP_USER` |
| `ENABLE_DEV_PAYMENTS` | Local only | `true` lets you fake-buy plans while testing. **Ignored in production** |

A wrong value never crashes the site silently: open `https://YOUR-BACKEND/api/health` (see section 6).

---

## 2. Run it on your own computer

```bash
npm install
cp .env.example .env.local       # keep LEAD_PROVIDER=mock; set FRONTEND_URL=http://localhost:5173
npm run dev                      # http://localhost:3000
```

With no `DATABASE_URL` it uses an embedded Postgres stored in `.data/`, so it works immediately with fake data.
Then start the frontend (see its README) and open http://localhost:5173.

Checks before you deploy: `npm run lint && npm run typecheck && npm test && npm run build`

---

## 3. Create the database (you own it)

1. Create a free Postgres at [neon.tech](https://neon.tech). You are the owner, so it keeps working if you stop using Claude.
2. In Neon click **Connect** and copy the connection string (turn **Connection pooling** ON for Vercel).
3. **Create the tables** (do this once, and again whenever the schema changes). On Ubuntu:
   ```bash
   nano ~/neon.txt                       # paste the string, save with Ctrl+O, Enter, Ctrl+X
   DATABASE_URL="$(cat ~/neon.txt)" npm run db:migrate
   rm ~/neon.txt
   ```
   You should see `Migrations applied`. (If you already ran it earlier for this database, it just says the same.)

Changing the database structure later: edit `src/lib/db/schema.ts`, run `npm run db:generate`, commit the new file in `drizzle/`, then run `db:migrate` as above.

---

## 4. Deploy the backend on Vercel

1. vercel.com → **Add New → Project** → import this repo (`leadradar-backend`).
2. Add the environment variables from section 1 (at least `DATABASE_URL`, `FRONTEND_URL`, `ADMIN_EMAILS`).
3. **Deploy.** Then open `https://YOUR-BACKEND.vercel.app/api/health`. You want `"ok": true`.
4. **Turn off the Vercel login lock** for it: Project → **Settings → Deployment Protection → Vercel Authentication → Disabled**. Otherwise Netlify cannot reach the API.
5. Copy the backend address into the frontend's `netlify.toml` (see the frontend README).

Changed a variable? It only takes effect after a **Redeploy** (Deployments → ⋯ → Redeploy).

> Vercel's free Hobby plan is for non-commercial use. Check Vercel's current terms and move to a paid plan before you charge customers.

---

## 5. Going live checklist

1. **Real leads:** set `OUTSCRAPER_API_KEY` and `LEAD_PROVIDER=outscraper`. Run **one real search and one unlock** and check the results look right (see "Not verified").
2. **AI:** set `ANTHROPIC_API_KEY` (uses `claude-haiku-4-5-20251001`).
3. **Payments:** in Flutterwave use **test** keys first. Set `FLUTTERWAVE_SECRET_KEY` and `FLUTTERWAVE_WEBHOOK_HASH`. In Flutterwave's settings set the webhook URL to
   `https://YOUR-BACKEND.vercel.app/api/webhooks/flutterwave` and the secret hash to the same value. Test a USD card and an XAF mobile-money purchase, then switch to live keys and buy the cheapest pack yourself.
4. **Legal:** replace the `[PLACEHOLDER]` text on the frontend's Terms / Privacy / Refunds pages and have a lawyer review them before you take payments.
5. Change the Neon password if it was ever shared, and make sure `ADMIN_EMAILS` is right.

---

## 6. When something breaks

Open `https://YOUR-BACKEND.vercel.app/api/health`. It shows which settings are wrong (names only, never values).

| What you see | What it means | Fix |
|---|---|---|
| `"database":"failed"` with `"databaseErrorCode":"28P01"` | Wrong database password | Copy a fresh string from Neon's Connect dialog into `DATABASE_URL`, redeploy |
| `"databaseUrlSet":false` or `"databaseUrlLooksValid":false` | `DATABASE_URL` missing, has quotes/spaces, or lacks `user:password@` | Paste the string again, no quotes |
| `"tablesPresent":false` | Tables were never created | Run `db:migrate` (section 3) |
| `"settingsOk":false` with `"badSettings":["LEAD_PROVIDER"]` | That setting has an invalid value | Set it to `mock` or `outscraper`, redeploy |
| `"frontendUrlSet":false` | `FRONTEND_URL` not set | Set it to your Netlify address, redeploy |
| Website says "Bad origin" or logins fail | `FRONTEND_URL` doesn't match the address in the browser | Set it to exactly that address (include your custom domain too, comma-separated) |
| Website API calls return a Vercel login page | Deployment Protection is on | Section 4, step 4 |

Logs: Vercel → your project → **Logs**. Click a red line to read the message.

---

## 7. Everyday changes (no Claude needed)

- **Prices, credits, limits:** `src/lib/plans.ts` (plans and credit packs). Commit, and Vercel redeploys.
- **Founding-member discount:** `FOUNDING_DISCOUNT` in `src/lib/plans.ts`.
- **XAF price:** change `XAF_PER_USD` in Vercel and redeploy.
- **Scoring rules:** `src/lib/scoring/score.ts` (has tests: `npm test`).
- **Swap the lead vendor:** add a file in `src/lib/providers/` implementing `LeadProvider` and select it in `index.ts`. Never call a vendor from a route.
- **Money code:** `src/lib/credits/ledger.ts` and `src/lib/billing/orders.ts`. The ledger is append-only, every grant/spend has an idempotency key, and spends lock the user row. Never grant a plan or credits from a browser redirect; only after `verifyTransaction` or a signed webhook.
- Any developer, or any AI assistant, can maintain this: it is plain Next.js + Postgres. Give them this README and `AGENTS.md`.

---

## 8. How money works

- Payments are **prepaid periods** (30 days or 12 months), not auto-renewing; same for cards and mobile money. Yearly plans release credits monthly.
- A purchase is applied only after the server asks Flutterwave to verify it (both the redirect callback and the webhook do this), exactly once per order.
- Unlocking spends 1 credit, never when no contact is found.
- After paying, Flutterwave sends the person to this backend's `/api/billing/callback`, which verifies the payment and sends them on to `FRONTEND_URL/billing`.

## 9. Not verified — check these first

- **Outscraper field names** and the email-lookup endpoint were written from documentation excerpts without a live key. Run one real search; if fields look empty, adjust `src/lib/providers/outscraper.ts` (it degrades gracefully).
- **Flutterwave** was not tested against the real API (no keys). Test in sandbox before live.
- **Netlify forwarding of the visitor's IP:** the sign-up/login limiter reads Netlify's `x-nf-client-connection-ip` header. Login is also limited per email, so a wrong assumption cannot lock everyone out, but check that sign-ups from two different phones both work.
- Everything else (signup, search, unlock, save, AI message, dev checkout, logout) was tested end to end locally with the frontend in front of this backend.

## 10. Known limitations

- Sign-up/login rate limiting is in memory per server instance; move to Upstash Redis with real traffic.
- Search jobs run in the request's background (`after()`, up to 60 s on Vercel). Very large areas need a queue (Inngest).
- No email verification, **no password reset**, Google sign-in, admin dashboard, or platform-sent email yet.
- The website-quality check covers up to 25 sites per search; it is not a full Lighthouse audit.
- Add monitoring (uptime checks, Sentry) and confirm Neon backups before marketing hard.
