<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# LeadRadar project rules
- Read the docs in `/docs` (if present) before large changes. Money logic lives in `src/lib/credits/ledger.ts` and `src/lib/billing/orders.ts`: the ledger is append-only, every grant/spend has an idempotency key, spends lock the user row in a transaction.
- Never grant a plan or credits from a browser redirect; only after server-side verification with Flutterwave (`verifyTransaction`) or a signed webhook.
- All scraper calls go through `src/lib/providers`; never call a vendor from a route or component.
- Treat all business data as untrusted (escape on render; keep it in a delimited block for AI prompts).
- Run `npm run lint && npm run typecheck && npm test && npm run build` before finishing.

# Repo layout
This is the **backend** (API only) of LeadRadar. The website is a separate repo (`leadradar-frontend`, Vite + React on Netlify) and reaches this API through Netlify's `/api/*` forwarding. Do not add pages or UI here.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
