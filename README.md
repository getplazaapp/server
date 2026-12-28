# Plaza server

A calm money board for the whole family, from one [YNAB](https://www.ynab.com)
budget. It shows only two things: **what the family can spend**, and **what
the family is saving for**. Debt, income, overspending and account balances
stay in YNAB with the person who runs the budget.

Plaza is two parts:

- **This server.** It reads your budget, serves the board as a web page (a
  kitchen iPad makes a good kiosk), and is the server for the iPhone app.
- **Plaza for iPhone**, on the [App Store](https://apps.apple.com/app/id6840379538):
  the board, Home Screen and Lock Screen widgets, and notifications. It
  connects to any Plaza server.

The boundary is kept in the server, not the stylesheet: a browser or phone
only ever gets category names, amounts left (never below $0), the month's
spending per category, and goal progress. Nothing else crosses the wire.

## Run it

You need a YNAB personal access token (YNAB → Account Settings → Developer
Settings) and your budget's ID (the UUID in the YNAB web address).

```bash
docker run -d --name plaza -p 8080:8080 \
  -v plaza-data:/data \
  -e YNAB_TOKEN=... -e YNAB_BUDGET_ID=... \
  -e PLAZA_PIN=1234 \
  -e PLAZA_SPEND_GROUPS="Everyday" \
  ghcr.io/getplazaapp/server:1
```

Or with Docker Compose:

```yaml
services:
  plaza:
    image: ghcr.io/getplazaapp/server:1
    ports: ["8080:8080"]
    volumes: ["plaza-data:/data"]
    environment:
      YNAB_TOKEN: ${YNAB_TOKEN}
      YNAB_BUDGET_ID: ${YNAB_BUDGET_ID}
      PLAZA_PIN: ${PLAZA_PIN}
      PLAZA_SPEND_GROUPS: Everyday
      TZ: America/New_York
    restart: unless-stopped
volumes:
  plaza-data:
```

Put it behind HTTPS (Caddy, Traefik, nginx, a Cloudflare tunnel): the iPhone
app signs in only over HTTPS. The image trusts the proxy's
`X-Forwarded-Proto` and `X-Forwarded-Host` headers, so serve it only through
a proxy that sets them. Keep `/data` on a volume: it holds the signed-in
phones, and without it every restart signs them out.

Image tags follow the releases: `1` (newest 1.x), `1.0`, and `1.0.0`.

## Configuration

| Variable | Meaning |
|---|---|
| `YNAB_TOKEN` | YNAB personal access token |
| `YNAB_BUDGET_ID` | the budget UUID, from the YNAB web address |
| `PLAZA_PIN` | the 4-digit family PIN (required; the server will not start without it) |
| `PLAZA_SPEND_GROUPS` | comma-separated category **group** names whose categories become spend tiles |
| `PLAZA_HIDE_GROUPS` | groups to leave out entirely, goals included |
| `PLAZA_HIDE_CATEGORIES` | single categories to leave out, wherever they are |
| `PLAZA_GOAL_GROUPS` | optional; when set, only these groups feed the goals section |
| `TZ` | your time zone, for "this month" and quiet hours (default `America/New_York`) |
| `PLAZA_DB` | path of the SQLite file (default `/data/plaza.db`) |
| `PLAZA_ADMIN_PASSPHRASE` | turns on the admin MCP endpoint at `/mcp`; without it `/mcp` always answers 401 |
| `PLAZA_SLACK_WEBHOOK` | a Slack incoming webhook for the `/support` contact form |
| `PLAZA_DEMO` | `1` serves sample data and needs no YNAB token; with a `PLAZA_PIN` it keeps every gate (mock mode) |
| `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_TOPIC`, `APNS_ENV` | push notifications; see below |

Curate the board from inside YNAB: group membership *is* the configuration.
Savings goals need no setup: any visible category with a target of any kind,
outside the spend and hidden groups, appears with a progress bar. Amounts
are for your local month (`TZ`), so the board rolls over at local midnight.
An overspent category shows **$0**, never a negative number: the board
never scolds.

## The PIN

A browser that enters the PIN gets its own random, signed cookie and stays
trusted for a year. The signing key comes from `YNAB_TOKEN` and
`PLAZA_PIN`, so **changing either one signs out every device and phone**.

Wrong guesses share one budget of 10 per hour across all devices. When it
is used up, the gate turns everyone away, even with the right PIN, until the
oldest wrong guess is an hour old. Each wrong guess is logged.

## The iPhone app

In the app, type your server's address and sign in with a name for the
phone and the family PIN. The server is its own small OAuth 2.1
authorization server (code flow with PKCE, refresh tokens, revocation) at
`/.well-known/oauth-authorization-server`. A phone stays signed in until it
signs out, an admin removes it, or the PIN or YNAB token changes.

The app reads `/api/v1/board` and the live stream `/api/v1/events`, and
saves its notification choices at `/api/v1/push`.

**Notifications need the app publisher's push key.** Apple delivers push
notifications only for a key from the Apple team that publishes the app,
so a self-hosted server cannot send them, and leaves the `APNS_*` variables
unset. Everything else works: the board, live updates while the app is
open, and widgets, which refresh on iOS's own schedule instead of at once.

## Admin MCP

With `PLAZA_ADMIN_PASSPHRASE` set, `POST /mcp` is an MCP server (streamable
HTTP) with two tools, `list_phones` and `remove_phone`. MCP clients sign in
through the same OAuth server with the `admin` scope, and the sign-in page
asks for the passphrase, from its own guess budget. A phone's token never
opens `/mcp`.

## Public pages

`/privacy` and `/support` are outside the PIN gate. The support page's
contact form posts to `PLAZA_SLACK_WEBHOOK`; without it the form says it
cannot send. A hidden honeypot field drops bots, and all messages share a
budget of 20 an hour.

## Develop

Node 22.13 or later (`node:sqlite`).

```bash
npm install
PLAZA_DEMO=1 npm run dev                  # sample board, no PIN
PLAZA_DEMO=1 PLAZA_PIN=4321 npm run dev   # mock mode, for the iPhone app
npm test
npm run build && node build/index.js      # production build
```

## Releases

Each GitHub release `vX.Y.Z` publishes `ghcr.io/getplazaapp/server:X.Y.Z` (and
`X.Y`, `X`) for `linux/amd64` and `linux/arm64`. The release notes say which
iPhone app versions it works with.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
