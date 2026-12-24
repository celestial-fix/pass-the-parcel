const SETTINGS_KEY = "navidad-parcel-settings";
const LAYERS_KEY = "navidad-parcel-layers";
const LIBRARY_SEEDED_KEY = "navidad-parcel-round-library-v2";
const BG_MUTED_KEY = "navidad-parcel-bg-muted";
const BG_VOLUME_KEY = "navidad-parcel-bg-volume";
const DB_NAME = "navidad-parcel";
const DB_STORE = "songs";
const DB_STORE_BG = "bg-songs";
const DB_VERSION = 2;
const BG_VOLUME_DEFAULT = 0.35;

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
  creditsBg: document.getElementById("credits-bg"),
  creditsRound: document.getElementById("credits-round"),
  mainAction: document.getElementById("main-action"),
  mainActionPlay: document.getElementById("main-action-play"),
  mainActionNext: document.getElementById("main-action-next"),
  playArea: document.getElementById("play-area"),
  stopAlarm: document.getElementById("stop-alarm"),
  abortRound: document.getElementById("abort-round"),
  backSetup: document.getElementById("back-setup"),
  music: document.getElementById("music"),
  bgMusic: document.getElementById("bg-music"),
  preview: document.getElementById("preview"),
  bgToggle: document.getElementById("bg-toggle"),
  bgToggleSetup: document.getElementById("bg-toggle-setup"),
  bgPrev: document.getElementById("bg-prev"),
  bgNext: document.getElementById("bg-next"),
  bgVolume: document.getElementById("bg-volume"),
  bgSongInput: document.getElementById("bg-song-input"),
  bgNowPlaying: document.getElementById("bg-now-playing"),
  bgList: document.getElementById("bg-list"),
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
  lastRoundStartSongIndex: -1,
  roundStartedAt: 0,
  stopAt: 0,
  holdStartedAt: 0,
  alarmArmedAt: 0,
  alarming: false,
  tickId: 0,
  wakeLock: null,
  audioCtx: null,
  alarmNodes: null,
  objectUrls: new Map(),
  bgUploads: [],
  bgObjectUrls: new Map(),
  bgMuted: localStorage.getItem(BG_MUTED_KEY) !== "0",
  bgIndex: 0,
  bgWanted: false,
  bgVolume: loadBgVolume(),
  previewSongId: null
};

function loadBgVolume() {
  const raw = localStorage.getItem(BG_VOLUME_KEY);
  if (raw === null || raw === "") return BG_VOLUME_DEFAULT;
  const value = Number(raw);
  if (!Number.isFinite(value)) return BG_VOLUME_DEFAULT;
  return Math.min(1, Math.max(0, value));
}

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
    if (input.type === "number") {
      input.addEventListener("change", onSettingCommit);
      input.addEventListener("blur", onSettingCommit);
      return;
    }
    input.addEventListener("change", onSettingCommit);
    input.addEventListener("input", onSettingCommit);
  });
}

function onSettingCommit(event) {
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
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DB_STORE)) {
        db.createObjectStore(DB_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(DB_STORE_BG)) {
        db.createObjectStore(DB_STORE_BG, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbRequest(storeName, mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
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

function roundPlaylist() {
  return ROUND_LIBRARY.map(librarySong);
}

function migrateSongs(songs) {
  const oldIds = new Set(OLD_CHRISTMAS_LIBRARY_IDS);
  const roundIds = new Set(ROUND_LIBRARY.map((track) => track.id));
  const hasOldChristmas = songs.some((song) => song.kind === "library" && oldIds.has(song.id));
  const hasRound = songs.some((song) => song.kind === "library" && roundIds.has(song.id));
  if (!hasOldChristmas && (hasRound || localStorage.getItem(LIBRARY_SEEDED_KEY) === "1")) {
    return songs;
  }
  const uploads = songs.filter((song) => song.kind !== "library" || (!oldIds.has(song.id) && !roundIds.has(song.id)));
  const keptRound = songs.filter((song) => song.kind === "library" && roundIds.has(song.id));
  const present = new Set(keptRound.map((song) => song.id));
  const missing = roundPlaylist().filter((song) => !present.has(song.id));
  return missing.concat(keptRound, uploads);
}

async function loadSongs() {
  const rows = await dbRequest(DB_STORE, "readonly", (store) => store.getAll());
  let songs = Array.isArray(rows) ? rows.slice() : [];
  songs.sort((a, b) => a.order - b.order);
  const migrated = migrateSongs(songs);
  const changed = migrated.length !== songs.length
    || migrated.some((song, index) => song.id !== songs[index].id);
  if (!migrated.length && localStorage.getItem(LIBRARY_SEEDED_KEY) !== "1") {
    state.songs = roundPlaylist();
    localStorage.setItem(LIBRARY_SEEDED_KEY, "1");
    refreshObjectUrls();
    renderSongs();
    await persistSongs();
    return;
  }
  state.songs = migrated;
  localStorage.setItem(LIBRARY_SEEDED_KEY, "1");
  refreshObjectUrls();
  renderSongs();
  if (changed) await persistSongs();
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
  persistChain = persistChain.catch(() => {}).then(() => dbRequest(DB_STORE, "readwrite", (store) => {
    store.clear();
    snapshotSongs.forEach((song) => store.put(song));
  }));
  await persistChain;
}

let persistBgChain = Promise.resolve();

function refreshBgObjectUrls() {
  const keep = new Set(state.bgUploads.map((song) => song.id));
  for (const [id, url] of [...state.bgObjectUrls.entries()]) {
    if (!keep.has(id)) {
      URL.revokeObjectURL(url);
      state.bgObjectUrls.delete(id);
    }
  }
  for (const song of state.bgUploads) {
    if (song.blob && !state.bgObjectUrls.has(song.id)) {
      state.bgObjectUrls.set(song.id, URL.createObjectURL(song.blob));
    }
  }
}

async function persistBgUploads() {
  const snapshot = state.bgUploads.map((song, index) => ({
    id: song.id,
    name: song.name,
    artist: song.artist || "",
    mime: song.mime,
    blob: song.blob || null,
    kind: "bg-upload",
    order: index
  }));
  persistBgChain = persistBgChain.catch(() => {}).then(() => dbRequest(DB_STORE_BG, "readwrite", (store) => {
    store.clear();
    snapshot.forEach((song) => store.put(song));
  }));
  await persistBgChain;
}

async function loadBgUploads() {
  const rows = await dbRequest(DB_STORE_BG, "readonly", (store) => store.getAll());
  const uploads = Array.isArray(rows) ? rows.slice() : [];
  uploads.sort((a, b) => a.order - b.order);
  state.bgUploads = uploads.map((song) => ({
    id: song.id,
    name: song.name,
    artist: song.artist || "",
    mime: song.mime || "audio/mpeg",
    kind: "bg-upload",
    blob: song.blob || null
  }));
  refreshBgObjectUrls();
  const playlist = bgPlaylist();
  if (state.bgIndex >= playlist.length) state.bgIndex = 0;
  renderBgList();
  playBackgroundTrack(state.bgIndex, false);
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

    const preview = document.createElement("button");
    preview.type = "button";
    preview.className = "song-preview bg-symbol";
    preview.dataset.previewId = song.id;
    setPreviewButtonContent(preview, state.previewSongId === song.id);
    preview.addEventListener("click", () => togglePreview(song.id));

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

    actions.append(preview, up, down, remove);
    item.append(name, actions);
    els.songList.append(item);
  });

  const count = state.songs.length;
  els.songCount.textContent = count === 0
    ? "Ninguna canción todavía"
    : count === 1
      ? "1 canción en la lista"
      : `${count} canciones en la lista`;
  els.mainAction.disabled = count === 0;
  if (els.restoreLibrary) {
    const present = new Set(state.songs.filter((song) => song.kind === "library").map((song) => song.id));
    els.restoreLibrary.hidden = ROUND_LIBRARY.every((track) => present.has(track.id));
  }
}

function appendCreditItem(list, track) {
  const item = document.createElement("li");
  const title = document.createElement("strong");
  title.textContent = track.title;
  const detail = document.createElement("span");
  const feel = track.feel ? ` Sensación: ${track.feel}${track.bpm ? ` · ~${track.bpm} BPM` : ""}.` : "";
  detail.textContent = `${track.artist}. ${track.license}.${feel} `;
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
  list.append(item);
}

function renderCredits() {
  if (els.creditsBg) {
    els.creditsBg.innerHTML = "";
    BACKGROUND_LIBRARY.forEach((track) => appendCreditItem(els.creditsBg, track));
  }
  if (els.creditsRound) {
    els.creditsRound.innerHTML = "";
    ROUND_LIBRARY.forEach((track) => appendCreditItem(els.creditsRound, track));
  }
}

async function restoreLibrary() {
  const present = new Set(state.songs.map((song) => song.id));
  const missing = roundPlaylist().filter((song) => !present.has(song.id));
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
  const song = state.songs[index];
  if (song && state.previewSongId === song.id) stopPreview();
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
  if (name !== "setup") stopPreview({ resumeBackground: false });
  state.screen = name;
  document.body.dataset.screen = name;
  els.setup.hidden = name !== "setup";
  els.play.hidden = name !== "playing";
  els.stopped.hidden = name !== "stopped";
  syncBackgroundPlayback();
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

function bgBlocked() {
  return state.screen === "playing" || state.alarming || Boolean(state.previewSongId);
}

function setPreviewButtonContent(button, playing) {
  if (playing) {
    const icon = document.createElement("span");
    icon.className = "bg-pause-icon";
    icon.setAttribute("aria-hidden", "true");
    button.replaceChildren(icon);
    button.setAttribute("aria-label", "Detener");
  } else {
    button.textContent = "▶";
    button.setAttribute("aria-label", "Escuchar");
  }
}

function updatePreviewButtons() {
  els.songList.querySelectorAll("[data-preview-id]").forEach((button) => {
    setPreviewButtonContent(button, button.dataset.previewId === state.previewSongId);
  });
}

function stopPreview({ resumeBackground = true } = {}) {
  const wasPreviewing = Boolean(state.previewSongId);
  state.previewSongId = null;
  if (els.preview) {
    els.preview.pause();
    els.preview.removeAttribute("src");
    els.preview.load();
  }
  if (wasPreviewing) updatePreviewButtons();
  if (wasPreviewing && resumeBackground) syncBackgroundPlayback();
}

function startPreview(songId) {
  const song = state.songs.find((entry) => entry.id === songId);
  if (!song) return;
  unlockAudio();
  if (state.previewSongId) stopPreview({ resumeBackground: false });
  state.previewSongId = songId;
  const url = song.kind === "library" ? song.src : state.objectUrls.get(song.id);
  els.preview.src = url || "";
  els.preview.volume = 1;
  updatePreviewButtons();
  syncBackgroundPlayback();
  const playPromise = els.preview.play();
  if (playPromise && typeof playPromise.catch === "function") {
    playPromise.catch(() => {
      if (state.previewSongId === songId) stopPreview();
    });
  }
}

function togglePreview(songId) {
  if (state.previewSongId === songId) {
    stopPreview();
    return;
  }
  startPreview(songId);
}

function bgWantedPlaying() {
  return !state.bgMuted && state.bgWanted;
}

function bgPlaylist() {
  const library = BACKGROUND_LIBRARY.map((track) => ({
    id: track.id,
    title: track.title,
    artist: track.artist,
    kind: "library",
    file: track.file
  }));
  const uploads = state.bgUploads.map((song) => ({
    id: song.id,
    title: song.name,
    artist: song.artist || "",
    kind: "bg-upload",
    file: state.bgObjectUrls.get(song.id) || ""
  }));
  return library.concat(uploads);
}

function currentBgTrack() {
  const playlist = bgPlaylist();
  if (!playlist.length) return null;
  const index = ((state.bgIndex % playlist.length) + playlist.length) % playlist.length;
  return playlist[index];
}

function applyBgVolume() {
  els.bgMusic.volume = state.bgVolume;
  if (els.bgVolume) els.bgVolume.value = String(Math.round(state.bgVolume * 100));
}

function renderBgToggle() {
  const wanted = bgWantedPlaying();
  const playingVisible = wanted && !bgBlocked();
  let dockLabel = "Reproducir música de ambiente";
  if (wanted && bgBlocked()) {
    dockLabel = "Música de ambiente en pausa (se reanuda después)";
  } else if (wanted) {
    dockLabel = "Pausar música de ambiente";
  }
  [els.bgToggle, els.bgToggleSetup].forEach((button) => {
    if (!button) return;
    button.setAttribute("aria-pressed", wanted ? "true" : "false");
    button.classList.toggle("is-on", wanted);
  });
  if (els.bgToggle) els.bgToggle.textContent = dockLabel;
  if (els.bgToggleSetup) {
    if (playingVisible) {
      const icon = document.createElement("span");
      icon.className = "bg-pause-icon";
      icon.setAttribute("aria-hidden", "true");
      els.bgToggleSetup.replaceChildren(icon);
    } else {
      els.bgToggleSetup.textContent = "▶";
    }
    els.bgToggleSetup.setAttribute("aria-label", playingVisible ? "Pausar" : "Reproducir");
  }
}

function renderBgPlayer() {
  const track = currentBgTrack();
  if (els.bgNowPlaying) {
    els.bgNowPlaying.textContent = track
      ? (track.artist ? `${track.title} · ${track.artist}` : track.title)
      : "Ningún villancico seleccionado";
  }
  if (els.bgList) {
    els.bgList.querySelectorAll("[data-bg-index]").forEach((row) => {
      const index = Number(row.getAttribute("data-bg-index"));
      row.classList.toggle("is-current", index === state.bgIndex);
      row.setAttribute("aria-current", index === state.bgIndex ? "true" : "false");
    });
  }
  applyBgVolume();
  renderBgToggle();
}

function renderBgList() {
  if (!els.bgList) return;
  els.bgList.innerHTML = "";
  bgPlaylist().forEach((track, index) => {
    const item = document.createElement("li");
    const row = document.createElement("div");
    row.className = "song-item";
    row.dataset.bgIndex = String(index);

    const select = document.createElement("button");
    select.type = "button";
    select.className = "bg-track-select";
    const name = document.createElement("div");
    name.className = "song-name";
    name.textContent = track.artist
      ? `${index + 1}. ${track.title} · ${track.artist}`
      : `${index + 1}. ${track.title}`;
    select.append(name);
    select.addEventListener("click", () => selectBackgroundTrack(index, true));
    row.append(select);

    if (track.kind === "bg-upload") {
      const actions = document.createElement("div");
      actions.className = "song-actions";
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "✕";
      remove.setAttribute("aria-label", `Quitar ${track.title}`);
      remove.addEventListener("click", (event) => {
        event.stopPropagation();
        removeBgUpload(track.id);
      });
      actions.append(remove);
      row.append(actions);
    }

    item.append(row);
    els.bgList.append(item);
  });
  renderBgPlayer();
}

function playBackgroundTrack(index, autoplay) {
  const playlist = bgPlaylist();
  if (!playlist.length) return;
  state.bgIndex = ((index % playlist.length) + playlist.length) % playlist.length;
  const track = playlist[state.bgIndex];
  els.bgMusic.src = track.file || "";
  applyBgVolume();
  renderBgPlayer();
  if (!autoplay) return;
  const playPromise = els.bgMusic.play();
  if (playPromise && typeof playPromise.catch === "function") {
    playPromise.catch(() => {});
  }
}

async function onBgSongsChosen(event) {
  const files = Array.from(event.target.files || []);
  event.target.value = "";
  for (const file of files) {
    if (!file.type.startsWith("audio/") && !/\.(mp3|wav|ogg|m4a|aac|flac|webm)$/i.test(file.name)) {
      continue;
    }
    state.bgUploads.push({
      id: crypto.randomUUID(),
      name: file.name.replace(/\.[^.]+$/, ""),
      artist: "",
      mime: file.type || "audio/mpeg",
      kind: "bg-upload",
      blob: file
    });
  }
  refreshBgObjectUrls();
  renderBgList();
  await persistBgUploads();
}

async function removeBgUpload(id) {
  const playlist = bgPlaylist();
  const removeIndex = playlist.findIndex((track) => track.id === id);
  if (removeIndex < 0) return;
  const uploadIndex = state.bgUploads.findIndex((song) => song.id === id);
  if (uploadIndex < 0) return;

  const wasCurrent = state.bgIndex === removeIndex;
  const wasPlaying = wasCurrent && !els.bgMusic.paused;
  const wanted = bgWantedPlaying();

  state.bgUploads.splice(uploadIndex, 1);
  refreshBgObjectUrls();

  const nextPlaylist = bgPlaylist();
  if (!nextPlaylist.length) {
    state.bgIndex = 0;
    els.bgMusic.pause();
    els.bgMusic.removeAttribute("src");
    els.bgMusic.load();
    renderBgList();
    await persistBgUploads();
    return;
  }

  if (wasCurrent) {
    const nextIndex = Math.min(removeIndex, nextPlaylist.length - 1);
    const shouldPlay = wanted && wasPlaying && !bgBlocked();
    playBackgroundTrack(nextIndex, shouldPlay);
    if (wanted && !shouldPlay) renderBgPlayer();
  } else if (state.bgIndex > removeIndex) {
    state.bgIndex -= 1;
  }

  renderBgList();
  await persistBgUploads();
}

function syncBackgroundPlayback() {
  applyBgVolume();
  if (state.bgMuted || !state.bgWanted || bgBlocked()) {
    if (!els.bgMusic.paused) els.bgMusic.pause();
    renderBgPlayer();
    return;
  }
  if (!els.bgMusic.src) {
    playBackgroundTrack(state.bgIndex, true);
  } else if (els.bgMusic.paused) {
    const playPromise = els.bgMusic.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {});
    }
  }
  renderBgPlayer();
}

function enableBackgroundWanted() {
  state.bgMuted = false;
  state.bgWanted = true;
  localStorage.setItem(BG_MUTED_KEY, "0");
}

function toggleBackgroundMusic() {
  unlockAudio();
  if (state.bgMuted || !state.bgWanted) {
    enableBackgroundWanted();
    if (!els.bgMusic.src) playBackgroundTrack(state.bgIndex, false);
    syncBackgroundPlayback();
    return;
  }
  state.bgMuted = true;
  state.bgWanted = false;
  localStorage.setItem(BG_MUTED_KEY, "1");
  els.bgMusic.pause();
  renderBgPlayer();
}

function selectBackgroundTrack(index, play) {
  unlockAudio();
  if (play) enableBackgroundWanted();
  const shouldPlay = play && bgWantedPlaying() && !bgBlocked();
  playBackgroundTrack(index, shouldPlay);
  if (play) syncBackgroundPlayback();
  else renderBgPlayer();
}

function stepBackgroundTrack(delta) {
  if (!bgPlaylist().length) return;
  selectBackgroundTrack(state.bgIndex + delta, true);
}

function onBgVolumeInput() {
  const value = Number(els.bgVolume.value);
  state.bgVolume = Number.isFinite(value) ? Math.min(1, Math.max(0, value / 100)) : BG_VOLUME_DEFAULT;
  localStorage.setItem(BG_VOLUME_KEY, String(state.bgVolume));
  applyBgVolume();
}

function onBackgroundEnded() {
  if (state.bgMuted || !state.bgWanted || bgBlocked()) return;
  playBackgroundTrack(state.bgIndex + 1, true);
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
  if (!els.music.paused) {
    els.music.volume = 0.25;
  }
  syncBackgroundPlayback();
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
  els.music.volume = 1;
  syncBackgroundPlayback();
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

function pickRoundStartIndex() {
  const n = state.songs.length;
  if (n <= 1) return 0;
  const avoid = state.lastRoundStartSongIndex;
  if (avoid < 0 || avoid >= n) {
    return Math.floor(Math.random() * n);
  }
  return (avoid + 1 + Math.floor(Math.random() * (n - 1))) % n;
}

function beginRound() {
  if (!state.songs.length) return;
  stopPreview({ resumeBackground: false });
  unlockAudio();
  state.roundIndex += 1;
  state.roundStartedAt = Date.now();
  state.stopAt = state.roundStartedAt + pickStopDelayMs();
  state.holdStartedAt = state.roundStartedAt;
  state.alarmArmedAt = state.roundStartedAt;
  const startIndex = pickRoundStartIndex();
  state.lastRoundStartSongIndex = startIndex;
  state.songIndex = startIndex;
  silenceAlarm();
  els.roundNumber.textContent = String(state.roundIndex);
  els.elapsed.textContent = "0:00";
  els.music.volume = 1;
  updateHoldUi(0);
  showScreen("playing");
  playSongAt(startIndex);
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
      ? "Quien tiene el regalo queda fuera"
      : "Quien lo tiene se queda con el regalo";
    els.stoppedDetail.textContent = "La música se detuvo en un momento al azar. Nadie veía cuándo iba a parar.";
  } else {
    els.stoppedTitle.textContent = "Ronda terminada";
    els.stoppedDetail.textContent = "La ronda se detuvo a mano. Puedes ajustar los tiempos y seguir.";
  }

  els.layerCount.textContent = "";
  applySettingsToForm();
  showScreen("stopped");
}

function snapshot() {
  return {
    screen: state.screen,
    settings: { ...state.settings },
    songCount: state.songs.length,
    songIndex: state.songIndex,
    lastRoundStartSongIndex: state.lastRoundStartSongIndex,
    currentSong: state.songs[state.songIndex] ? state.songs[state.songIndex].name : "",
    roundStartedAt: state.roundStartedAt,
    stopAt: state.stopAt,
    plannedStopMs: state.stopAt - state.roundStartedAt,
    holdStartedAt: state.holdStartedAt,
    alarming: state.alarming,
    musicPaused: els.music.paused,
    musicTime: els.music.currentTime,
    musicSrc: els.music.currentSrc || els.music.src,
    bgMuted: state.bgMuted,
    bgWanted: state.bgWanted,
    bgVolume: state.bgVolume,
    bgIndex: state.bgIndex,
    bgTrack: currentBgTrack() ? currentBgTrack().title : "",
    bgPaused: els.bgMusic.paused,
    bgSrc: els.bgMusic.currentSrc || els.bgMusic.src,
    bgUploadCount: state.bgUploads.length,
    roundLibrarySize: ROUND_LIBRARY.length,
    backgroundLibrarySize: BACKGROUND_LIBRARY.length,
    backgroundPlaylistSize: bgPlaylist().length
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
if (els.bgSongInput) els.bgSongInput.addEventListener("change", onBgSongsChosen);
els.restoreLibrary.addEventListener("click", restoreLibrary);
els.mainAction.addEventListener("click", beginRound);
els.mainActionNext.addEventListener("click", beginRound);
els.mainActionPlay.addEventListener("click", (event) => {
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
els.bgMusic.addEventListener("ended", onBackgroundEnded);
els.preview.addEventListener("ended", () => stopPreview());
els.bgToggle.addEventListener("click", toggleBackgroundMusic);
if (els.bgToggleSetup) els.bgToggleSetup.addEventListener("click", toggleBackgroundMusic);
if (els.bgPrev) els.bgPrev.addEventListener("click", () => stepBackgroundTrack(-1));
if (els.bgNext) els.bgNext.addEventListener("click", () => stepBackgroundTrack(1));
if (els.bgVolume) els.bgVolume.addEventListener("input", onBgVolumeInput);

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.screen === "playing") {
    requestWakeLock();
  }
});

bindSettings();
applySettingsToForm();
showScreen("setup");
renderCredits();
renderBgList();
playBackgroundTrack(state.bgIndex, false);
loadSongs().catch(() => {
  els.songCount.textContent = "No se pudieron leer las canciones guardadas";
});
loadBgUploads().catch(() => {});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

Object.defineProperty(window, "NavidadParcel", {
  get: snapshot
});
