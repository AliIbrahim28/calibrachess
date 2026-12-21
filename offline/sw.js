// calibrachess service worker: makes the whole app work offline after one visit.
//
// offline/plugin.ts fills in the two constants at build time. Every build gets
// its own cache holding one matching set of files: the page, its code, the
// engine and the puzzles.
const VERSION = '__VERSION__';
const FILES = __FILES__;

const CACHE_PREFIX = 'calibrachess-';
const CACHE_NAME = CACHE_PREFIX + VERSION;
const NETWORK_WAIT_MS = 4000;

/** Files here don't depend on who asks, whatever `Vary` header a host adds. */
const ANY_VARIANT = { ignoreVary: true };

/** Built files have their content hash in the name, so a copy never goes stale. */
const isHashed = (path) => path.startsWith('/assets/');

async function store(cache, path) {
  if (isHashed(path)) {
    const copy = await caches.match(path, ANY_VARIANT);
    if (copy) {
      await cache.put(path, copy);
      return;
    }
  }
  // `no-cache` asks the server whether the browser's copy is still current.
  const response = await fetch(path, { cache: isHashed(path) ? 'default' : 'no-cache' });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  await cache.put(path, response);
}

// A new version waits for the old one's tabs to close (no skipWaiting), so an
// open tab keeps the files it was built with. If any file fails, the install
// fails as a whole and the browser tries again on a later visit.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => Promise.all(FILES.map((path) => store(cache, path)))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter(
              (name) =>
                name !== CACHE_NAME &&
                (name.startsWith(CACHE_PREFIX) || name.startsWith('chess-coach-offline')),
            )
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** The newest page from the network, or the saved one when that is slow or offline. */
async function openPage(request) {
  const saved = await caches.match('/index.html', { ...ANY_VARIANT, cacheName: CACHE_NAME });
  const fresh = fetch(request);
  if (!saved) return fresh;
  const tooSlow = new Promise((resolve) => {
    setTimeout(() => resolve(null), NETWORK_WAIT_MS);
  });
  const response = await Promise.race([fresh.catch(() => null), tooSlow]);
  return response && response.ok ? response : saved;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  // Only this site's own files: never Gemini, Chess.com or Lichess.
  if (new URL(request.url).origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(openPage(request));
    return;
  }
  event.respondWith(caches.match(request, ANY_VARIANT).then((saved) => saved || fetch(request)));
});
