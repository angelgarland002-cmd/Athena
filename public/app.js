// ATHENA front-end. No secrets here — generation happens on the server.

const STYLES = [
  "Rock", "Hard Rock", "Metal", "Death Metal", "Punk", "Country",
  "Dark Outlaw Country", "Dark Outlaw Country Rap", "Bluegrass",
  "R&B", "Soul", "Jazz", "Blues", "Hip Hop", "Rap", "Trap",
  "Pop", "Reggae", "Dancehall", "Latin", "Reggaeton", "House",
  "EDM", "Electric Villain", "Folk", "Gospel", "Classical", "Opera", "Lo-Fi", "Funk",
];
const SOUNDS = [
  "Electric Guitar", "Acoustic Guitar", "Slide Guitar", "Bass Guitar",
  "Heavy 808 Bass", "Powerful Drums", "Boom Bap Drums", "Trap Hats",
  "Piano", "Organ", "Strings", "Horns", "Banjo", "Fiddle", "Synth", "Choir",
];

const $ = (id) => document.getElementById(id);

// ---------- tabs ----------
document.querySelectorAll("#tabs button").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    btn.classList.add("active");
    $("view-" + btn.dataset.view).classList.add("active");
    if (btn.dataset.view === "library") renderLibrary();
    if (btn.dataset.view === "studio" && typeof refreshStudioSongs === "function") refreshStudioSongs();
  });
});

// ---------- chips ----------
function makeChips(containerId, items) {
  const box = $(containerId);
  items.forEach((item) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    chip.textContent = item;
    chip.addEventListener("click", () => chip.classList.toggle("on"));
    box.appendChild(chip);
  });
}
makeChips("style-chips", STYLES);
makeChips("sound-chips", SOUNDS);
const picked = (containerId) =>
  [...$(containerId).querySelectorAll(".chip.on")].map((c) => c.textContent);

// ---------- status / plans ----------
let generationConnected = false;
fetch("/api/status")
  .then((r) => r.json())
  .then((data) => {
    generationConnected = data.generationConnected;
    if (generationConnected) {
      // Real generation is on: hide the speaker-test demo sound so
      // nobody mistakes its simple tone for an Athena song.
      $("demo-sound").classList.add("hidden");
      const hint = $("demo-hint"); if (hint) hint.classList.add("hidden");
    }
    if (!generationConnected) {
      const banner = $("gen-banner");
      banner.textContent =
        "🎵 Song generation is not connected yet — the owner is finishing setup. You can still look around, hear the demo sound, and subscribe so you're ready on day one.";
      banner.classList.remove("hidden");
    }
    $("plan-cards").innerHTML = data.plans
      .map(
        (p) => `<div class="card">
          <h3>${p.name}</h3>
          <p class="price">${p.price}</p>
          <ul>${p.perks.map((perk) => `<li>${perk}</li>`).join("")}</ul>
          <a class="btn primary" href="${p.stripeLink}" target="_blank" rel="noopener">Subscribe — ${p.name}</a>
        </div>`
      )
      .join("");
  })
  .catch(() => {});

// ---------- access code ----------
const codeInput = $("access-code");
codeInput.value = localStorage.getItem("athena-code") || "";
codeInput.addEventListener("change", () =>
  localStorage.setItem("athena-code", codeInput.value.trim())
);

$("check-code").addEventListener("click", async () => {
  const code = codeInput.value.trim();
  localStorage.setItem("athena-code", code);
  const out = $("code-status");
  if (!code) { out.textContent = "Type your access code first."; return; }
  try {
    const res = await fetch("/api/usage?code=" + encodeURIComponent(code));
    const data = await res.json();
    out.textContent = res.ok
      ? `${data.name ? data.name + " — " : ""}${data.plan} plan: ${data.remaining} of ${data.limit} songs left this month.`
      : data.message;
  } catch (e) {
    out.textContent = "Couldn't check right now. Try again.";
  }
});


// ---------- automatic access: claim by checkout email ----------
document.querySelectorAll(".claim-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const box = btn.closest(".claim-box");
    const email = box.querySelector(".claim-email").value.trim();
    const out = box.querySelector(".claim-status");
    if (!email) { out.textContent = "Enter the email you paid with first."; return; }
    btn.disabled = true;
    out.textContent = "Checking your subscription...";
    try {
      const res = await fetch("/api/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.code) {
        codeInput.value = data.code;
        localStorage.setItem("athena-code", data.code);
        $("code-status").textContent = data.message;
        out.textContent = "✅ " + data.message + " Your code is saved on this device — head to Create and make your song!";
      } else {
        out.textContent = "⚠️ " + (data.message || "Couldn't check right now. Try again.");
      }
    } catch (e) {
      out.textContent = "⚠️ Couldn't reach Athena. Check your connection and try again.";
    } finally { btn.disabled = false; }
  });
});

// ---------- generate ----------
let currentSong = null; // { title, blob, url }

$("generate").addEventListener("click", async () => {
  const btn = $("generate");
  const status = $("gen-status");
  const code = codeInput.value.trim();
  localStorage.setItem("athena-code", code);
  btn.disabled = true;
  status.textContent = "🎧 Athena is making your song... this can take a minute. Don't close the page.";
  try {
    const res = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        prompt: $("prompt").value.trim(),
        lyrics: $("lyrics").value.trim(),
        styles: picked("style-chips"),
        sounds: picked("sound-chips"),
        vocals: $("vocals").value,
        language: $("language").value,
        lengthSec: parseInt($("length").value, 10),
        instrumental: $("instrumental").checked,
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      status.textContent = "⚠️ " + (data.message || "Something went wrong. Try again.");
      return;
    }
    const blob = await res.blob();
    const title = $("song-title").value.trim() || "My Athena Song";
    if (currentSong) URL.revokeObjectURL(currentSong.url);
    currentSong = { title, blob, url: URL.createObjectURL(blob) };
    $("now-title").textContent = "🎵 " + title;
    $("player").src = currentSong.url;
    $("player-box").classList.remove("hidden");
    const remaining = res.headers.get("X-Athena-Remaining");
    status.textContent =
      "✅ Your song is ready! Hit play." +
      (remaining !== null ? ` You have ${remaining} songs left this month.` : "");
    $("player").play().catch(() => {});
  } catch (e) {
    status.textContent = "⚠️ Couldn't reach Athena. Check your connection and try again.";
  } finally {
    btn.disabled = false;
  }
});

$("download").addEventListener("click", () => {
  if (!currentSong) return;
  const a = document.createElement("a");
  a.href = currentSong.url;
  a.download = currentSong.title.replace(/[^\w\- ]/g, "") + ".mp3";
  a.click();
});

// ---------- library (localStorage) ----------
const LIB_KEY = "athena-library";
const loadLibrary = () => {
  try { return JSON.parse(localStorage.getItem(LIB_KEY)) || []; } catch (e) { return []; }
};
const saveLibrary = (songs) => localStorage.setItem(LIB_KEY, JSON.stringify(songs));

$("save-library").addEventListener("click", () => {
  if (!currentSong) return;
  const reader = new FileReader();
  reader.onload = () => {
    const songs = loadLibrary();
    songs.unshift({ title: currentSong.title, dataUrl: reader.result, date: new Date().toLocaleDateString() });
    try {
      saveLibrary(songs);
      $("gen-status").textContent = "💾 Saved to your Library. Find it in the Library tab and on Athena Radio.";
    } catch (e) {
      $("gen-status").textContent = "⚠️ Your Library is full in this browser. Download this song instead so you don't lose it.";
    }
  };
  reader.readAsDataURL(currentSong.blob);
});

function renderLibrary() {
  const songs = loadLibrary();
  const box = $("library-list");
  if (songs.length === 0) {
    box.innerHTML = "<p class='hint'>No songs yet. Make one in Create and save it here.</p>";
    return;
  }
  box.innerHTML = "";
  songs.forEach((song, i) => {
    const div = document.createElement("div");
    div.className = "library-item";
    div.innerHTML = `<h4>🎵 ${song.title}</h4><p class="hint">${song.date || ""}</p>
      <audio controls src="${song.dataUrl}"></audio>
      <div class="row">
        <a class="btn secondary" href="${song.dataUrl}" download="${song.title.replace(/[^\w\- ]/g, "")}.mp3">⬇ Download</a>
        <button class="btn secondary" data-submit-radio="${i}">📻 Submit for radio</button>
        <button class="btn secondary" data-del="${i}">Delete</button>
      </div>`;
    box.appendChild(div);
  });
  box.querySelectorAll("[data-submit-radio]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const song = loadLibrary()[parseInt(btn.dataset.submitRadio, 10)];
      if (song) submitForRadio(song.title, btn);
    })
  );
  box.querySelectorAll("[data-del]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const songs2 = loadLibrary();
      songs2.splice(parseInt(btn.dataset.del, 10), 1);
      saveLibrary(songs2);
      renderLibrary();
    })
  );
}

// ---------- radio (shared owner-curated station) ----------
let radioTracks = [];
let radioIndex = 0;
fetch("/api/radio")
  .then((r) => r.json())
  .then((data) => {
    radioTracks = data.tracks || [];
    $("radio-playlist").innerHTML = radioTracks.length
      ? radioTracks.map((t, i) => `<div class="library-item"><h4>📻 ${t.title}</h4><p class="hint">${t.artist || "Athena"}</p><button class="btn secondary" data-radio="${i}">▶ Play</button></div>`).join("")
      : "<p class='hint'>The station playlist is being put together — check back soon.</p>";
    $("radio-playlist").querySelectorAll("[data-radio]").forEach((btn) =>
      btn.addEventListener("click", () => radioPlay(parseInt(btn.dataset.radio, 10)))
    );
  })
  .catch(() => { $("radio-now").textContent = "Couldn't reach the station right now. Try again in a minute."; });

function radioPlay(index) {
  if (radioTracks.length === 0) {
    $("radio-now").textContent = "The station playlist is being put together — check back soon.";
    return;
  }
  radioIndex = ((index % radioTracks.length) + radioTracks.length) % radioTracks.length;
  const track = radioTracks[radioIndex];
  $("radio-now").textContent = "📻 Now playing on Athena Radio: " + track.title + (track.artist ? " — " + track.artist : "");
  $("radio-player").src = track.src;
  $("radio-player").play().catch(() => {});
}
$("radio-play").addEventListener("click", () => radioPlay(radioIndex));
$("radio-next").addEventListener("click", () =>
  radioPlay($("radio-shuffle").checked ? Math.floor(Math.random() * radioTracks.length) : radioIndex + 1)
);
$("radio-prev").addEventListener("click", () => radioPlay(radioIndex - 1));
$("radio-player").addEventListener("ended", () => $("radio-next").click());

// Submit a song for the owners to consider for the station.
// Submissions never auto-play; owners add chosen songs to the playlist.
async function submitForRadio(title, statusEl) {
  const code = codeInput.value.trim();
  if (!code) { statusEl.textContent = "Type your subscriber access code in Create first, then submit."; return; }
  try {
    const res = await fetch("/api/radio/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, title }),
    });
    const data = await res.json().catch(() => ({}));
    statusEl.textContent = (res.ok ? "📻 " : "⚠️ ") + (data.message || "Couldn't submit right now. Try again.");
  } catch (e) {
    statusEl.textContent = "⚠️ Couldn't reach Athena. Check your connection and try again.";
  }
}
$("submit-radio").addEventListener("click", () => {
  if (!currentSong) return;
  submitForRadio(currentSong.title, $("gen-status"));
});

// ---------- demo sound (built-in, clearly labeled) ----------
let demoCtx = null;
$("demo-sound").addEventListener("click", () => {
  // Simple guitar-ish riff from WebAudio so Create does something
  // before ElevenLabs is connected. This is NOT AI generation.
  demoCtx = demoCtx || new (window.AudioContext || window.webkitAudioContext)();
  const notes = [110, 110, 130.81, 110, 164.81, 146.83, 130.81, 98];
  const start = demoCtx.currentTime + 0.05;
  notes.forEach((freq, i) => {
    const osc = demoCtx.createOscillator();
    const gain = demoCtx.createGain();
    osc.type = "sawtooth";
    osc.frequency.value = freq;
    const t = start + i * 0.28;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.27);
    osc.connect(gain).connect(demoCtx.destination);
    osc.start(t);
    osc.stop(t + 0.3);
  });
  $("gen-status").textContent = "▶ That's the built-in demo sound — just a speaker test, not an AI song.";
});

// ---------- podcast room (live Jitsi video room) ----------
const PODCAST_ROOM = "AthenaPodcastRoom-13";
const PODCAST_LINK = "https://meet.jit.si/" + PODCAST_ROOM;
$("podcast-join").addEventListener("click", () => {
  const frame = $("podcast-frame");
  if (!frame.src) {
    frame.src = PODCAST_LINK + "#config.prejoinPageEnabled=false";
  }
  $("podcast-frame-box").classList.remove("hidden");
  $("podcast-status").textContent =
    "🎙️ You're joining the Podcast Room. Allow camera and microphone when your phone asks. Text this link to your guest so they can join you: " + PODCAST_LINK;
});
$("podcast-copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(PODCAST_LINK);
    $("podcast-status").textContent = "📋 Join link copied — paste it into a text to your guest: " + PODCAST_LINK;
  } catch (e) {
    $("podcast-status").textContent = "Copy this link and text it to your guest: " + PODCAST_LINK;
  }
});
$("chat-send").addEventListener("click", () => {
  const input = $("chat-input");
  const text = input.value.trim();
  if (!text) return;
  const p = document.createElement("p");
  p.textContent = "You: " + text;
  $("chat-log").appendChild(p);
  $("chat-log").scrollTop = $("chat-log").scrollHeight;
  input.value = "";
});

// ---------- studio room (real WebAudio mixing) ----------
const studioPlayer = $("studio-player");
let studioCtx = null, studioNodes = null, studioTitle = "";

function refreshStudioSongs() {
  const songs = loadLibrary();
  const options = songs.length
    ? songs.map((s, i) => `<option value="${i}">🎵 ${s.title}</option>`).join("")
    : `<option value="">No songs in your Library yet</option>`;
  $("studio-song").innerHTML = options;
  const paSel = $("pa-song");
  if (paSel) paSel.innerHTML = options;
}
refreshStudioSongs();

function loadIntoStudio(src, title) {
  studioTitle = title;
  studioPlayer.src = src;
  $("studio-now").textContent = "🎚️ Loaded in the Studio: " + title + " — hit play, then move the sliders.";
  ensureStudioGraph();
}

$("studio-load").addEventListener("click", () => {
  const songs = loadLibrary();
  const i = parseInt($("studio-song").value, 10);
  if (!songs[i]) {
    $("studio-now").textContent = "No Library song to load — make one in Create and save it, or upload a file below.";
    return;
  }
  loadIntoStudio(songs[i].dataUrl, songs[i].title);
});

$("studio-upload").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  loadIntoStudio(URL.createObjectURL(file), file.name.replace(/\.[^.]+$/, ""));
});

function ensureStudioGraph() {
  if (studioCtx) { studioCtx.resume().catch(() => {}); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  studioCtx = new AC();
  const source = studioCtx.createMediaElementSource(studioPlayer);
  const bass = studioCtx.createBiquadFilter();
  bass.type = "lowshelf"; bass.frequency.value = 200;
  const treble = studioCtx.createBiquadFilter();
  treble.type = "highshelf"; treble.frequency.value = 4000;
  const volume = studioCtx.createGain();
  // Echo: delay line with feedback, mixed back in by the Echo slider.
  const delay = studioCtx.createDelay(1.0);
  delay.delayTime.value = 0.28;
  const feedback = studioCtx.createGain(); feedback.gain.value = 0.35;
  const echoMix = studioCtx.createGain(); echoMix.gain.value = 0;
  const recordDest = studioCtx.createMediaStreamDestination();

  source.connect(bass).connect(treble).connect(volume);
  volume.connect(studioCtx.destination);
  volume.connect(recordDest);
  volume.connect(delay).connect(feedback).connect(delay);
  delay.connect(echoMix);
  echoMix.connect(studioCtx.destination);
  echoMix.connect(recordDest);

  studioNodes = { bass, treble, volume, echoMix, recordDest };
  applyMix();
}

function applyMix() {
  studioPlayer.playbackRate = parseInt($("mix-speed").value, 10) / 100;
  if (!studioNodes) return;
  const t = studioCtx.currentTime;
  studioNodes.volume.gain.setTargetAtTime(parseInt($("mix-volume").value, 10) / 100, t, 0.03);
  studioNodes.bass.gain.setTargetAtTime(parseInt($("mix-bass").value, 10), t, 0.03);
  studioNodes.treble.gain.setTargetAtTime(parseInt($("mix-treble").value, 10), t, 0.03);
  studioNodes.echoMix.gain.setTargetAtTime(parseInt($("mix-echo").value, 10) / 100, t, 0.03);
}
["mix-volume", "mix-bass", "mix-treble", "mix-echo", "mix-speed"].forEach((id) =>
  $(id).addEventListener("input", () => { ensureStudioGraph(); applyMix(); })
);
studioPlayer.addEventListener("play", () => { ensureStudioGraph(); applyMix(); });

$("mix-reset").addEventListener("click", () => {
  $("mix-volume").value = 100; $("mix-bass").value = 0;
  $("mix-treble").value = 0; $("mix-echo").value = 0; $("mix-speed").value = 100;
  applyMix();
  $("mix-status").textContent = "Sliders reset.";
});

// Record the processed mix and offer it as a download.
let mixRecorder = null, mixChunks = [];
$("mix-record").addEventListener("click", () => {
  const btn = $("mix-record");
  if (mixRecorder && mixRecorder.state === "recording") {
    mixRecorder.stop();
    return;
  }
  if (!studioPlayer.src) {
    $("mix-status").textContent = "Load a song first, then record your mix.";
    return;
  }
  ensureStudioGraph();
  if (!window.MediaRecorder || !studioNodes) {
    $("mix-status").textContent = "Recording isn't supported in this browser — the sliders still work live.";
    return;
  }
  mixChunks = [];
  mixRecorder = new MediaRecorder(studioNodes.recordDest.stream);
  mixRecorder.ondataavailable = (e) => { if (e.data.size) mixChunks.push(e.data); };
  mixRecorder.onstop = () => {
    const blob = new Blob(mixChunks, { type: mixRecorder.mimeType || "audio/webm" });
    const link = $("mix-download");
    link.href = URL.createObjectURL(blob);
    link.download = (studioTitle || "athena-studio-mix").replace(/[^\w\- ]/g, "") + " (studio mix).webm";
    link.classList.remove("hidden");
    btn.textContent = "⏺ Record my mix";
    $("mix-status").textContent = "✅ Mix recorded — tap Download my mix to keep it.";
  };
  mixRecorder.start();
  btn.textContent = "⏹ Stop recording";
  $("mix-status").textContent = "⏺ Recording your mix… play the song and move the sliders. Tap Stop when you're done.";
  studioPlayer.play().catch(() => {});
});

// ---------- play along (record/upload instrument over a backing song) ----------
const paBacking = $("pa-backing");
const paInstrument = $("pa-instrument");
let paCtx = null, paNodes = null, paBackingTitle = "";
let paMicRecorder = null, paMicChunks = [], paMicStream = null;
let paMixRecorder = null, paMixChunks = [];
let paInstrumentBlob = null;

function paStatus(msg) { $("pa-status").textContent = msg; }

function loadPaBacking(src, title) {
  paBackingTitle = title;
  paBacking.src = src;
  paBacking.muted = false;
  applyPaNativeVolumes();
  $("pa-now").textContent = "🎵 Backing song loaded: " + title + " — tap ▶ Hear the backing track to check you can hear it, then record your guitar in Step 2.";
}
$("pa-load").addEventListener("click", () => {
  const songs = loadLibrary();
  const i = parseInt($("pa-song").value, 10);
  if (!songs[i]) {
    $("pa-now").textContent = "No Library song to load — make one in Create and save it, or upload a backing file below.";
    return;
  }
  loadPaBacking(songs[i].dataUrl, songs[i].title);
});
$("pa-backing-upload").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  loadPaBacking(URL.createObjectURL(file), file.name.replace(/\.[^.]+$/, ""));
});
$("pa-instrument-upload").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  paInstrumentBlob = file;
  paInstrument.src = URL.createObjectURL(file);
  $("pa-save-row").classList.remove("hidden");
  $("pa-instrument-now").textContent = "🎸 Guitar recording loaded: " + file.name + " — save it to your Library below, or play your mix in Step 4.";
});

// Audible-first playback: hearing the backing track, recording over it, and
// playing the mix use the plain <audio> elements, so sound never depends on
// an AudioContext. The WebAudio graph is only built for "Record mix to
// download" (it is needed to capture both tracks into one file), and it is
// created + resumed inside that tap. Routing an element through a suspended
// context is what made the backing track show moving numbers with no sound.
async function ensurePaGraph() {
  if (!paCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    paCtx = new AC();
    const backingGain = paCtx.createGain();
    const instrumentGain = paCtx.createGain();
    const recordDest = paCtx.createMediaStreamDestination();
    paCtx.createMediaElementSource(paBacking).connect(backingGain);
    paCtx.createMediaElementSource(paInstrument).connect(instrumentGain);
    backingGain.connect(paCtx.destination); backingGain.connect(recordDest);
    instrumentGain.connect(paCtx.destination); instrumentGain.connect(recordDest);
    paNodes = { backingGain, instrumentGain, recordDest };
  }
  try { await paCtx.resume(); } catch (e) { /* checked below */ }
  applyPaVolumes();
  return paCtx.state === "running";
}
// If a graph already exists (mix was recorded earlier), the elements are
// routed through it, so it must be running before anything plays.
async function resumePaGraphIfAny() {
  if (!paCtx) return true;
  try { await paCtx.resume(); } catch (e) { /* checked below */ }
  return paCtx.state === "running";
}
function applyPaVolumes() {
  if (!paNodes) return;
  const t = paCtx.currentTime;
  paNodes.backingGain.gain.setTargetAtTime(parseInt($("pa-backing-volume").value, 10) / 100, t, 0.03);
  paNodes.instrumentGain.gain.setTargetAtTime(parseInt($("pa-instrument-volume").value, 10) / 100, t, 0.03);
}
// Native element volumes (capped at 100% — boosts above that apply in the
// recorded mix). Never creates the graph: touching a slider must not be
// able to silence playback.
function applyPaNativeVolumes() {
  paBacking.volume = Math.min(1, parseInt($("pa-backing-volume").value, 10) / 100);
  paInstrument.volume = Math.min(1, parseInt($("pa-instrument-volume").value, 10) / 100);
}
["pa-backing-volume", "pa-instrument-volume"].forEach((id) =>
  $(id).addEventListener("input", () => { applyPaNativeVolumes(); applyPaVolumes(); })
);
applyPaNativeVolumes();

// Hear the backing track by itself before recording, so timing is real.
$("pa-hear").addEventListener("click", async () => {
  const btn = $("pa-hear");
  if (!paBacking.paused) { paBacking.pause(); return; }
  if (!paBacking.src) {
    $("pa-now").textContent = "Load a backing song first (pick one above and tap Load backing song), then tap Hear the backing track.";
    return;
  }
  // Resume inside this tap, before any other await.
  if (!(await resumePaGraphIfAny())) {
    paStatus("⚠️ The phone blocked the sound. Tap ▶ Hear the backing track again, and turn the phone volume up.");
    return;
  }
  paBacking.muted = false;
  applyPaNativeVolumes(); applyPaVolumes();
  try {
    await paBacking.play();
    paStatus("▶ That's your backing track. If you can hear it, you're ready — tap 🎸 Record my guitar in Step 2 and play along with it.");
  } catch (e) {
    btn.textContent = "▶ Hear the backing track";
    paStatus("⚠️ The backing track didn't start. Tap ▶ Hear the backing track again, and turn the phone volume up.");
  }
});
paBacking.addEventListener("play", () => { $("pa-hear").textContent = "⏹ Stop the backing track"; });
paBacking.addEventListener("pause", () => { $("pa-hear").textContent = "▶ Hear the backing track"; });
paBacking.addEventListener("ended", () => { $("pa-hear").textContent = "▶ Hear the backing track"; });

// Record the live instrument while the backing song plays.
$("pa-record").addEventListener("click", async () => {
  const btn = $("pa-record");
  if (paMicRecorder && paMicRecorder.state === "recording") {
    paMicRecorder.stop();
    return;
  }
  // Inside the tap, before waiting on the microphone: wake the audio graph
  // if one exists, and unlock the backing element so it can start the
  // moment recording does (Android blocks sound started after an await).
  const graphReady = resumePaGraphIfAny();
  if (paBacking.src) {
    paBacking.muted = false;
    applyPaNativeVolumes(); applyPaVolumes();
    const prime = paBacking.play();
    if (prime && prime.catch) prime.catch(() => {});
    paBacking.pause();
    paBacking.currentTime = 0;
  }
  if (!(await graphReady)) {
    paStatus("⚠️ The phone blocked the backing-track sound, so recording didn't start. Tap ▶ Hear the backing track first — when you can hear it, tap Record my guitar.");
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
    paStatus("This browser can't record from the microphone. You can still upload a guitar recording below instead.");
    return;
  }
  try {
    paMicStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
  } catch (err) {
    paStatus("Athena couldn't use the microphone. Tap Allow if your phone asks, check the microphone permission for this site, then try again — or upload a guitar recording below instead.");
    return;
  }
  paMicChunks = [];
  paMicRecorder = new MediaRecorder(paMicStream);
  paMicRecorder.ondataavailable = (e) => { if (e.data.size) paMicChunks.push(e.data); };
  paMicRecorder.onstop = () => {
    if (paMicStream) paMicStream.getTracks().forEach((t) => t.stop());
    paBacking.pause();
    const blob = new Blob(paMicChunks, { type: paMicRecorder.mimeType || "audio/webm" });
    paInstrumentBlob = blob;
    paInstrument.src = URL.createObjectURL(blob);
    $("pa-save-row").classList.remove("hidden");
    $("pa-instrument-now").textContent = "🎸 Your guitar is recorded. Name it and tap Save my guitar to Library, or hear it in Step 4.";
    btn.textContent = "🎸 Record my guitar";
    paStatus("✅ Guitar recorded — tap Save my guitar to Library to keep it in Athena.");
  };
  applyPaNativeVolumes(); applyPaVolumes();
  if (paBacking.src) paBacking.currentTime = 0;
  paMicRecorder.start();
  btn.textContent = "⏹ Stop recording";
  if (paBacking.src) {
    paStatus("⏺ Recording… the backing song is playing. Play your guitar now, then tap Stop recording.");
    try {
      await paBacking.play();
    } catch (e) {
      // Never silently record against a backing track they can't hear.
      paMicRecorder.onstop = null;
      try { paMicRecorder.stop(); } catch (err) {}
      if (paMicStream) paMicStream.getTracks().forEach((t) => t.stop());
      btn.textContent = "🎸 Record my guitar";
      paStatus("⚠️ The backing track wouldn't play out loud, so recording stopped — nothing was recorded. Tap ▶ Hear the backing track, turn the phone volume up, then tap Record my guitar again.");
    }
  } else {
    paStatus("⏺ Recording your guitar by itself. Play now, then tap Stop recording when you're done.");
  }
});

async function playPaMix(fromStart) {
  if (!paBacking.src && !paInstrument.src) { paStatus("Record your guitar first (Step 2), or load a backing song in Step 1."); return false; }
  if (!(await resumePaGraphIfAny())) {
    paStatus("⚠️ The phone blocked the sound. Tap ▶ Play my mix again, and turn the phone volume up.");
    return false;
  }
  paBacking.muted = false; paInstrument.muted = false;
  applyPaNativeVolumes(); applyPaVolumes();
  if (fromStart) { if (paBacking.src) paBacking.currentTime = 0; if (paInstrument.src) paInstrument.currentTime = 0; }
  const plays = [];
  if (paBacking.src) plays.push(paBacking.play());
  if (paInstrument.src) plays.push(paInstrument.play());
  try { await Promise.all(plays); } catch (e) {
    paStatus("⚠️ The mix didn't start playing. Tap ▶ Play my mix again, and turn the phone volume up.");
    return false;
  }
  return true;
}
$("pa-play-mix").addEventListener("click", async () => {
  if (await playPaMix(true)) paStatus(paBacking.src ? "▶ Playing your mix — backing song plus your guitar. Move the volume sliders while it plays." : "▶ Playing your guitar recording.");
});
$("pa-stop-mix").addEventListener("click", () => {
  paBacking.pause(); paInstrument.pause();
  if (paMixRecorder && paMixRecorder.state === "recording") paMixRecorder.stop();
  paStatus("Stopped.");
});

// Save the guitar recording into the Library (same storage as generated songs).
$("pa-save-library").addEventListener("click", () => {
  if (!paInstrumentBlob) { paStatus("Record or upload your guitar first (Step 2)."); return; }
  const title = ($("pa-save-title").value || "").trim() || "My guitar recording";
  const reader = new FileReader();
  reader.onload = () => {
    const songs = loadLibrary();
    songs.unshift({ title, dataUrl: reader.result, date: new Date().toLocaleDateString() });
    try {
      saveLibrary(songs);
      refreshStudioSongs();
      renderLibrary();
      paStatus("💾 Saved to your Library as \"" + title + "\". Find it in the Library tab, and in Step 1 above to play over it later.");
    } catch (e) {
      paStatus("⚠️ Your Library is full in this browser. Download your mix in Step 4 instead so you don't lose it.");
    }
  };
  reader.readAsDataURL(paInstrumentBlob);
});

// Record the combined mix so it can be downloaded.
$("pa-record-mix").addEventListener("click", async () => {
  const btn = $("pa-record-mix");
  if (paMixRecorder && paMixRecorder.state === "recording") {
    paMixRecorder.stop();
    paBacking.pause(); paInstrument.pause();
    return;
  }
  if (!window.MediaRecorder) {
    paStatus("Recording isn't supported in this browser — you can still play the mix live.");
    return;
  }
  if (!paBacking.src && !paInstrument.src) { paStatus("Record your guitar first (Step 2), or load a backing song in Step 1."); return; }
  // The one place the WebAudio graph is needed — build and wake it inside
  // this tap, and only record once it is really running and audible.
  if (!(await ensurePaGraph())) {
    paStatus("⚠️ The phone blocked the sound, so the mix wasn't recorded. Tap ▶ Hear the backing track to check the sound, then try Record mix to download again.");
    return;
  }
  if (!(await playPaMix(true))) return;
  paMixChunks = [];
  paMixRecorder = new MediaRecorder(paNodes.recordDest.stream);
  paMixRecorder.ondataavailable = (e) => { if (e.data.size) paMixChunks.push(e.data); };
  paMixRecorder.onstop = () => {
    const blob = new Blob(paMixChunks, { type: paMixRecorder.mimeType || "audio/webm" });
    const link = $("pa-download");
    link.href = URL.createObjectURL(blob);
    link.download = (paBackingTitle || "athena-play-along").replace(/[^\w\- ]/g, "") + " (play along mix).webm";
    link.classList.remove("hidden");
    btn.textContent = "⏺ Record mix to download";
    paStatus("✅ Mix recorded — tap Download my mix to keep it.");
  };
  paMixRecorder.start();
  btn.textContent = "⏹ Stop and finish download";
  paStatus("⏺ Recording the mix… let it play through, then tap Stop and finish download.");
});

// ---------- Athena's Community board + feedback ----------
document.querySelectorAll("[data-goto]").forEach((btn) =>
  btn.addEventListener("click", () => {
    const tab = document.querySelector(`#tabs button[data-view="${btn.dataset.goto}"]`);
    if (tab) tab.click();
  })
);
function renderCommunity(messages) {
  const log = $("community-log");
  log.innerHTML = messages.length
    ? messages.map((m) => `<p><strong></strong> <span></span></p>`).join("")
    : "<p class='hint'>No messages yet — be the first to say hello.</p>";
  [...log.querySelectorAll("p")].forEach((p, i) => {
    if (!messages[i]) return;
    p.querySelector("strong").textContent = messages[i].name + ":";
    p.querySelector("span").textContent = messages[i].message;
  });
  log.scrollTop = log.scrollHeight;
}
function loadCommunity() {
  fetch("/api/community").then((r) => r.json())
    .then((data) => renderCommunity(data.messages || []))
    .catch(() => {});
}
loadCommunity();
$("community-send").addEventListener("click", async () => {
  const message = $("community-input").value.trim();
  if (!message) { $("community-status").textContent = "Write a message first."; return; }
  try {
    const res = await fetch("/api/community", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: $("community-name").value.trim(), message }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) { $("community-input").value = ""; $("community-status").textContent = "Posted to Athena's Community."; loadCommunity(); }
    else $("community-status").textContent = "⚠️ " + (data.message || "Couldn't post right now.");
  } catch (e) { $("community-status").textContent = "⚠️ Couldn't reach Athena. Try again."; }
});
$("feedback-send").addEventListener("click", async () => {
  const message = $("feedback-input").value.trim();
  if (!message) { $("feedback-status").textContent = "Tell us what's not working first."; return; }
  try {
    const res = await fetch("/api/feedback", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: $("feedback-name").value.trim(), message }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) { $("feedback-input").value = ""; $("feedback-status").textContent = "✅ " + data.message; }
    else $("feedback-status").textContent = "⚠️ " + (data.message || "Couldn't send right now.");
  } catch (e) { $("feedback-status").textContent = "⚠️ Couldn't reach Athena. Try again."; }
});
