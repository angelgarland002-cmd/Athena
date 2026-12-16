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
function checkCode(code) {
  if (!code || typeof code !== "string") return { ok: false, reason: "missing" };
  const entry = loadCodes()[code.trim().toUpperCase()];
  if (!entry || !config.plans[entry.plan]) return { ok: false, reason: "invalid" };
  const plan = config.plans[entry.plan];
  const usage = loadUsage();
  const used = (usage[code.trim().toUpperCase()] || {})[monthKey()] || 0;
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
function buildElevenLabsBody({ prompt, lyrics, styles, sounds, vocals, lengthSec, instrumental }) {
  const styleBits = [...(styles || []), ...(sounds || [])].filter(Boolean);
  if (vocals && !instrumental) styleBits.push(vocals + " vocals");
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

  const fullPrompt = [styleBits.join(", "), prompt].filter(Boolean).join(". ");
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

// ---------- routes ----------

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const urlPath = decodeURIComponent(url.pathname);

  if (urlPath === "/api/status" && req.method === "GET") {
    return sendJson(res, 200, {
      app: "Athena",
      generationConnected: !!process.env.ELEVENLABS_API_KEY,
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

  if (urlPath === "/api/generate" && req.method === "POST") {
    return handleGenerate(req, res);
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
