# PulseWatch

[![CI](https://github.com/BuiltWithChetna/pulsewatch/actions/workflows/ci.yml/badge.svg)](https://github.com/BuiltWithChetna/pulsewatch/actions/workflows/ci.yml)

**A self-hosted uptime monitor with automatic outage detection, alerts and a public status page.**

Small teams often find out that their website is down from an annoyed user. Hosted monitoring tools cost money and cannot see services inside a private network. PulseWatch runs on your own machine: it checks your websites and APIs on a schedule, opens an outage when one fails, tells your team on Slack or Discord, and shows your users a status page.

![Dashboard](docs/screenshots/dashboard.png)

## Contents

- [Features](#features)
- [How it is used](#how-it-is-used)
- [Quick start](#quick-start)
- [Technologies](#technologies)
- [Architecture](#architecture)
- [API](#api)
- [Testing](#testing)
- [Screenshots](#screenshots)
- [AI development experience: Code0](#ai-development-experience-code0)
- [Known limitations](#known-limitations)

## Features

**Monitoring**
- Checks any HTTP address every 30 seconds to 1 hour, with GET, HEAD or POST, custom headers and a timeout
- Decides what counts as working: a range of status codes and, optionally, text the response must contain
- Opens an outage only after several failures in a row, so one hiccup does not wake anybody up
- Warns 14 days before an SSL certificate expires

**Alerts**
- Slack, Discord and generic webhooks, with a "Send test" button
- One message when a monitor goes down and one when it recovers
- Maintenance windows: failures open no outage, send no alert and do not count against uptime

**Insight**
- Dashboard with status, 24 hour uptime and a latency sparkline for every monitor
- Detail page with a latency chart (24 hours, 7 days, 30 days), outage history and every check
- Public status page with 90 days of history, planned maintenance and updates you write

**Team and interface**
- Admins and members. The first account becomes the admin, and sign-up then closes
- Light and dark mode, and a layout that works on a phone

## How it is used

1. **Set up.** Open a new installation and create the admin account.
2. **Add a channel.** Paste a Slack or Discord webhook address and send a test message.
3. **Add a monitor.** Enter an address and choose who to notify. The first check runs within seconds.
4. **Something breaks.** After two failures in a row the monitor turns red, an outage opens and the channel gets a message.
5. **It recovers.** The outage closes with its duration, and the channel is told.
6. **Keep users informed.** Publish a status page at `/status/your-name` and post updates on it.

| | Member | Admin |
|---|---|---|
| View everything, add, edit, pause and check monitors | yes | yes |
| Delete monitors | | yes |
| Manage channels, maintenance, status pages and the team | | yes |

## Quick start

You need **Node.js 22 or newer**. You do not need to install MongoDB: the first start downloads it (about 85 MB) and keeps its data in `.data/`.

```bash
git clone https://github.com/BuiltWithChetna/pulsewatch.git
cd pulsewatch
npm install
```

**Try it with demo data** (recommended):

```bash
npm run seed
npm run demo
```

Open http://localhost:5173 and sign in as `admin@example.com` with the password `demo-password`. The demo starts a few small websites of its own. One of them fails for 3 minutes in every 10, so you can watch an outage open and close. The history in the demo is invented; every new check is real.

**Start empty:** use `npm run dev` instead and create your own admin account. If you seeded the demo before, delete the `.data` folder first.

### Configuration

Development needs no configuration. To change something, copy `server/.env.example` to `server/.env`.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `4000` | Port of the API. In development the interface expects 4000 |
| `MONGO_URI` | local database | Any MongoDB, for example Atlas. Required in production |
| `JWT_SECRET` | development value | At least 32 characters. Required in production |
| `BLOCK_PRIVATE_TARGETS` | `false` | `true` refuses to contact private network addresses |
| `TRUST_PROXY` | `0` | Number of reverse proxies in front of the app |

### Production

One process serves both the API and the interface. Set `MONGO_URI` and `JWT_SECRET` in `server/.env`, then:

```bash
npm run build
npm start
```

Open http://localhost:4000. On Windows, use a Unix-style shell such as Git Bash or WSL for `npm start` and `npm test`.

With Docker, which brings its own MongoDB:

```bash
echo "JWT_SECRET=$(openssl rand -hex 48)" > .env
docker compose up --build
```

## Technologies

| Part | Choice | Why |
|---|---|---|
| Database | MongoDB with Mongoose | Aggregations for the statistics, TTL indexes for clean-up, unique partial indexes for correctness |
| API | Node.js, Express 5 | Express 5 passes errors from async handlers to the error handler by itself |
| Validation | zod | One schema per request, with a message for each field |
| Outgoing requests | undici | The library behind Node's own `fetch`, with control over DNS lookups |
| Interface | React, React Router, Vite | Component model, client-side routing, fast builds |
| Charts | Recharts for latency, hand-written SVG and CSS for the small ones | A library only where axes and tooltips justify it |
| Tests | `node:test`, supertest, Playwright | The built-in runner avoids known problems between Jest and the MongoDB driver |

## Architecture

```mermaid
flowchart LR
  Browser[React app] -->|JSON, JWT| API[Express API]
  Visitor[Status page visitor] -->|no account| API
  API --> DB[(MongoDB)]
  Scheduler -->|claims due monitors| DB
  Scheduler --> Checker -->|HTTP| Sites[Your websites]
  Checker --> State[State machine] --> DB
  State -->|down, recovered| Notifier --> Channels[Slack, Discord, webhook]
```

A request passes through `routes/` (validation and permissions), `services/` (the logic) and `models/` (Mongoose), and every error ends in `middleware/errors.js`.

```
server/
  src/
    config/       environment, database connection
    models/       Mongoose schemas and indexes
    routes/       endpoints, and their zod schemas
    services/     checker, state machine, notifier, statistics, ...
    jobs/         the scheduler
    middleware/   sign-in, validation, rate limits, errors
    utils/        outgoing requests, dates
  scripts/        local database, demo data, smoke test
  tests/
client/src/
  pages/  components/  hooks/  utils/
e2e/              browser test, which also takes the screenshots
```

### Design decisions

**No monitor is checked twice.** The scheduler finds a due monitor and moves its next check into the future in a single `findOneAndUpdate`. Two server processes can share one database, because only one of them can win each monitor.

**An outage is opened exactly once.** Several failures can arrive together. Each tries to create an outage, and a unique partial index on `{ monitor }` where `open: true` lets one through. Whoever created the document sends the alert. The outage is written before the monitor's state, so if the process stops in between, the next check repairs it.

**Uptime stays fast and storage stays bounded.** Raw checks are deleted after 30 days by a TTL index. Every check also updates a small document per monitor and day, and long-range uptime reads only those. Uptime is rounded down, so a single failure never shows as 100%, and "no data" is never shown as 100% either.

**Secrets do not come back.** Header values and webhook addresses are masked in every response. If a monitor is moved to another site, its header values must be typed again. Otherwise anyone who can edit a monitor could send a saved API key to their own server.

**Contacting user-supplied addresses is a risk (SSRF).** Watching internal services is a main reason to self-host, so private addresses are allowed by default. If you do not fully trust everyone who can add monitors, set `BLOCK_PRIVATE_TARGETS=true`. Addresses are checked at the moment of connecting and on every redirect, so DNS tricks do not get around it.

**Signing out works on the server.** Every request loads the user from the database. Removing someone, changing a role or changing a password takes effect immediately.

## API

All paths start with `/api`. Except where noted, send `Authorization: Bearer <token>`.

| Method and path | Purpose |
|---|---|
| `GET /health` | Health of the app and database (no account) |
| `GET /auth/setup-status`, `POST /auth/register`, `POST /auth/login` | First-time setup and sign-in (no account) |
| `GET /auth/me`, `POST /auth/change-password` | Your own account |
| `GET` `POST /users`, `PATCH` `DELETE /users/:id` | Team (admin) |
| `GET /dashboard` | All monitors with their last 24 hours |
| `GET` `POST /monitors`, `GET` `PATCH` `DELETE /monitors/:id` | Monitors (delete: admin) |
| `POST /monitors/:id/pause`, `/resume`, `/check-now` | Actions |
| `GET /monitors/:id/checks?limit=&before=` | Checks, newest first, with a cursor for the next page |
| `GET /monitors/:id/stats?range=24h\|7d\|30d&tz=` | Uptime and chart data |
| `GET /monitors/:id/outages` | Outage history |
| `GET` `POST /channels`, `PATCH` `DELETE /channels/:id`, `POST /channels/:id/test` | Channels (changes: admin) |
| `GET` `POST /maintenance`, `DELETE /maintenance/:id` | Maintenance windows (changes: admin) |
| `GET` `POST /status-pages`, `GET` `PATCH` `DELETE /status-pages/:id` | Status pages (changes: admin) |
| `POST /status-pages/:id/updates`, `PATCH` `DELETE /status-pages/:id/updates/:updateId` | Updates for visitors (admin) |
| `GET /public/status/:slug` | The public status page (no account) |

Errors always have the same shape. `details` is present when the problem belongs to a field:

```json
{
  "error": "Please check the highlighted fields.",
  "details": [{ "path": "url", "message": "Enter a full address starting with http:// or https://" }]
}
```

`400` invalid input, `401` not signed in, `403` not allowed, `404` not found, `409` conflict, `413` too large, `429` too many requests, `502` a test message was not delivered, `500` anything unexpected.

## Testing

```bash
npm test         # API tests against a real, temporary MongoDB
npm run lint
npm run build
npm run smoke    # starts the built app in production mode and checks the basics
npm run e2e      # clicks through the main workflows in Google Chrome
```

The API tests cover sign-in and permissions, validation, the checker, the scheduler, the state machine, alerts, maintenance, statistics, SSL checks and the public page. They include the hard cases: ten failures arriving at once open one outage, twenty workers competing for five monitors take each one once, and a crash halfway through opening an outage is repaired. CI runs the API tests, the linter and the build on every push to `main` and on pull requests.

### Bugs found and fixed

| Problem | How it was found | Fix |
|---|---|---|
| Two people editing a monitor at the same moment: one got a server error (500) | A test written during the code review | Explicit version check on save, answered with a 409 and a clear message |
| The monitor form would crash when opened over plain http on a network, where `crypto.randomUUID` does not exist | Reading the code again | Simple counter for the row keys |
| The browser test timed out on its first page and left its server running | Running it | Skip proxy detection, use a free port, stop the server when the test exits |
| A development package pulled in a MongoDB driver with a critical advisory | `npm audit` | Upgraded the package |

## Screenshots

| Monitor | Public status page |
|---|---|
| ![Monitor](docs/screenshots/monitor.png) | ![Status page](docs/screenshots/status-page.png) |

| Dark mode | Phone |
|---|---|
| ![Dark mode](docs/screenshots/dashboard-dark.png) | ![Phone](docs/screenshots/dashboard-phone.png) |

More: [monitor form](docs/screenshots/monitor-form.png), [channels](docs/screenshots/channels.png), [maintenance](docs/screenshots/maintenance.png), [status pages](docs/screenshots/status-pages.png), [team](docs/screenshots/team.png)

## AI development experience: Code0

I chose the project and its options, approved the implementation plan, and verified the application locally. Code0 assisted with planning, implementation, debugging, and automated testing.

| # | Task | How Code0 helped | What I verified myself | Outcome |
|---|---|---|---|---|
| 1 | Planning | Created a 14-task implementation plan | Reviewed and approved the project plan | All 14 tasks completed |
| 2 | Outage logic | Implemented the state machine and concurrent failure tests | Ran the local demo and observed DOWN and RECOVERED alerts for the Payments API | One outage and one alert per incident, as reported by Code0's tests |
| 3 | Simultaneous edits | Identified a server error during concurrent monitor updates | Automated concurrency testing was performed by Code0 | Clear conflict message returned (commit a3600e5) |
| 4 | Browser test | Identified the cause of the Chrome test timeout | Ran the demo and verified application functionality locally | All 9 automated test steps passed, as reported by Code0 |

**Where Code0 was wrong:** Code0 initially suspected that simultaneous edits could expose a stored API key. Its automated tests showed that no API key was exposed, but revealed a server error during concurrent updates. This issue was subsequently resolved through appropriate conflict handling.



## Known limitations

- **One location.** Checks run from the server only, so a network problem there looks like an outage of everything.
- **PulseWatch cannot report its own downtime.** Watch it from a second place if that matters.
- **No email.** Alerts go to Slack, Discord or a webhook, and new members get their password from an admin in person.
- **Alerts are sent once.** If Slack is unreachable at that moment, the failure is logged and the message is not repeated.
- **The sign-in token is kept in localStorage.** That is simple, but a script injected into the page could read it. The app sends a strict Content Security Policy to make that harder.
- **The interface polls** every 10 seconds instead of receiving live updates.
- **Uptime days are UTC days.** Only the 30 day chart follows your time zone.
- **Rate limits are kept in memory**, so each server process counts for itself.

With more time, the next steps would be a separate worker process, checks from several regions, and retries for alerts.
