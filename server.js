// ============================================================
// ATHENA — subscriber website server
// Plain Node.js, zero dependencies. Run: npm start
//
// The ElevenLabs API key lives ONLY here on the server, read from
// the ELEVENLABS_API_KEY environment variable. It is never sent
// to the browser.
// ============================================================

const http = require("http");
const fs = require("fs");
const path = require("path");
const config = require("./config");

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const CODES_FILE = path.join(__dirname, "data", "access-codes.json");
const USAGE_FILE = path.join(__dirname, "data", "usage.json");
const ELEVENLABS_URL = "https://api.elevenlabs.io/v1/music";

// ---------- access codes & usage ----------

function loadCodes() {
  // Optional override for hosts where editing files is awkward:
  // set ACCESS_CODES_JSON to the same JSON shape as the file.
  if (process.env.ACCESS_CODES_JSON) {
    try {
      return JSON.parse(process.env.ACCESS_CODES_JSON).codes || {};
    } catch (e) {
      console.error("ACCESS_CODES_JSON is not valid JSON:", e.message);
    }
  }
  try {
    return JSON.parse(fs.readFileSync(CODES_FILE, "utf8")).codes || {};
  } catch (e) {
    console.error("Could not read access codes:", e.message);
    return {};
  }
}

function loadUsage() {
  try {
    return JSON.parse(fs.readFileSync(USAGE_FILE, "utf8"));
  } catch (e) {
    return {};
  }
}

function saveUsage(usage) {
  try {
    fs.mkdirSync(path.dirname(USAGE_FILE), { recursive: true });
    fs.writeFileSync(USAGE_FILE, JSON.stringify(usage, null, 2));
  } catch (e) {
    console.error("Could not save usage:", e.message);
  }
}

function monthKey() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
}

// Returns { ok, plan, planKey, used, limit, remaining } or { ok:false, ... }
function normalizeCode(code) {
  return String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function checkCode(code) {
  if (!code || typeof code !== "string") return { ok: false, reason: "missing" };
  const wanted = normalizeCode(code);
  const allCodes = { ...loadCodes(), ...issuedCodes };
  const canonical = Object.keys(allCodes).find((key) => normalizeCode(key) === wanted);
  const entry = canonical ? allCodes[canonical] : null;
  if (!entry || !config.plans[entry.plan]) return { ok: false, reason: "invalid" };
  const plan = config.plans[entry.plan];
  const usage = loadUsage();
  const used = (usage[canonical] || {})[monthKey()] || 0;
  return {
    ok: true,
    planKey: entry.plan,
    plan,
    name: entry.name || "",
    used,
    limit: plan.songsPerMonth,
    remaining: Math.max(0, plan.songsPerMonth - used),
  };
}

function recordUse(code) {
  const key = code.trim().toUpperCase();
  const usage = loadUsage();
  if (!usage[key]) usage[key] = {};
  usage[key][monthKey()] = (usage[key][monthKey()] || 0) + 1;
  saveUsage(usage);
}

// ---------- helpers ----------

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 200000) reject(new Error("Request too large"));
    });
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
  ".json": "application/json",
};

function serveStatic(req, res, urlPath) {
  let filePath = path.join(PUBLIC_DIR, urlPath === "/" ? "index.html" : urlPath);
  // Block path traversal outside public/
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  fs.readFile(filePath, (err, content) => {
    if (err) {
      // Single-page app: unknown paths get the homepage.
      return fs.readFile(path.join(PUBLIC_DIR, "index.html"), (err2, index) => {
        if (err2) {
          res.writeHead(404);
          return res.end("Not found");
        }
        res.writeHead(200, { "Content-Type": MIME[".html"] });
        res.end(index);
      });
    }
    res.writeHead(200, { "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream" });
    res.end(content);
  });
}

// ---------- ElevenLabs ----------

// Build the ElevenLabs request. With subscriber lyrics we use a
// composition plan (the documented way to control exact lyrics);
// without lyrics, a plain prompt.
const SONG_LANGUAGES = new Set([
  "English", "Spanish", "German", "French", "Portuguese", "Italian",
  "Chinese", "Japanese", "Korean", "Hindi", "Arabic", "Russian",
  "Dutch", "Polish", "Turkish", "Vietnamese", "Tagalog", "Ukrainian",
]);
function buildElevenLabsBody({ prompt, lyrics, styles, sounds, vocals, language, lengthSec, instrumental }) {
  const styleBits = [...(styles || []), ...(sounds || [])].filter(Boolean);
  if (vocals && !instrumental) styleBits.push(vocals + " vocals");
  // Language picker (Gordon, Dec 21): subscribers can sing in their
  // own language. Whitelist only — never pass free text through.
  // English is the default and changes nothing; any other language
  // is added as a singing instruction for both prompt mode and
  // own-lyrics mode, without altering the subscriber's lyrics.
  const songLanguage = SONG_LANGUAGES.has(language) ? language : "English";
  const languageInstruction =
    songLanguage !== "English" && !instrumental
      ? `Sing the entire song in ${songLanguage}. All sung lyrics must be in ${songLanguage}.`
      : "";
  if (languageInstruction) {
    styleBits.push(`sung in ${songLanguage}`, `${songLanguage} lyrics`);
  }
  const lengthMs = Math.min(Math.max(lengthSec || 60, 10), config.maxSongSeconds) * 1000;

  const cleanLyrics = (lyrics || "").trim();
  if (cleanLyrics && !instrumental) {
    // Split lyrics into sections on blank lines (max 30 chunks,
    // each chunk 3s–120s per ElevenLabs rules).
    let sections = cleanLyrics.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
    if (sections.length === 0) sections = [cleanLyrics];
    if (sections.length > 30) sections = sections.slice(0, 30);
    // ElevenLabs expects each chunk to start with a section label
    // like [Verse 1], at most 30 lines of 200 characters. Plain
    // subscriber lyrics often have no label, so add one.
    const labeled = sections.map((text, i) => {
      const lines = text.split("\n").map((l) => l.trim()).filter(Boolean)
        .slice(0, 29).map((l) => l.slice(0, 200));
      if (!/^\[[^\]]+\]/.test(lines[0] || "")) lines.unshift(`[Verse ${i + 1}]`);
      return lines.join("\n").slice(0, 6000);
    });
    // One short section asked to fill 3 minutes would exceed the
    // 120s-per-chunk cap; repeat it as a chorus chunk instead of
    // silently shortening the song.
    while (labeled.length < 30 && lengthMs / labeled.length > 120000) {
      labeled.push(labeled[labeled.length - 1].replace(/^\[[^\]]+\]/, "[Chorus]"));
    }
    const perChunk = Math.max(3000, Math.min(120000, Math.round(lengthMs / labeled.length)));
    const chunks = labeled.map((text) => ({
      text,
      duration_ms: perChunk,
      positive_styles: styleBits.slice(0, 50),
      negative_styles: [],
      context_adherence: "high",
    }));
    return { composition_plan: { chunks }, model_id: config.elevenLabsModel };
  }

  const fullPrompt = [styleBits.join(", "), prompt, languageInstruction].filter(Boolean).join(". ");
  return {
    prompt: fullPrompt || "A great original song",
    music_length_ms: lengthMs,
    model_id: config.elevenLabsModel,
    force_instrumental: !!instrumental,
  };
}

async function handleGenerate(req, res) {
  let body;
  try {
    body = await readBody(req);
  } catch (e) {
    return sendJson(res, 400, { error: "bad_request", message: "Something was wrong with that request. Try again." });
  }

  // 1) Is generation connected at all?
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    return sendJson(res, 503, {
      error: "not_connected",
      message: "Song generation is not connected yet. The owner still needs to add the ElevenLabs key — check back soon!",
    });
  }

  // 2) Subscriber access code + monthly limit (protects credits).
  const check = checkCode(body.code);
  if (!check.ok) {
    return sendJson(res, 401, {
      error: "bad_code",
      message: "That access code doesn't look right. Subscribers get a code after joining — check the Subscribe page, or double-check your code.",
    });
  }
  if (check.remaining <= 0) {
    return sendJson(res, 429, {
      error: "limit_reached",
      message: `You've used all ${check.limit} songs on your ${check.plan.name} plan this month. They refill next month — or upgrade for more.`,
    });
  }

  // 3) Call ElevenLabs server-side. The key never leaves this server.
  const elevenBody = buildElevenLabsBody(body);
  let upstream;
  try {
    upstream = await fetch(ELEVENLABS_URL + "?output_format=mp3_44100_128", {
      method: "POST",
      headers: { "xi-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify(elevenBody),
      signal: AbortSignal.timeout(180000), // songs can take a while; give up after 3 min
    });
  } catch (e) {
    console.error("ElevenLabs network error:", e.message);
    return sendJson(res, 502, { error: "upstream", message: "The music service couldn't be reached. Try again in a minute." });
  }

  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => "");
    console.error("ElevenLabs error", upstream.status, detail.slice(0, 500));
    const friendly =
      upstream.status === 401
        ? "The music service rejected the owner's key. The owner needs to check the ElevenLabs account."
        : upstream.status === 429
          ? "The music service is busy or out of credits right now. Try again later."
          : "The music service couldn't make that song. Try different words or a shorter length.";
    return sendJson(res, 502, { error: "upstream", message: friendly });
  }

  const audio = Buffer.from(await upstream.arrayBuffer());
  recordUse(body.code);
  const after = checkCode(body.code);
  res.writeHead(200, {
    "Content-Type": "audio/mpeg",
    "Content-Length": audio.length,
    "X-Athena-Plan": check.plan.name,
    "X-Athena-Remaining": String(after.remaining),
  });
  res.end(audio);
}



// ---------- automatic subscriber access (Stripe email claim) ----------
// After paying through a Stripe Payment Link, a subscriber enters
// the email they paid with. The server asks Stripe (read-only,
// STRIPE_SECRET_KEY from the host environment — never in chat or
// the browser) whether that email has an active subscription, and
// if so issues a personal access code for the right plan. No key
// yet = friendly "being switched on" message; site keeps working
// with manual codes.
const crypto = require("crypto");
const ISSUED_FILE = path.join(__dirname, "data", "issued-codes.json");
let issuedCodes = {};
try { issuedCodes = JSON.parse(fs.readFileSync(ISSUED_FILE, "utf8")); } catch (e) { /* first run / ephemeral host */ }
function saveIssued() {
  try {
    fs.mkdirSync(path.dirname(ISSUED_FILE), { recursive: true });
    fs.writeFileSync(ISSUED_FILE, JSON.stringify(issuedCodes, null, 2));
  } catch (e) { console.error("Could not save issued codes:", e.message); }
}
function personalCode(email, planKey) {
  const salt = process.env.ACCESS_CODE_SECRET || process.env.ELEVENLABS_API_KEY || process.env.STRIPE_SECRET_KEY || "athena";
  const digest = crypto.createHmac("sha256", salt).update(email.toLowerCase() + "|" + planKey).digest();
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 8; i++) suffix += alphabet[digest[i] % alphabet.length];
  return "ATHENA-" + suffix;
}
function stripeKey() {
  const value = String(process.env.STRIPE_SECRET_KEY || "");
  const match = value.match(/(?:rk|sk)_(?:live|test)_[A-Za-z0-9]+/);
  return match ? match[0] : value.trim().replace(/^["']|["']$/g, "");
}
function stripeKeyShape() {
  const key = stripeKey();
  if (!key) return "missing";
  if (/^rk_live_/.test(key)) return "live_restricted";
  if (/^sk_live_/.test(key)) return "live_secret";
  if (/^(rk|sk)_test_/.test(key)) return "test_key";
  if (/^pk_/.test(key)) return "publishable_not_secret";
  return "unrecognized_format";
}
async function stripeGet(pathname, params) {
  const qs = new URLSearchParams(params || {}).toString();
  const res = await fetch("https://api.stripe.com" + pathname + (qs ? "?" + qs : ""), {
    headers: { Authorization: "Bearer " + stripeKey() },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error("Stripe " + res.status);
  return res.json();
}
function planFromSubscription(sub) {
  const item = sub && sub.items && sub.items.data && sub.items.data[0];
  const price = item && item.price;
  if (!price) return null;
  const byAmount = { 1000: "rocker", 2000: "rockstar", 3000: "celebrity" };
  if (byAmount[price.unit_amount]) return byAmount[price.unit_amount];
  const label = ((price.nickname || "") + " " + ((price.product && price.product.name) || "")).toLowerCase();
  if (label.includes("celebrity")) return "celebrity";
  if (label.includes("rock star") || label.includes("rockstar")) return "rockstar";
  if (label.includes("rocker")) return "rocker";
  return null;
}
const claimAttempts = new Map(); // simple abuse brake
async function handleClaim(req, res) {
  let body;
  try { body = await readBody(req); } catch (e) {
    return sendJson(res, 400, { error: "bad_request", message: "Something was wrong with that request. Try again." });
  }
  const email = String(body.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return sendJson(res, 400, { error: "bad_email", message: "That email doesn't look right. Enter the email you used at checkout." });
  }
  if (!stripeKey()) {
    return sendJson(res, 503, { error: "not_connected", message: "Automatic access is being switched on right now. If you already have an access code, use that — or contact us and we'll get you in." });
  }
  const brakeKey = email + "|" + (req.socket.remoteAddress || "");
  const now = Date.now();
  const recent = (claimAttempts.get(brakeKey) || []).filter((t) => now - t < 3600000);
  if (recent.length >= 10) return sendJson(res, 429, { error: "too_many", message: "Too many tries. Wait a bit and try again." });
  recent.push(now); claimAttempts.set(brakeKey, recent);
  try {
    const customers = await stripeGet("/v1/customers", { email, limit: 10 });
    const rank = { rocker: 1, rockstar: 2, celebrity: 3 };
    let best = null;
    for (const customer of customers.data || []) {
      const subs = await stripeGet("/v1/subscriptions", { customer: customer.id, status: "all", limit: 20, "expand[]": "data.items.data.price.product" });
      for (const sub of subs.data || []) {
        if (sub.status !== "active" && sub.status !== "trialing") continue;
        const planKey = planFromSubscription(sub);
        if (planKey && (!best || rank[planKey] > rank[best])) best = planKey;
      }
    }
    if (!best) {
      return sendJson(res, 404, { error: "no_subscription", message: "No active Athena subscription found for that email. Check it's the exact email you used at checkout — or pick a plan on the Subscribe page." });
    }
    const code = personalCode(email, best);
    issuedCodes[code] = { plan: best, name: email, email, issuedAt: new Date().toISOString() };
    saveIssued();
    const check = checkCode(code);
    return sendJson(res, 200, { ok: true, code, plan: config.plans[best].name, remaining: check.remaining, limit: check.limit,
      message: "You're in! Your " + config.plans[best].name + " access is unlocked — " + check.remaining + " of " + check.limit + " songs left this month." });
  } catch (e) {
    console.error("Stripe claim error:", e.message);
    return sendJson(res, 502, { error: "upstream", message: "We couldn't check your subscription just now. Try again in a minute." });
  }
}

// ---------- Athena Radio (owner-curated shared station) ----------
// The owners choose what plays. Everyone who tunes in hears the
// same station playlist. Subscriber submissions are recorded for
// owner review and NEVER auto-play; a song goes on air only when
// the owners add it to this playlist.
const RADIO_PLAYLIST = [
  {
    title: "13's Riding Through the Dark",
    artist: "Athena",
    src: "/radio/13-riding-through-the-dark.mp3",
  },
];
const RADIO_SUBMISSIONS_FILE = path.join(__dirname, "data", "radio-submissions.json");
let radioSubmissions = [];
try {
  radioSubmissions = JSON.parse(fs.readFileSync(RADIO_SUBMISSIONS_FILE, "utf8"));
} catch (e) { /* first run / ephemeral host: start empty */ }

function serveRadioTrack(req, res, urlPath) {
  // Tracks are stored base64-encoded (.mp3.b64.txt) so they can be
  // committed as text; decode and serve as audio.
  const name = path.basename(urlPath);
  if (!/^[\w\- ]+\.mp3$/.test(name)) { res.writeHead(404); return res.end("Not found"); }
  const file = path.join(PUBLIC_DIR, "radio", name + ".b64.txt");
  fs.readFile(file, "utf8", (err, b64) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    const audio = Buffer.from(b64.replace(/\s/g, ""), "base64");
    res.writeHead(200, { "Content-Type": "audio/mpeg", "Content-Length": audio.length, "Cache-Control": "public, max-age=86400" });
    res.end(audio);
  });
}


// ---------- Athena's Community + feedback (best-effort storage) ----------
// Simple message board + feedback box. Stored in a local JSON file
// on a best-effort basis: on Render's free tier the file can reset
// on redeploy/restart, so treat these as a live board, not an archive.
const COMMUNITY_FILE = path.join(__dirname, "data", "community.json");
let communityData = { messages: [], feedback: [] };
try {
  communityData = JSON.parse(fs.readFileSync(COMMUNITY_FILE, "utf8"));
} catch (e) { /* first run / ephemeral host */ }
function saveCommunity() {
  try {
    fs.mkdirSync(path.dirname(COMMUNITY_FILE), { recursive: true });
    fs.writeFileSync(COMMUNITY_FILE, JSON.stringify(communityData, null, 2));
  } catch (e) { console.error("Could not save community data:", e.message); }
}

// ---------- routes ----------

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const urlPath = decodeURIComponent(url.pathname);

  if (urlPath === "/api/status" && req.method === "GET") {
    return sendJson(res, 200, {
      app: "Athena",
      generationConnected: !!process.env.ELEVENLABS_API_KEY,
      automaticAccess: !!stripeKey(),
      stripeKeyShape: stripeKeyShape(),
      plans: Object.entries(config.plans).map(([key, p]) => ({
        key,
        name: p.name,
        price: p.price,
        songsPerMonth: p.songsPerMonth,
        stripeLink: p.stripeLink,
        perks: p.perks,
      })),
    });
  }

  if (urlPath === "/api/usage" && req.method === "GET") {
    const check = checkCode(url.searchParams.get("code") || "");
    if (!check.ok) {
      return sendJson(res, 401, { error: "bad_code", message: "That access code doesn't look right." });
    }
    return sendJson(res, 200, {
      plan: check.plan.name,
      name: check.name,
      used: check.used,
      limit: check.limit,
      remaining: check.remaining,
    });
  }

  if (urlPath === "/api/claim" && req.method === "POST") {
    return handleClaim(req, res);
  }

  if (urlPath === "/api/generate" && req.method === "POST") {
    return handleGenerate(req, res);
  }


  if (urlPath === "/api/radio" && req.method === "GET") {
    return sendJson(res, 200, { station: "Athena Radio", tracks: RADIO_PLAYLIST });
  }

  if (urlPath === "/api/radio/submit" && req.method === "POST") {
    let body;
    try { body = await readBody(req); } catch (e) {
      return sendJson(res, 400, { error: "bad_request", message: "Something was wrong with that request. Try again." });
    }
    const check = checkCode(body.code);
    if (!check.ok) {
      return sendJson(res, 401, { error: "bad_code", message: "That access code doesn't look right. Subscribers can submit songs for radio consideration." });
    }
    const title = String(body.title || "").trim().slice(0, 120);
    if (!title) return sendJson(res, 400, { error: "bad_request", message: "Give your song a title first." });
    const entry = { title, artist: String(body.artist || "").trim().slice(0, 80), plan: check.plan.name, submittedAt: new Date().toISOString() };
    radioSubmissions.push(entry);
    try {
      fs.mkdirSync(path.dirname(RADIO_SUBMISSIONS_FILE), { recursive: true });
      fs.writeFileSync(RADIO_SUBMISSIONS_FILE, JSON.stringify(radioSubmissions, null, 2));
    } catch (e) { console.error("Could not save radio submission:", e.message); }
    return sendJson(res, 200, { ok: true, message: "Submitted for radio consideration. The Athena owners pick what plays on the station — if yours is chosen, it'll be added to the playlist." });
  }

  if (urlPath.startsWith("/radio/") && urlPath.endsWith(".mp3") && req.method === "GET") {
    return serveRadioTrack(req, res, urlPath);
  }


  if (urlPath === "/api/community" && req.method === "GET") {
    return sendJson(res, 200, { messages: communityData.messages.slice(-100) });
  }

  if (urlPath === "/api/community" && req.method === "POST") {
    let body;
    try { body = await readBody(req); } catch (e) {
      return sendJson(res, 400, { error: "bad_request", message: "Something was wrong with that request. Try again." });
    }
    const message = String(body.message || "").trim().slice(0, 500);
    if (!message) return sendJson(res, 400, { error: "bad_request", message: "Write a message first." });
    const entry = { name: String(body.name || "Athena fan").trim().slice(0, 40) || "Athena fan", message, at: new Date().toISOString() };
    communityData.messages.push(entry);
    if (communityData.messages.length > 500) communityData.messages = communityData.messages.slice(-500);
    saveCommunity();
    return sendJson(res, 200, { ok: true, entry });
  }

  if (urlPath === "/api/feedback" && req.method === "POST") {
    let body;
    try { body = await readBody(req); } catch (e) {
      return sendJson(res, 400, { error: "bad_request", message: "Something was wrong with that request. Try again." });
    }
    const message = String(body.message || "").trim().slice(0, 1000);
    if (!message) return sendJson(res, 400, { error: "bad_request", message: "Tell us what's not working first." });
    communityData.feedback.push({ name: String(body.name || "").trim().slice(0, 40), message, at: new Date().toISOString() });
    saveCommunity();
    return sendJson(res, 200, { ok: true, message: "Thank you! We got it and we'll get it working properly soon." });
  }

  if (urlPath.startsWith("/api/")) {
    return sendJson(res, 404, { error: "not_found", message: "Unknown API route." });
  }

  serveStatic(req, res, urlPath);
});

server.listen(PORT, () => {
  console.log(`Athena is running at http://localhost:${PORT}`);
  console.log(
    process.env.ELEVENLABS_API_KEY
      ? "ElevenLabs generation: CONNECTED"
      : "ElevenLabs generation: not connected (set ELEVENLABS_API_KEY)"
  );
});
