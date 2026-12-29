# Vyom UI

The Next.js front end for Vyom. The browser only talks to `/api/*` on this app, and this app forwards those calls to the Vyom API (`vyom-api`), adding the proxy secret and the client IP.

## Setup

Requirements: Node.js 24 or later and pnpm 11.

```sh
pnpm install
cp .env.example .env.local   # then set PROXY_SECRET to the API's value
pnpm dev                     # http://localhost:3000
```

Run the API next to it (see `vyom-api/README.md`), on the port in `API_URL`. The API's default is `http://127.0.0.1:4000`.

## Environment variables

Set in `.env.local`. All of them are read on the server only; none reach the browser.

| Variable | Required | Purpose |
|---|---|---|
| `API_URL` | yes | Origin of the API, with no path, such as `http://127.0.0.1:4000`. |
| `PROXY_SECRET` | yes | Must equal the API's `PROXY_SECRET`. A different value makes every call fail with `BAD_PROXY_SECRET`. |
| `CLIENT_IP_HEADER` | **yes in production**; leave empty locally | Name of the request header your hosting edge sets to the real client IP, such as `x-real-ip`. The edge must overwrite it on every request, and it must hold one address. |

If `API_URL` or `PROXY_SECRET` is missing, each request that needs it fails with an error that names the variable. The values are never printed.

**`CLIENT_IP_HEADER` in production.** The API limits logins per client address. Without this header, the API sees only this server's address, so every visitor shares one login limit, and one person guessing wrong can lock out the whole platform. The server logs one error at start-up when it is unset in production. When it is set but a request arrives without it, the server logs an error at most once a minute. Nothing refuses to start.

**A wrong `PROXY_SECRET`.** The server logs one line that names `PROXY_SECRET` as the cause, and visitors see the normal "Something went wrong" screen, not a login prompt.

**Deploy order.** Deploy the API first. Keep each API release compatible with the UI release before it, so the UI can follow.

## Shared code

`src/shared/` is a copy of `vyom-api/src/shared/`. Never edit it by hand.

- `pnpm sync:shared` copies the files. It reads the API from `VYOM_API_DIR`, which defaults to `../vyom-api`.
- `pnpm check:shared` exits with status 1 and lists the differences when a copy is missing, stale or edited. `pnpm test` runs this check first.

## Scripts

| Script | What it does |
|---|---|
| `pnpm dev` | Development server. |
| `pnpm build` / `pnpm start` | Production build and server. |
| `pnpm test` | Checks the shared copy, then runs the unit tests. |
| `pnpm typecheck` | TypeScript, with no emit. |
| `pnpm lint` | ESLint. |
| `pnpm sync:shared` | Copies the shared code from the API. |
| `pnpm check:shared` | Fails if the shared copy differs from the API. |

## Running next to the API

1. Start the API (`pnpm dev` in `vyom-api`, with its own `.env`).
2. Set `API_URL` and `PROXY_SECRET` here to match, then run `pnpm dev` here.
3. Open `http://localhost:3000/login`, enter the shop code, then the User ID and password.

Logo URLs come from the API as `/api/public/...`, so the browser loads them through this proxy with no extra setup.

## Updating to part 3a

Part 3a adds the **Cash book** and **Expenses** screens and the bank accounts setting. Update the API first, following "Updating to part 3a" in `vyom-api/README.md` (backup, migrate, restart), then build and start this app (`pnpm build`, `pnpm start`).

Some cash book and expense rights that staff already hold take effect with the update, so check everyone's rights in Settings, Staff. Then count each drawer in Cash book and type each bank balance (Check against the bank).

## Updating to part 3b

Part 3b adds the **Purchases** and **Suppliers** screens. Back up the database first and update the API, following "Updating to part 3b" in `vyom-api/README.md`, then build and start this app (`pnpm build`, `pnpm start`).

That section also lists what the Owner does afterwards: staff rights, and the GST in the cost of goods.

## Updating to part 4

Part 4 adds the **Staff** screens (attendance, pay, people) and **My attendance and pay** in the account menu. Back up the database first and update the API, following "Updating to part 4" in `vyom-api/README.md`, then build and start this app (`pnpm build`, `pnpm start`).

## Updating to part 5a

Part 5a adds the **Dashboard**, the **Reports** and **Settings, Activity**. Back up the database first and update the API, following "Updating to part 5a" in `vyom-api/README.md`, then build and start this app (`pnpm build`, `pnpm start`).

That section also lists what the Owner checks afterwards, and what to ask the accountant about the GST set.

## Updating to part 5b

Part 5b adds the **Consumables** and **Assets** screens. Back up the database first and update the API, following "Updating to part 5b" in `vyom-api/README.md`, then build and start this app (`pnpm build`, `pnpm start`).

That section also says which staff rights start to count, what to ask the accountant, and how to put a wrong count right.

## Updating to Vyom AI

Back up the database first and update the API, following "Updating to Vyom AI" in `vyom-api/README.md`, then build and start this app. The key is set in the API; this app needs no new setting. An answer comes in pieces, so a proxy in front of this app must not hold back (buffer) `/api/ai/ask`, and must allow it 5 minutes.

## Installable app

Each shop's login page and signed-in pages link `/manifest/<shop-code>`, so the installed app takes the shop's name, colours and logo. Pages without a shop (the shop-code page, the platform admin area) link `/manifest/_`, which always gives the Vyom defaults. A malformed or unknown code, or an API that is down, also gives the defaults, with status 200. The manifest is cached for 60 seconds.

- Icons live in `public/icons/`: 192 and 512 pixel icons, a maskable 512 icon and a 180 pixel apple-touch-icon. They were drawn from a simple SVG and exported once; the SVG is not kept in the repository.
- Versions: `next.config.mjs` sets `VYOM_SW_VERSION` once per build (a random value, unless you set `VYOM_SW_VERSION` in the environment). It is inlined in the client code, so the registrar registers `/sw.js?v=<value>`. The worker takes its cache name from that address (`vyom-static-<value>`), so a new build gets a new cache and an unchanged build keeps the same worker. Without a value the worker still works, under the cache name `vyom-static-dev`.
- `public/sw.js` caches only `/_next/static/` files and `public/offline.html`. It stores a build file only when the answer is 200, not redirected and not HTML, and a failed cache write is ignored. It never caches or answers pages, client-side navigation data, `/api/*`, `/manifest/*`, logos or non-GET requests. A page that cannot load shows the neutral offline page, which names no shop and has a "Try again" button.
- A new worker waits until the open tabs of the old one close, so a page never mixes files from two versions and nothing reloads under someone typing. When it activates, it removes every other cache, so old files and an old offline page do not stay on the device. `sw.js` is served with `Cache-Control: no-cache`; the query does not change that.
- The worker is registered in production builds only. A failed registration is ignored.
- The proxy does not run for `/manifest/*`, `/sw.js`, `/offline.html` or `/icons/*`; the matcher works on the path, so `?v=` does not change that.
- Signing out clears the shop's branch choice from local storage and the reload mark from session storage. The remembered shop code (a cookie) stays. Cache Storage holds only build assets and the offline page, so it has nothing of a shop to clear.
