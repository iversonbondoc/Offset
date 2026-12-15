# Offset

Overtime credit (offset) leave management system.

Staff can log overtime, request offset absences, and manage their profile settings (nickname, photo, password). Admins approve or reject requests and manage staff accounts.

## Run locally

```bash
npm run dev
```

Then open http://127.0.0.1:5173

- Admin login: `admin` / `admin`
- Local dev data is stored in `data.json` (created automatically on first run).

## Deploy to Cloudflare Workers

The site is served as static assets from `public/`, and the API runs in `worker.mjs` using a Workers KV namespace (`OFFSET_KV`).

1. Install dependencies: `npm install`
2. Log in: `npx wrangler login`
3. Create the KV namespace: `npx wrangler kv namespace create OFFSET_KV`
4. Copy the returned `id` into `wrangler.toml` (replace `PASTE_YOUR_KV_NAMESPACE_ID_HERE`).
5. Deploy: `npm run deploy`

If you deploy through Cloudflare Workers Builds (GitHub integration), set the deploy command to `npx wrangler deploy` and make sure the KV namespace id is committed in `wrangler.toml`. Workers KV should be enabled on your account so the `OFFSET_KV` binding works.

## Tech

Vanilla HTML, CSS, and JavaScript with a Node.js server for local development (`server.mjs`) and a Cloudflare Worker (`worker.mjs`) for production.
