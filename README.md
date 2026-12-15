# ATHENA — Subscriber Website

**Make Music — The App Where Everyone's a Star.**

This is Athena's own website. Subscribers pick styles and sounds, write their
own lyrics, and generate real AI songs (ElevenLabs Music). The ElevenLabs key
stays hidden on the server — subscribers never see it, so nobody can steal it
and spend your credits.

## What's inside

- **Create** — mix any styles/sounds/vocals, own-lyrics box, generate, play, download
- **Library** — songs saved in the subscriber's browser, downloadable
- **Athena Radio** — plays the subscriber's library back to back
- **Podcast Room** — guest lineup, camera preview, chat preview
- **Studio Room** — studio photo + mixing board preview
- **Subscribe** — Rocker $10 / Rock star $20 / Celebrity $30, linked to the
  live Stripe checkouts

## The two things only the owner can do

1. **ElevenLabs paid plan + API key.** Upgrade at elevenlabs.io (the free plan
   has no API access). Then create an API key in the ElevenLabs dashboard
   (API Keys page). The key goes into the hosting settings as
   `ELEVENLABS_API_KEY` — never typed into chat, never put in the website code.
2. **A hosting account** (steps below). Free to start.

Until the key is added, the site runs fine and Create shows a friendly
"generation is not connected yet" message plus a demo sound.

## Put it online (Render, free tier)

Render is a website host. The free tier works to launch; it sleeps when
nobody's visited for a while, so the first visit after a quiet spell takes
~30 seconds to wake up. A paid tier (~$7/month) removes the sleeping.

1. Go to **render.com** and create a free account.
2. This folder needs to be in a GitHub repo for Render to grab it
   (13 can walk you through this, or deploy it with you).
3. In Render: **New → Web Service**, pick the Athena repo.
4. Settings: Build Command = *(leave empty)*, Start Command = `node server.js`.
5. Under **Environment**, add: `ELEVENLABS_API_KEY` = your ElevenLabs key.
6. Click **Create Web Service**. Render gives you a public link like
   `athena.onrender.com`. That's Athena's home — share that link everywhere.

Railway (railway.app) works the same way: New Project → deploy the repo →
add the `ELEVENLABS_API_KEY` variable. Railway has no true free tier
(small monthly cost), but no sleeping.

> **Important hosting note:** on free hosts, files the server writes
> (song-usage counts) can reset when the site redeploys or restarts.
> That's fine for launch. When Athena grows, move usage + accounts
> to a real database.

## Subscriber access codes (how generation is protected)

Every song costs real ElevenLabs credits (~15¢ per minute of music), so
generation requires a personal access code:

- Codes live in **`data/access-codes.json`**. When someone subscribes,
  add a line with a code you make up and their plan, then send them the code.
- Plans and monthly song limits are in **`config.js`**:
  Rocker 10/month, Rock star 25/month, Celebrity 40/month. Change the
  numbers there anytime.
- Delete a code from the file to cut off access.
- **Change or delete the three DEMO codes before launch.**
- If editing files on the host is awkward, set an `ACCESS_CODES_JSON`
  environment variable with the same JSON instead — it overrides the file.

**Next step after launch:** automatic accounts verified against Stripe, so
codes are issued by themselves when someone pays and shut off when they
cancel. Version 1 is manual on purpose — simple and safe.

## Run it on your own computer (for testing)

```
cd athena-website
npm start
```

Then open http://localhost:3000. No install step needed (zero dependencies).
To test real generation locally:
`ELEVENLABS_API_KEY=your-key npm start` — keep the key out of chat and code.

## Files

```
server.js            the server + ElevenLabs connection (key stays here)
config.js            OWNER SETTINGS: plans, prices, song limits, Stripe links
data/access-codes.json   subscriber codes (owner edits this)
public/index.html    the pages
public/styles.css    the red/black/white look
public/app.js        buttons, player, library, radio
public/assets/       Athena logo + studio photo
Dockerfile           for hosts that use Docker
render.yaml          one-click-ish Render setup
```
