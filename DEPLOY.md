# Putting Yassu Panju online (free, on Render)

Render runs the Node server for free and gives you a link like
`https://yassu-panju.onrender.com` that works on any phone, on any network.
It takes about 10 minutes the first time.

## 1. Put the code on GitHub (from Cursor)

1. Open the **Yassu Panju** folder in Cursor.
2. Click the **Source Control** icon on the left (the branch symbol).
3. Click **Initialize Repository**, type a message like `Yassu Panju game`, and click **Commit**.
4. Click **Publish Branch**. Choose **Publish to GitHub private repository** (or public, if your teacher wants to see it).
   Sign in to GitHub if it asks.

`node_modules` is not uploaded (it's in `.gitignore`). Render installs it itself.

## 2. Create the Render service

1. Go to https://render.com and **sign up with GitHub** (free, no card needed for the free plan).
2. Click **New +** → **Blueprint**.
3. Pick your `yassu-panju` repository (click **Configure account** first if it isn't listed, and give Render access to it).
4. Render finds `render.yaml` and shows one web service called **yassu-panju** on the **Free** plan. Click **Apply** / **Deploy Blueprint**.
5. Wait for the log to say **Your service is live**. Your link is at the top of the service page.

**If Blueprint isn't offered:** use **New +** → **Web Service** instead, pick the repo, and set:

| Setting | Value |
|---|---|
| Runtime / Language | Node |
| Build command | `npm install` |
| Start command | `npm start` |
| Instance type | Free |
| Health check path | `/api/health` |

## 3. Play

Open the link on your laptop, create a room, and send the invite link to friends.
Every time you push a change from Cursor, Render redeploys on its own.

## Good to know before the demo

- **Cold start:** free services fall asleep after about 15 minutes with no visitors.
  The first visit after that takes up to a minute while it wakes up (the jalebi
  will keep rolling). **Open the link a couple of minutes before you present.**
- **Rooms live in memory.** A redeploy or a restart clears all rooms, which is fine for this project (no database is in scope).
- **One server only.** Don't scale it to more than one instance: rooms are stored in that one server's memory.
- **Backup plan:** if the venue Wi-Fi blocks it, run `npm start` on your laptop and connect phones to your laptop's hotspot using the `Network:` address it prints.

## Checking it works

- `https://<your-link>/api/health` should show `{"ok":true,"rooms":0}`.
- Run `npm test` locally before pushing: all tests should pass.
