// ATHENA front-end. No secrets here — generation happens on the server.

const STYLES = [
  "Rock", "Hard Rock", "Metal", "Death Metal", "Punk", "Country",
  "Dark Outlaw Country", "Dark Outlaw Country Rap", "Bluegrass",
  "R&B", "Soul", "Jazz", "Blues", "Hip Hop", "Rap", "Trap",
  "Pop", "Reggae", "Dancehall", "Latin", "Reggaeton", "House",
  "EDM", "Folk", "Gospel", "Classical", "Opera", "Lo-Fi", "Funk",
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
        <button class="btn secondary" data-del="${i}">Delete</button>
      </div>`;
    box.appendChild(div);
  });
  box.querySelectorAll("[data-del]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const songs2 = loadLibrary();
      songs2.splice(parseInt(btn.dataset.del, 10), 1);
      saveLibrary(songs2);
      renderLibrary();
    })
  );
}

// ---------- radio ----------
let radioIndex = 0;
function radioPlay(index) {
  const songs = loadLibrary();
  if (songs.length === 0) {
    $("radio-now").textContent = "No songs in your Library yet — make one in Create first.";
    return;
  }
  radioIndex = ((index % songs.length) + songs.length) % songs.length;
  const song = songs[radioIndex];
  $("radio-now").textContent = "📻 Now playing on Athena Radio: " + song.title;
  $("radio-player").src = song.dataUrl;
  $("radio-player").play().catch(() => {});
}
$("radio-play").addEventListener("click", () => radioPlay(radioIndex));
$("radio-next").addEventListener("click", () =>
  radioPlay($("radio-shuffle").checked ? Math.floor(Math.random() * loadLibrary().length) : radioIndex + 1)
);
$("radio-prev").addEventListener("click", () => radioPlay(radioIndex - 1));
$("radio-player").addEventListener("ended", () => $("radio-next").click());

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

// ---------- podcast room ----------
let camStream = null;
$("cam-start").addEventListener("click", async () => {
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    $("cam").srcObject = camStream;
  } catch (e) {
    alert("Camera didn't turn on. Check your browser's camera permission.");
  }
});
$("cam-stop").addEventListener("click", () => {
  if (camStream) camStream.getTracks().forEach((t) => t.stop());
  $("cam").srcObject = null;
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

// ---------- studio mixer ----------
["Vocals", "Guitar", "Bass", "Drums", "Keys", "Strings", "Reverb", "Master"].forEach((name) => {
  const div = document.createElement("div");
  div.className = "channel";
  div.innerHTML = `<input type="range" min="0" max="100" value="70"><label>${name}</label>`;
  $("mixer").appendChild(div);
});
