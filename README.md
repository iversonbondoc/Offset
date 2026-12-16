# Offset

Overtime credit (offset) leave management system.

Staff can log overtime, request offset absences, and manage their profile settings (nickname, photo, password). Admins approve or reject requests and manage staff accounts.

## Run locally

```bash
npm run dev
```

Then open http://127.0.0.1:5173

- Admin login: `adminphilip` / `mamiadmin`
- Local dev data is stored in `data.json` (created automatically on first run).

## Deploy to Cloudflare Workers

The site is served as static assets from `public/`, and the API runs in `worker.mjs` using a Cloudflare D1 database (`DB` binding) for strongly consistent data.

1. Install dependencies: `npm install`
2. Log in: `npx wrangler login`
3. Create the D1 database: `npx wrangler d1 create offset-db`
4. Copy the returned `database_id` into `wrangler.toml` (replace the `database_id` value).
5. Deploy: `npm run deploy`

Tables and the default admin account are created automatically on first request if the database is empty.

If you deploy through Cloudflare Workers Builds (GitHub integration), set the deploy command to `npx wrangler deploy` and make sure the `database_id` in `wrangler.toml` is committed.

## Deploy to Vercel

The static site is served from `public/`, and the API is implemented as a Vercel serverless function in `api/[...path].js` that uses the Cloudflare D1 HTTP API, so the same Cloudflare D1 database is used.

1. Import the repo in Vercel with:
   - Root Directory: repository root
   - Framework Preset: Other
   - Output Directory: `public` (already set in `vercel.json`)
   - Build Command: leave empty
2. Create a Cloudflare API token with `Account -> D1 -> Edit` permission and get your Cloudflare Account ID.
3. Add Environment Variables in Vercel (Production and Preview):
   - `CLOUDFLARE_API_TOKEN` — your Cloudflare API token
   - `CLOUDFLARE_ACCOUNT_ID` — your Cloudflare account ID
   - `CLOUDFLARE_D1_DATABASE_ID` — `a0d972f9-3fef-485e-8d0b-9a884f2838e6`
4. Redeploy.

## Tech

Vanilla HTML, CSS, and JavaScript with a Node.js server for local development (`scripts/local-server.mjs`), a Cloudflare Worker (`worker.mjs`), and a Vercel serverless API (`api/handler.js`).
