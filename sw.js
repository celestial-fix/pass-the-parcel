const CACHE = "navidad-parcel-shell-v9";
const SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./library.js",
  "./app.js",
  "./manifest.webmanifest",
  "./icon.svg",
  "./music/hark-the-herald-angels-sing.mp3",
  "./music/deck-the-halls.mp3",
  "./music/joy-to-the-world.mp3",
  "./music/good-king-wenceslaus.mp3",
  "./music/angels-we-have-heard-on-high.mp3",
  "./music/here-we-come-a-wassailing.mp3",
  "./music/o-tannenbaum.mp3",
  "./music/a-la-nanita-nana.mp3",
  "./music/silent-night.mp3",
  "./music/jingle-bells.mp3",
  "./music/we-wish-you-a-merry-christmas.mp3",
  "./music/pat-a-pan.mp3",
  "./music/auld-lang-syne.mp3",
  "./music/trois-anges-sont-venus-ce-soir.mp3",
  "./music/rounds/wakka-wakka.mp3",
  "./music/rounds/going-bananas.mp3",
  "./music/rounds/managing-mischief.mp3",
  "./music/rounds/holiday-weasel.mp3",
  "./music/rounds/krampuss-workshop.mp3",
  "./music/rounds/comic-game-loop-mischief.mp3",
  "./music/rounds/bebop-for-joey.mp3",
  "./music/rounds/spring-chicken.mp3",
  "./music/rounds/fright-night-twist.mp3",
  "./music/rounds/city-run.mp3",
  "./music/rounds/bar-brawl.mp3",
  "./music/rounds/funshine.mp3",
  "./music/rounds/stereotype-news.mp3",
  "./music/rounds/and-just-like-that.mp3"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(event.request).then((response) => {
      if (response && response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
      }
      return response;
    }).catch(() => caches.match(event.request).then((cached) => cached || caches.match("./index.html")))
  );
});
