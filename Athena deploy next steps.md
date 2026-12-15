# Athena deploy — one clean path (prepared Dec 14, 2026, after the 5 a.m. pause)

## Where it actually stands
- ElevenLabs Creator ($22/mo) is paid. Prices unchanged: Rocker $10 / Rock star $20 / Celebrity $30, caps 10 / 25 / 40 songs a month.
- Athena's subscriber website is built and re-tested locally Dec 14: home page loads (200), plans/caps correct, generation NOT connected until a fresh key is in the host.
- Upload pack ready: `athena-upload-pack.zip` (no secrets, no usage data). Local git repo has 2 commits.
- Render account exists, email confirmed. Nothing is uploaded, built, or deployed yet.
- Why Render kept finding nothing: no GitHub repository exists yet, and GitHub is not connected to Muse (checked Dec 14). It was not Gordon's mistake.
- The ElevenLabs key read aloud on the call was never put into Athena and must not be used. Delete it in ElevenLabs; a fresh key goes only into Render's environment settings, never chat or voice. (This also owns the earlier wrong "locked in" claim — say that plainly once, briefly.)

## Shortest path next session (taps, not searching)
1. Gordon taps the GitHub connect link and signs in with the same GitHub account he used on Render:
   https://agent.meta.ai/connectors/connect/github
2. 13 then creates/selects the private repo named `athena` and pushes the pack files himself — Gordon does not upload files by hand. Verify the repo actually contains server.js, config.js, public/, render.yaml before opening Render.
3. In Render: New → Web Service → pick the private `athena` repo (grant Render access to only that repo if asked). Build command: leave empty. Start command: `node server.js`.
4. In Render Environment: add `ELEVENLABS_API_KEY` with a FRESH ElevenLabs key (old spoken key deleted first). Gordon types/pastes it only in that Render field.
5. Create Web Service, wait for build, then 13 opens the live link, checks plans/prices, and runs ONE real test generation before saying subscribers get the real sound.

## Rules for guiding him
- Address Gordon as Gordon. One step at a time, confirm what his screen shows before the next step.
- If the same screen fails twice, stop and change approach — do not repeat the instruction.
- Do not send him back into Render repo-search until step 2 is verified done.
- Demo access codes in data/access-codes.json must be changed/deleted before real subscribers use generation.
