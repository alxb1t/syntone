// The page: make, listen, rate.
//
// The player is a crossfaded playlist from /api/tracks, each track through its own beat-locked modulator:
//
//   AudioBufferSourceNode → GainNode (loudness normalisation × crossfade) → AudioWorkletNode (modulator.js) → out
//
// One chain per playing track, so during a crossfade each track keeps its own beat lock. The same buildChain() runs
// in an OfflineAudioContext for the tests: window.fm.renderOffline().
//
// Ratings go to POST /api/tracks/<id>/rating (like · none · reject); the make form to POST /api/make, its one job
// polled at GET /api/make while it runs.

const $ = (id) => document.getElementById(id);
const MAX_BOOST_DB = 12;

// ---- the arithmetic -------------------------------------------------------------------------------------------

// k, a whole number, so the rate bpm/60 · k lands nearest the target inside [min, max] (nearest overall if none fits).
export function pickK(bpm, target, min, max) {
  const beatHz = bpm / 60;
  if (!(beatHz > 0)) return { k: 0, rate: 0 };
  let best = null;
  const lo = Math.max(1, Math.ceil(min / beatHz - 1e-9));
  const hi = Math.floor(max / beatHz + 1e-9);
  for (let k = lo; k <= hi; k++) {
    if (!best || Math.abs(k * beatHz - target) < Math.abs(best.k * beatHz - target)) best = { k };
  }
  if (!best) best = { k: Math.max(1, Math.round(target / beatHz)) };
  best.rate = best.k * beatHz;
  return best;
}

export function normGain(track, targetLufs) {
  if (track.lufs == null) return 1;
  return Math.pow(10, Math.min(MAX_BOOST_DB, targetLufs - track.lufs) / 20);
}

// ---- the graph ------------------------------------------------------------------------------------------------

const worklets = new WeakMap();
function loadWorklet(ctx) {
  if (!worklets.has(ctx)) worklets.set(ctx, ctx.audioWorklet.addModule("modulator.js"));
  return worklets.get(ctx);
}

// Build and start one track's chain: it plays `buffer` from `offset` seconds at context time `when`.
export async function buildChain(ctx, buffer, track, p, when, offset = 0, fadeIn = 0) {
  await loadWorklet(ctx);
  const { k, rate } = track.bpm ? pickK(track.bpm, p.target_hz, p.min_hz, p.max_hz) : { k: 0, rate: 0 };
  const t0 = when + (track.first_beat_s || 0) - offset; // the context time of the track's first beat
  const norm = normGain(track, p.target_lufs);
  const source = new AudioBufferSourceNode(ctx, { buffer });
  const gain = new GainNode(ctx, { gain: fadeIn > 0 ? 0 : norm });
  if (fadeIn > 0) gain.gain.setValueCurveAtTime(curve(0, norm, true), when, fadeIn);
  const mod = new AudioWorkletNode(ctx, "focus-modulator", {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    processorOptions: { beatHz: (track.bpm || 0) / 60, t0, k, depth: p.depth, bypass: p.bypass, sharpness: p.sharpness },
  });
  source.connect(gain).connect(mod).connect(ctx.destination);
  source.start(when, offset);
  return { track, source, gain, mod, norm, k, rate, t0, when, offset, endsAt: when + buffer.duration - offset };
}

// An equal-power fade curve from `from` to `to` (one of them 0).
function curve(from, to, rising, n = 256) {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1);
    c[i] = rising ? to * Math.sin((Math.PI / 2) * x) : from * Math.cos((Math.PI / 2) * x);
  }
  return c;
}

function fadeOut(chain, ctx, seconds) {
  const now = ctx.currentTime;
  const g = chain.gain.gain;
  const from = g.value;
  g.cancelScheduledValues(now);
  g.setValueAtTime(from, now);
  g.setValueCurveAtTime(curve(from, 0, false), now + 0.01, seconds);
  chain.source.stop(now + 0.01 + seconds + 0.05);
  chain.source.onended = () => {
    chain.mod.port.postMessage({ stop: true });
    chain.mod.disconnect();
    player.chains.delete(chain);
  };
}

// ---- the live player ------------------------------------------------------------------------------------------

const player = {
  cfg: null,
  tracks: [],
  ctx: null,
  current: null,
  chains: new Set(), // every chain still sounding: the current one and any fading out
  buffers: new Map(), // id → Promise<AudioBuffer>; only the current and the next are kept
  fading: false,
  queued: null, // a track asked for during a crossfade: it plays when the fade is over
};

function params() {
  const c = player.cfg;
  return {
    target_hz: +$("target").value,
    min_hz: c.min_hz,
    max_hz: c.max_hz,
    depth: +$("depth").value,
    sharpness: +$("sharpness").value,
    bypass: $("bypass").checked,
    target_lufs: c.target_lufs,
  };
}

function load(ctx, track) {
  if (!player.buffers.has(track.id)) {
    player.buffers.set(
      track.id,
      fetch(`audio/${encodeURIComponent(track.id)}.flac`)
        .then((r) => {
          if (!r.ok) throw new Error(`audio ${track.id}: HTTP ${r.status}`);
          return r.arrayBuffer();
        })
        .then((b) => ctx.decodeAudioData(b)),
    );
  }
  return player.buffers.get(track.id);
}

function nextTrack() {
  const list = player.tracks;
  if (!list.length) return null;
  const i = player.current ? list.findIndex((t) => t.id === player.current.track.id) : -1;
  return list[(i + 1) % list.length];
}

async function playTrack(track) {
  const ctx = player.ctx;
  if (player.fading) {
    player.queued = track;
    return;
  }
  player.fading = true;
  try {
    status(`loading ${track.title || track.id}…`);
    const buffer = await load(ctx, track);
    const fade = player.current ? player.cfg.crossfade_s : 0.5;
    const when = ctx.currentTime + 0.05;
    if (player.current) fadeOut(player.current, ctx, fade);
    player.current = await buildChain(ctx, buffer, track, params(), when, 0, fade);
    player.chains.add(player.current);
    for (const id of player.buffers.keys()) if (id !== track.id) player.buffers.delete(id);
    const next = nextTrack();
    if (next && next.id !== track.id) load(ctx, next).catch(() => {});
    render();
    status("playing");
    setTimeout(fadeOver, fade * 1000);
  } catch (e) {
    status(String(e));
    fadeOver();
  }
}

function fadeOver() {
  player.fading = false;
  const queued = player.queued;
  player.queued = null;
  if (queued && (!player.current || queued.id !== player.current.track.id)) playTrack(queued);
}

// The last track left the list while it played: fade it out and stand still.
function stopPlaying() {
  if (!player.current) return;
  fadeOut(player.current, player.ctx, 0.5);
  player.current = null;
  $("play").textContent = "play";
  $("position").textContent = "";
  render();
}

function tick() {
  const c = player.current;
  if (!c || !player.ctx || player.ctx.state !== "running") return;
  const now = player.ctx.currentTime;
  $("position").textContent = `${fmt(Math.max(0, now - c.when + c.offset))} / ${fmt(c.endsAt - c.when + c.offset)}`;
  if (!player.fading && now >= c.endsAt - player.cfg.crossfade_s - 0.3) {
    const next = nextTrack();
    if (next) playTrack(next);
  }
}

function retune() {
  const p = params();
  for (const c of player.chains) {
    if (!c.track.bpm) continue;
    Object.assign(c, pickK(c.track.bpm, p.target_hz, p.min_hz, p.max_hz));
    c.mod.port.postMessage({ k: c.k }); // each track its own k; applied at its next beat
  }
  render();
}

function broadcast(message) {
  for (const c of player.chains) c.mod.port.postMessage(message);
}

function render() {
  const p = params();
  $("target-value").textContent = `${p.target_hz.toFixed(1)} Hz`;
  $("depth-value").textContent = p.depth.toFixed(2);
  $("sharpness-value").textContent = p.sharpness.toFixed(2);
  makeHint();
  paintRatings();
  const c = player.current;
  if (!c) {
    $("now").textContent = "—";
    $("locked").textContent = "—";
    for (const li of document.querySelectorAll("#tracks li")) li.classList.remove("on");
    return;
  }
  const t = c.track;
  $("now").textContent = `${t.title || t.id} · ${t.bpm ? t.bpm.toFixed(1) + " BPM" : "not analysed"}`;
  $("locked").textContent = c.k ? `${c.rate.toFixed(2)} Hz (k = ${c.k} × ${(t.bpm / 60).toFixed(3)} Hz)` : "no beat — unmodulated";
  $("bypass-state").textContent = p.bypass ? "B: unmodulated" : "A: modulated";
  for (const li of document.querySelectorAll("#tracks li")) li.classList.toggle("on", li.dataset.id === t.id);
}

function fmt(s) {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

function status(text) {
  $("status").textContent = text;
}

async function refreshTracks() {
  const query = new URLSearchParams();
  if ($("tag").value) query.set("tag", $("tag").value);
  if ($("favourites").checked) query.set("rating", "like");
  player.tracks = await (await fetch(`api/tracks${query.size ? `?${query}` : ""}`)).json();
  const ul = $("tracks");
  ul.replaceChildren();
  for (const t of player.tracks) {
    const li = document.createElement("li");
    li.dataset.id = t.id;
    const like = Object.assign(document.createElement("button"), { className: "like", title: "like — a favourite" });
    like.onclick = () => toggleLike(t);
    const title = Object.assign(document.createElement("span"), { className: "title" });
    title.textContent = `${t.title || t.id} — ${t.bpm ? t.bpm.toFixed(1) + " BPM" : "not analysed"} · ${(t.tags || []).join(", ")}`;
    title.onclick = () => start(t);
    const reject = Object.assign(document.createElement("button"), { className: "reject", title: "reject — out of the library, into rejected/" });
    reject.dataset.id = t.id;
    reject.onclick = () => askReject(t);
    li.append(like, title, reject);
    ul.append(li);
  }
  const n = player.tracks.length;
  $("count").textContent = `${n} ${n === 1 ? "track" : "tracks"}`;
  if (!n && !player.current) status($("favourites").checked ? "no favourites yet — like a track (♡, or key l)" : "no tracks — make one below");
  render();
}

// The tag filter's options, from every track in the library; the choice is kept if its tag is still there.
async function refreshTags() {
  const all = await (await fetch("api/tracks")).json();
  const chosen = $("tag").value;
  const tags = [...new Set(all.flatMap((t) => t.tags || []))].sort();
  $("tag").replaceChildren(new Option("all", ""), ...tags.map((tag) => new Option(tag, tag)));
  $("tag").value = tags.includes(chosen) ? chosen : "";
}

// ---- ratings --------------------------------------------------------------------------------------------------

async function post(path, body) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { ok: r.ok, status: r.status, body: await r.json().catch(() => ({})) };
}

const isLiked = (id) => (player.tracks.find((t) => t.id === id) || (player.current && player.current.track.id === id ? player.current.track : {})).rating === "like";

let armed = null; // the track whose reject was asked once: {id, timer}

function paintRatings() {
  const now = player.current && player.current.track;
  const paint = (button, id) => {
    button.classList.toggle("on", isLiked(id));
    button.textContent = isLiked(id) ? "♥" : "♡";
    button.setAttribute("aria-pressed", isLiked(id));
  };
  for (const li of document.querySelectorAll("#tracks li")) paint(li.querySelector(".like"), li.dataset.id);
  paint($("now-like"), now ? now.id : "");
  $("now-like").disabled = $("now-reject").disabled = !now;
  $("now-reject").dataset.id = now ? now.id : "";
  for (const b of document.querySelectorAll("button.reject")) {
    const on = !!armed && b.dataset.id === armed.id;
    b.classList.toggle("armed", on);
    b.textContent = on ? "reject?" : b.id ? "reject" : "✕";
  }
}

async function setRating(track, rating) {
  const r = await post(`api/tracks/${encodeURIComponent(track.id)}/rating`, { rating });
  if (!r.ok) return status(`not rated: ${r.body.error || `HTTP ${r.status}`}`);
  if (rating === "reject") return dropTrack(track);
  for (const t of [track, player.tracks.find((x) => x.id === track.id), player.current && player.current.track]) {
    if (t && t.id === track.id) t.rating = r.body.rating || undefined;
  }
  if ($("favourites").checked) await refreshTracks(); // an unliked track leaves the favourites
  else render();
}

function toggleLike(track) {
  return setRating(track, isLiked(track.id) ? "none" : "like");
}

// Reject asks twice: the first click (or x) arms the button for 3 s, the second moves the track out.
function askReject(track) {
  const again = armed && armed.id === track.id;
  disarm();
  if (again) return setRating(track, "reject");
  armed = { id: track.id, timer: setTimeout(disarm, 3000) };
  paintRatings();
}

function disarm() {
  if (armed) clearTimeout(armed.timer);
  armed = null;
  paintRatings();
}

// A rejected track is gone from the library: the list is read again, and if it was playing the next one fades in.
async function dropTrack(track) {
  const playing = !!player.current && player.current.track.id === track.id;
  const i = player.tracks.findIndex((t) => t.id === track.id);
  const after = i >= 0 ? player.tracks[(i + 1) % player.tracks.length] : null;
  player.buffers.delete(track.id);
  await refreshTracks();
  if (!playing) return;
  const next = (after && player.tracks.find((t) => t.id === after.id)) || player.tracks[0];
  if (next) playTrack(next);
  else stopPlaying();
}

// ---- make -----------------------------------------------------------------------------------------------------

const maker = { presets: [], timer: null, seen: "" };

// The rate the player would lock a track of this BPM to — the same k rule, at the target slider's value.
function makeHint() {
  const bpm = +$("make-bpm").value;
  const c = player.cfg;
  if (!c || !(bpm >= 40 && bpm <= 200)) return ($("make-rate").textContent = "40–200");
  const { k, rate } = pickK(bpm, +$("target").value, c.min_hz, c.max_hz);
  $("make-rate").textContent = `→ locked rate ${rate.toFixed(2)} Hz (k = ${k})`;
}

function fillPreset() {
  const p = maker.presets.find((x) => x.name === $("make-preset").value);
  if (!p) return;
  $("make-prompt").value = p.prompt || "";
  $("make-bpm").value = p.bpm;
  $("make-minutes").value = p.minutes;
  $("make-tags").value = (p.tags || []).join(", ");
  makeHint();
}

const words = (s) => s.split(/\s+/).filter(Boolean).join(" ");
const tagList = (s) => [...new Set(s.split(",").map((t) => words(t).toLowerCase().replaceAll(" ", "-")).filter(Boolean))];

// The request: the preset by name while the form still says what the preset says, else the form itself.
function makeRequest() {
  const form = { prompt: words($("make-prompt").value), bpm: +$("make-bpm").value, minutes: +$("make-minutes").value, tags: tagList($("make-tags").value) };
  const title = words($("make-title").value);
  const count = +$("make-count").value;
  const p = maker.presets.find((x) => x.name === $("make-preset").value);
  const untouched = p && !title && form.prompt === words(p.prompt || "") && form.bpm === p.bpm && form.minutes === p.minutes && form.tags.join() === (p.tags || []).join();
  if (untouched) return { preset: p.name, count };
  return { ...form, ...(title ? { title } : {}), count };
}

async function generate() {
  $("make-go").disabled = true;
  const r = await post("api/make", makeRequest());
  if (r.status === 409 && r.body.job) return showJob(r.body.job); // a job already runs: show that one
  if (!r.ok) {
    $("make-go").disabled = false;
    $("make-status").textContent = `not started — ${r.body.error || `HTTP ${r.status}`}`;
    return;
  }
  await showJob(r.body);
}

function jobLine(job) {
  if (job.state === "idle") return "no job yet";
  const what = job.request.preset || job.request.title || "a custom prompt";
  const n = (k) => `${k} ${k === 1 ? "track" : "tracks"}`;
  if (job.state === "running") {
    const measuring = job.ids.length > job.done ? " · measuring one" : "";
    return `making ${what} — ${job.done} of ${n(job.count)} done${measuring} · ${fmt(job.elapsed_s)} so far`;
  }
  if (job.state === "done") return `done — ${what}: ${n(job.ids.length)} in ${fmt(job.elapsed_s)}`;
  return `failed after ${fmt(job.elapsed_s)} — ${job.error}${job.ids.length ? ` (${n(job.ids.length)} landed first)` : ""}`;
}

// Show the job; when a track landed or was measured since the last look, read the list again; poll while it runs.
async function showJob(job, first = false) {
  const running = job.state === "running";
  $("make-go").disabled = running;
  $("make-status").textContent = jobLine(job);
  const seen = job.state === "idle" ? "" : `${job.started_at} ${job.ids.join()} ${job.done} ${job.state}`;
  const news = seen !== maker.seen && !first && job.ids.length;
  maker.seen = seen;
  clearTimeout(maker.timer);
  if (running) maker.timer = setTimeout(pollJob, window.fm.makePollMs);
  if (news) {
    await refreshTags();
    await refreshTracks();
  }
}

async function pollJob(first = false) {
  try {
    await showJob(await (await fetch("api/make")).json(), first);
  } catch (e) {
    $("make-status").textContent = `the server does not answer (${e.message})`;
    maker.timer = setTimeout(pollJob, window.fm.makePollMs);
  }
}

async function initMake() {
  maker.presets = await (await fetch("api/presets")).json();
  for (const p of maker.presets) $("make-preset").append(new Option(p.name, p.name));
  if (maker.presets.length) $("make-preset").value = maker.presets[0].name;
  fillPreset();
  $("make-preset").onchange = fillPreset;
  $("make-bpm").oninput = makeHint;
  $("make-go").onclick = generate;
  await pollJob(true);
}

async function start(track) {
  if (!player.ctx) {
    player.ctx = new AudioContext({ latencyHint: "playback" });
    setInterval(tick, 250);
  }
  if (player.ctx.state === "suspended") await player.ctx.resume();
  const t = track || (player.current ? null : player.tracks[0]);
  if (t) await playTrack(t);
  $("play").textContent = "pause";
}

async function init() {
  player.cfg = await (await fetch("api/config")).json();
  const c = player.cfg;
  Object.assign($("target"), { min: c.min_hz, max: c.max_hz, value: c.target_hz });
  $("depth").value = c.depth;
  $("sharpness").value = c.sharpness ?? 0;
  $("crossfade").textContent = `${c.crossfade_s} s`;

  await refreshTags();
  $("tag").onchange = refreshTracks;
  $("favourites").onchange = refreshTracks;
  $("now-like").onclick = () => player.current && toggleLike(player.current.track);
  $("now-reject").onclick = () => player.current && askReject(player.current.track);

  $("play").onclick = async () => {
    if (player.ctx && player.ctx.state === "running" && player.current) {
      await player.ctx.suspend();
      $("play").textContent = "play";
      status("paused");
    } else {
      await start(null);
      status("playing");
    }
  };
  $("next").onclick = () => {
    const n = nextTrack();
    if (n && player.ctx) playTrack(n);
  };
  $("target").oninput = retune;
  $("depth").oninput = () => (broadcast({ depth: +$("depth").value }), render());
  $("sharpness").oninput = () => (broadcast({ sharpness: +$("sharpness").value }), render());
  $("bypass").onchange = () => (broadcast({ bypass: $("bypass").checked }), render());
  document.addEventListener("keydown", (e) => {
    const el = e.target;
    const typing = el.tagName === "TEXTAREA" || el.tagName === "SELECT" || (el.tagName === "INPUT" && ["text", "number"].includes(el.type));
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    const now = player.current && player.current.track;
    if (e.key === "b") $("bypass").click();
    if (e.key === "l" && now) toggleLike(now);
    if (e.key === "x" && now) askReject(now); // twice within 3 s
    if (e.key === "Escape") disarm();
  });
  await refreshTracks();
  await initMake();
}

// ---- the test hook --------------------------------------------------------------------------------------------

// Render one track through the same chain in an OfflineAudioContext; channel 0 comes back as base64 float32.
// opts: {id, seconds, when, offset, depth, bypass, sharpness, target_hz, sampleRate}
async function renderOffline(opts) {
  const cfg = player.cfg || (await (await fetch("api/config")).json());
  const tracks = await (await fetch("api/tracks")).json();
  const track = tracks.find((t) => t.id === opts.id);
  if (!track) throw new Error(`no track ${opts.id}`);
  const sr = opts.sampleRate || 48000;
  const ctx = new OfflineAudioContext(2, Math.round(sr * opts.seconds), sr);
  const bytes = await (await fetch(`audio/${encodeURIComponent(track.id)}.flac`)).arrayBuffer();
  const buffer = await ctx.decodeAudioData(bytes);
  const p = { ...cfg, bypass: false, ...opts };
  const chain = await buildChain(ctx, buffer, track, p, opts.when || 0, opts.offset || 0, 0);
  const out = await ctx.startRendering();
  return { sampleRate: out.sampleRate, k: chain.k, rate: chain.rate, t0: chain.t0, norm: chain.norm, data: toBase64(out.getChannelData(0)) };
}

function toBase64(floats) {
  const bytes = new Uint8Array(floats.buffer, floats.byteOffset, floats.byteLength);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

window.fm = { pickK, normGain, renderOffline, player, makePollMs: 3000 };
init().catch((e) => status(String(e)));
