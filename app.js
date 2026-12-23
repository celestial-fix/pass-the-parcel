const SETTINGS_KEY = "navidad-parcel-settings";
const LAYERS_KEY = "navidad-parcel-layers";
const LIBRARY_SEEDED_KEY = "navidad-parcel-library-seeded";
const DB_NAME = "navidad-parcel";
const DB_STORE = "songs";

const defaultSettings = {
  roundMin: 20,
  roundMax: 60,
  hogLimit: 12,
  hogEnabled: true,
  stopRule: "layer"
};

const els = {
  setup: document.getElementById("setup"),
  play: document.getElementById("play"),
  stopped: document.getElementById("stopped"),
  songInput: document.getElementById("song-input"),
  songList: document.getElementById("song-list"),
  songCount: document.getElementById("song-count"),
  restoreLibrary: document.getElementById("restore-library"),
  creditsList: document.getElementById("credits-list"),
  startRound: document.getElementById("start-round"),
  playArea: document.getElementById("play-area"),
  passBtn: document.getElementById("pass-btn"),
  stopAlarm: document.getElementById("stop-alarm"),
  abortRound: document.getElementById("abort-round"),
  nextRound: document.getElementById("next-round"),
  backSetup: document.getElementById("back-setup"),
  music: document.getElementById("music"),
  nowPlaying: document.getElementById("now-playing"),
  elapsed: document.getElementById("elapsed"),
  holdTime: document.getElementById("hold-time"),
  holdBar: document.getElementById("hold-bar"),
  holdPanel: document.getElementById("hold-panel"),
  alarmBanner: document.getElementById("alarm-banner"),
  roundNumber: document.getElementById("round-number"),
  stoppedTitle: document.getElementById("stopped-title"),
  stoppedDetail: document.getElementById("stopped-detail"),
  layerCount: document.getElementById("layer-count")
};

const state = {
  settings: loadSettings(),
  songs: [],
  screen: "setup",
  roundIndex: 0,
  layersOpened: Number(sessionStorage.getItem(LAYERS_KEY) || "0"),
  songIndex: 0,
  roundStartedAt: 0,
  stopAt: 0,
  holdStartedAt: 0,
  alarmArmedAt: 0,
  alarming: false,
  tickId: 0,
  wakeLock: null,
  audioCtx: null,
  alarmNodes: null,
  objectUrls: new Map()
};

function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
    return normalizeSettings({ ...defaultSettings, ...(raw || {}) });
  } catch {
    return { ...defaultSettings };
  }
}

function normalizeSettings(input) {
  const roundMin = clampNumber(input.roundMin, 1, 3600, defaultSettings.roundMin);
  let roundMax = clampNumber(input.roundMax, 1, 3600, defaultSettings.roundMax);
  if (roundMax < roundMin) roundMax = roundMin;
  return {
    roundMin,
    roundMax,
    hogLimit: clampNumber(input.hogLimit, 1, 600, defaultSettings.hogLimit),
    hogEnabled: Boolean(input.hogEnabled),
    stopRule: input.stopRule === "out" ? "out" : "layer"
  };
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
}

function applySettingsToForm() {
  document.querySelectorAll("[data-setting]").forEach((input) => {
    const key = input.getAttribute("data-setting");
    if (input.type === "checkbox") {
      input.checked = Boolean(state.settings[key]);
    } else if (input.type === "radio") {
      input.checked = input.value === state.settings[key];
    } else {
      input.value = String(state.settings[key]);
    }
  });
}

function bindSettings() {
  document.querySelectorAll("[data-setting]").forEach((input) => {
    input.addEventListener("change", onSettingChange);
    input.addEventListener("input", onSettingChange);
  });
}

function onSettingChange(event) {
  const input = event.currentTarget;
  const key = input.getAttribute("data-setting");
  if (input.type === "checkbox") {
    state.settings[key] = input.checked;
  } else if (input.type === "radio") {
    if (!input.checked) return;
    state.settings[key] = input.value;
  } else {
    state.settings[key] = input.value;
  }
  state.settings = normalizeSettings(state.settings);
  saveSettings();
  applySettingsToForm();
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DB_STORE)) {
        db.createObjectStore(DB_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbRequest(mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, mode);
    const store = tx.objectStore(DB_STORE);
    const req = fn(store);
    tx.oncomplete = () => {
      db.close();
      resolve(req && "result" in req ? req.result : undefined);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  }));
}

function librarySong(track) {
  return {
    id: track.id,
    name: track.title,
    artist: track.artist,
    mime: "audio/mpeg",
    kind: "library",
    src: track.file,
    license: track.license,
    sourceUrl: track.sourceUrl,
    blob: null
  };
}

function libraryPlaylist() {
  return BUILTIN_LIBRARY.map(librarySong);
}

async function loadSongs() {
  const rows = await dbRequest("readonly", (store) => store.getAll());
  const songs = Array.isArray(rows) ? rows.slice() : [];
  songs.sort((a, b) => a.order - b.order);
  if (!songs.length && localStorage.getItem(LIBRARY_SEEDED_KEY) !== "1") {
    state.songs = libraryPlaylist();
    localStorage.setItem(LIBRARY_SEEDED_KEY, "1");
    refreshObjectUrls();
    renderSongs();
    await persistSongs();
    return;
  }
  state.songs = songs;
  refreshObjectUrls();
  renderSongs();
}

function refreshObjectUrls() {
  for (const url of state.objectUrls.values()) URL.revokeObjectURL(url);
  state.objectUrls.clear();
  for (const song of state.songs) {
    if (song.blob) state.objectUrls.set(song.id, URL.createObjectURL(song.blob));
  }
}

let persistChain = Promise.resolve();

async function persistSongs() {
  const snapshotSongs = state.songs.map((song, index) => ({
    id: song.id,
    name: song.name,
    artist: song.artist || "",
    mime: song.mime,
    blob: song.blob || null,
    kind: song.kind || "upload",
    src: song.src || "",
    license: song.license || "",
    sourceUrl: song.sourceUrl || "",
    order: index
  }));
  persistChain = persistChain.catch(() => {}).then(() => dbRequest("readwrite", (store) => {
    store.clear();
    snapshotSongs.forEach((song) => store.put(song));
  }));
  await persistChain;
}

function renderSongs() {
  els.songList.innerHTML = "";
  state.songs.forEach((song, index) => {
    const item = document.createElement("li");
    item.className = "song-item";
    item.dataset.songId = song.id;

    const name = document.createElement("div");
    name.className = "song-name";
    name.textContent = song.artist
      ? `${index + 1}. ${song.name} · ${song.artist}`
      : `${index + 1}. ${song.name}`;

    const actions = document.createElement("div");
    actions.className = "song-actions";

    const up = document.createElement("button");
    up.type = "button";
    up.textContent = "↑";
    up.setAttribute("aria-label", `Subir ${song.name}`);
    up.disabled = index === 0;
    up.addEventListener("click", () => moveSong(index, -1));

    const down = document.createElement("button");
    down.type = "button";
    down.textContent = "↓";
    down.setAttribute("aria-label", `Bajar ${song.name}`);
    down.disabled = index === state.songs.length - 1;
    down.addEventListener("click", () => moveSong(index, 1));

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "✕";
    remove.setAttribute("aria-label", `Quitar ${song.name}`);
    remove.addEventListener("click", () => removeSong(index));

    actions.append(up, down, remove);
    item.append(name, actions);
    els.songList.append(item);
  });

  const count = state.songs.length;
  els.songCount.textContent = count === 0
    ? "Ninguna canción todavía"
    : count === 1
      ? "1 canción en la lista"
      : `${count} canciones en la lista`;
  els.startRound.disabled = count === 0;
  if (els.restoreLibrary) {
    const present = new Set(state.songs.filter((song) => song.kind === "library").map((song) => song.id));
    els.restoreLibrary.hidden = BUILTIN_LIBRARY.every((track) => present.has(track.id));
  }
}

function renderCredits() {
  if (!els.creditsList) return;
  els.creditsList.innerHTML = "";
  BUILTIN_LIBRARY.forEach((track) => {
    const item = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = track.title;
    const detail = document.createElement("span");
    const license = track.licenseUrl
      ? `${track.license}`
      : track.license;
    detail.textContent = `${track.artist}. ${license}. `;
    const link = document.createElement("a");
    link.href = track.sourceUrl;
    link.rel = "noopener noreferrer";
    link.target = "_blank";
    link.textContent = "Fuente";
    item.append(title, document.createElement("br"), detail, link);
    if (track.licenseUrl) {
      item.append(document.createTextNode(" · "));
      const licenseLink = document.createElement("a");
      licenseLink.href = track.licenseUrl;
      licenseLink.rel = "noopener noreferrer";
      licenseLink.target = "_blank";
      licenseLink.textContent = track.license;
      item.append(licenseLink);
    }
    els.creditsList.append(item);
  });
}

async function restoreLibrary() {
  const present = new Set(state.songs.map((song) => song.id));
  const missing = libraryPlaylist().filter((song) => !present.has(song.id));
  if (!missing.length) return;
  state.songs = missing.concat(state.songs);
  localStorage.setItem(LIBRARY_SEEDED_KEY, "1");
  renderSongs();
  await persistSongs();
}

async function moveSong(index, delta) {
  const next = index + delta;
  if (next < 0 || next >= state.songs.length) return;
  const copy = state.songs.slice();
  const [song] = copy.splice(index, 1);
  copy.splice(next, 0, song);
  state.songs = copy;
  renderSongs();
  await persistSongs();
}

async function removeSong(index) {
  state.songs.splice(index, 1);
  refreshObjectUrls();
  renderSongs();
  await persistSongs();
}

async function onSongsChosen(event) {
  const files = Array.from(event.target.files || []);
  event.target.value = "";
  for (const file of files) {
    if (!file.type.startsWith("audio/") && !/\.(mp3|wav|ogg|m4a|aac|flac|webm)$/i.test(file.name)) {
      continue;
    }
    state.songs.push({
      id: crypto.randomUUID(),
      name: file.name.replace(/\.[^.]+$/, ""),
      artist: "",
      mime: file.type || "audio/mpeg",
      kind: "upload",
      src: "",
      blob: file,
      order: state.songs.length
    });
  }
  refreshObjectUrls();
  renderSongs();
  await persistSongs();
}

function showScreen(name) {
  state.screen = name;
  document.body.dataset.screen = name;
  els.setup.hidden = name !== "setup";
  els.play.hidden = name !== "playing";
  els.stopped.hidden = name !== "stopped";
}

function formatClock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function pickStopDelayMs() {
  const min = state.settings.roundMin * 1000;
  const max = state.settings.roundMax * 1000;
  if (max <= min) return min;
  return min + Math.random() * (max - min);
}

function unlockAudio() {
  if (!state.audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    state.audioCtx = new Ctx();
  }
  if (state.audioCtx.state === "suspended") {
    state.audioCtx.resume();
  }
}

function playSongAt(index) {
  if (!state.songs.length) return;
  state.songIndex = ((index % state.songs.length) + state.songs.length) % state.songs.length;
  const song = state.songs[state.songIndex];
  const url = song.kind === "library" ? song.src : state.objectUrls.get(song.id);
  els.music.src = url;
  els.nowPlaying.textContent = song.name;
  const playPromise = els.music.play();
  if (playPromise && typeof playPromise.catch === "function") {
    playPromise.catch(() => {
      els.nowPlaying.textContent = "No se pudo reproducir esta canción";
    });
  }
}

function startAlarm() {
  if (!state.audioCtx || state.alarming) return;
  stopAlarmNodes();
  const ctx = state.audioCtx;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const lfo = ctx.createOscillator();
  const lfoGain = ctx.createGain();
  osc.type = "square";
  osc.frequency.value = 740;
  lfo.type = "square";
  lfo.frequency.value = 6;
  lfoGain.gain.value = 220;
  gain.gain.value = 0.0001;
  lfo.connect(lfoGain);
  lfoGain.connect(osc.frequency);
  osc.connect(gain);
  gain.connect(ctx.destination);
  const now = ctx.currentTime;
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.18, now + 0.04);
  osc.start(now);
  lfo.start(now);
  state.alarmNodes = { osc, lfo, gain };
  state.alarming = true;
  document.body.dataset.alarm = "on";
  els.alarmBanner.hidden = false;
}

function stopAlarmNodes() {
  if (!state.alarmNodes) return;
  const { osc, lfo, gain } = state.alarmNodes;
  try { osc.stop(); } catch {}
  try { lfo.stop(); } catch {}
  try { osc.disconnect(); lfo.disconnect(); gain.disconnect(); } catch {}
  state.alarmNodes = null;
}

function silenceAlarm() {
  stopAlarmNodes();
  state.alarming = false;
  document.body.dataset.alarm = "off";
  els.alarmBanner.hidden = true;
  state.alarmArmedAt = Date.now();
}

function passParcel() {
  if (state.screen !== "playing") return;
  state.holdStartedAt = Date.now();
  state.alarmArmedAt = state.holdStartedAt;
  silenceAlarm();
  updateHoldUi(0);
}

function updateHoldUi(heldMs) {
  const limitMs = state.settings.hogLimit * 1000;
  const ratio = state.settings.hogEnabled ? Math.min(1, heldMs / limitMs) : 0;
  els.holdTime.textContent = `${(heldMs / 1000).toFixed(1)} s`;
  els.holdBar.style.width = `${Math.round(ratio * 100)}%`;
  els.holdPanel.hidden = !state.settings.hogEnabled;
}

function tick() {
  if (state.screen !== "playing") return;
  const now = Date.now();
  const elapsed = now - state.roundStartedAt;
  els.elapsed.textContent = formatClock(elapsed);

  if (now >= state.stopAt) {
    finishRound(false);
    return;
  }

  if (state.settings.hogEnabled) {
    const heldMs = now - state.holdStartedAt;
    updateHoldUi(heldMs);
    const sinceArm = now - state.alarmArmedAt;
    if (!state.alarming && sinceArm >= state.settings.hogLimit * 1000) {
      startAlarm();
    }
  } else {
    updateHoldUi(now - state.holdStartedAt);
  }
}

async function requestWakeLock() {
  try {
    if (navigator.wakeLock) {
      state.wakeLock = await navigator.wakeLock.request("screen");
    }
  } catch {}
}

function releaseWakeLock() {
  if (state.wakeLock) {
    state.wakeLock.release().catch(() => {});
    state.wakeLock = null;
  }
}

function beginRound() {
  if (!state.songs.length) return;
  unlockAudio();
  state.roundIndex += 1;
  state.roundStartedAt = Date.now();
  state.stopAt = state.roundStartedAt + pickStopDelayMs();
  state.holdStartedAt = state.roundStartedAt;
  state.alarmArmedAt = state.roundStartedAt;
  state.songIndex = 0;
  silenceAlarm();
  els.roundNumber.textContent = String(state.roundIndex);
  els.elapsed.textContent = "0:00";
  updateHoldUi(0);
  showScreen("playing");
  playSongAt(0);
  requestWakeLock();
  clearInterval(state.tickId);
  state.tickId = setInterval(tick, 100);
}

function finishRound(aborted) {
  clearInterval(state.tickId);
  state.tickId = 0;
  els.music.pause();
  silenceAlarm();
  releaseWakeLock();

  if (!aborted) {
    if (state.settings.stopRule === "layer") {
      state.layersOpened += 1;
      sessionStorage.setItem(LAYERS_KEY, String(state.layersOpened));
    }
    els.stoppedTitle.textContent = state.settings.stopRule === "out"
      ? "Quien tiene el paquete queda fuera"
      : "Quien tiene el paquete abre una capa";
    els.stoppedDetail.textContent = "La música se detuvo en un momento al azar. Nadie veía cuándo iba a parar.";
  } else {
    els.stoppedTitle.textContent = "Ronda terminada";
    els.stoppedDetail.textContent = "La ronda se detuvo a mano. Puedes ajustar los tiempos y seguir.";
  }

  els.layerCount.textContent = state.settings.stopRule === "layer"
    ? `Capas abiertas: ${state.layersOpened}`
    : "";
  applySettingsToForm();
  showScreen("stopped");
}

function snapshot() {
  return {
    screen: state.screen,
    settings: { ...state.settings },
    songCount: state.songs.length,
    songIndex: state.songIndex,
    currentSong: state.songs[state.songIndex] ? state.songs[state.songIndex].name : "",
    roundStartedAt: state.roundStartedAt,
    stopAt: state.stopAt,
    plannedStopMs: state.stopAt - state.roundStartedAt,
    holdStartedAt: state.holdStartedAt,
    alarming: state.alarming,
    musicPaused: els.music.paused,
    musicTime: els.music.currentTime,
    musicSrc: els.music.currentSrc || els.music.src
  };
}

function onMusicEnded() {
  if (state.screen !== "playing") return;
  playSongAt(state.songIndex + 1);
}

function onPlayAreaActivate(event) {
  if (event.target.closest("button")) return;
  passParcel();
}

els.songInput.addEventListener("change", onSongsChosen);
els.restoreLibrary.addEventListener("click", restoreLibrary);
els.startRound.addEventListener("click", beginRound);
els.nextRound.addEventListener("click", beginRound);
els.passBtn.addEventListener("click", (event) => {
  event.stopPropagation();
  passParcel();
});
els.playArea.addEventListener("click", onPlayAreaActivate);
els.playArea.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    passParcel();
  }
});
els.stopAlarm.addEventListener("click", (event) => {
  event.stopPropagation();
  silenceAlarm();
});
els.abortRound.addEventListener("click", () => finishRound(true));
els.backSetup.addEventListener("click", () => {
  applySettingsToForm();
  showScreen("setup");
});
els.music.addEventListener("ended", onMusicEnded);

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.screen === "playing") {
    requestWakeLock();
  }
});

bindSettings();
applySettingsToForm();
showScreen("setup");
renderCredits();
loadSongs().catch(() => {
  els.songCount.textContent = "No se pudieron leer las canciones guardadas";
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

Object.defineProperty(window, "NavidadParcel", {
  get: snapshot
});
