# Deploying Chestnut's sync API

The API runs on Railway as project `chestnut`, environment `production`. Its one service (`api`), the volume
that holds the SQLite database, and the variables are declared in `.railway/railway.ts` (Railway
Infrastructure as Code). Everything about the deploy lives either there or in this file.

## What runs

- **Service `api`.** Built from `server/Dockerfile` (`rootDirectory: "server"`) off the `main` branch of
  `sampocs/chestnet-v2`. Every push to `main` redeploys it. There are deliberately no watch patterns: with them,
  Railway skipped PR merge commits, so merged server changes never shipped. It has a single replica, because
  SQLite is a local file. Railway waits for `/health` before a deploy goes live.
- **Volume `api-data`,** mounted at `/data`. The database is `/data/chestnut.db` (the `DATABASE_PATH`
  variable, which the Dockerfile also defaults to). The volume is billed on bytes used, so a few MB of
  purchases cost about a cent a month. A redeploy has a few seconds of downtime, because a volume can't be
  mounted by two deployments at once. The app queues changes and retries, so nobody notices.
- **Variables:** `DATABASE_PATH`, `APPLE_BUNDLE_ID=com.pochyly.chestnut` (the audience checked on Apple
  identity tokens) and `PORT=8000`.
  - `ALLOW_DEV_LOGIN` is deliberately absent. Without it, `/auth/dev` doesn't exist in production.
  - There are no secrets: Apple's signing keys are public and fetched at runtime.

## How a change ships

- **Server code:** merge to `main`. Railway builds `server/Dockerfile` and deploys it once `/health` answers.
  Migrations in `server/chestnut_api/migrations/` run at startup.
- **Infrastructure:** edit `.railway/railway.ts`, run `railway config plan` to see the diff against Railway, then
  `railway config apply`.
  - Railway doesn't read `.railway/` during deploys, so an edit does nothing until it's applied.
  - Run `npm install` at the repo root first, so the CLI can load the `railway` SDK (a dev dependency).
  - Link the checkout once with `railway link --project chestnut --environment production`.
- **A deploy before the code is on `main`,** e.g. to try a branch: from the repo root,
  `railway up --service api --detach`. It uploads the working tree; the service's `rootDirectory` still points the
  build at `server/`. The next push to `main` replaces it.
- **The app's server address** is `extra.apiUrl` in `app.json`. Debug builds can override it with
  `EXPO_PUBLIC_API_URL` (e.g. `http://localhost:8000` with `make server-dev`; see `maestro/README.md`).
- **Release order: server first, then the phone build.** An app build that expects an endpoint the server doesn't
  have yet only fails to sync. It keeps queueing and catches up after the deploy.

## Not in code

- **Railway's GitHub app access.** Pushes only reach Railway if its GitHub app can see `sampocs/chestnet-v2`
  (GitHub → Settings → Applications → Railway → Configure → Repository access). Without it, deploys only start
  by hand and pushes to `main` silently do nothing. After granting access, reconnect the service's source
  (service `api` → Settings → Source, or `connect-service-source` via the Railway MCP) so the push trigger registers.

- **The public domain.** Railway's generated `*.up.railway.app` domains can't be declared in
  `.railway/railway.ts`. It was created once with `railway domain --service api` (targeting port 8000), and its URL
  is what `app.json` `extra.apiUrl` holds. If the domain is ever regenerated, update `app.json` and ship a new app
  build.

## Looking at the data

The image includes the `sqlite3` CLI:

```
railway ssh --service api -- sqlite3 /data/chestnut.db ".tables"
railway ssh --service api -- sqlite3 -header -column /data/chestnut.db \
  "select bucket, name, amount, date from purchases where deleted = 0 order by date desc limit 20"
```

To pull a copy to the Mac and open it in any SQLite viewer:

```
railway ssh --service api -- sqlite3 /data/chestnut.db ".backup /data/snapshot.db"
railway volume files   # or `railway volume browse`, to download /data/snapshot.db
```

## Backups

Railway can back up and restore the `api` service's volume (manual or scheduled) from the service's Backups tab.
At this size a daily backup costs pennies.

## Cost

About $0.50–1.50 a month on top of the Hobby plan's included usage: almost all of it is the API container's memory.
The volume adds cents.
