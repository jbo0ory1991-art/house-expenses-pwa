const CACHE = 'house-expenses-v30';
const SHELL = ['./', './index.html', './styles.css', './app.js', './offline.js', './snapshot.js', './voice.js', './typecheck.js', './search.js', './measurements.js', './config.js', './vendor/supabase.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// الفتح الفوري: هيكل التطبيق من الذاكرة أولاً دائماً، وتحديث الملفات
// يجري بالخلفية ويظهر بالفتحة التالية بلا تعطيل الفتحة الحالية.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // طلبات تثبيت نسخة جديدة تجلب طازجة دائماً حتى لا تُنسخ ملفات قديمة.
  if (event.request.cache === 'reload' || event.request.cache === 'no-store') return;
  event.respondWith((async () => {
    const cached = await caches.match(event.request, { ignoreSearch: true });
    const network = fetch(event.request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
      }
      return response;
    }).catch(() => null);
    if (cached) {
      event.waitUntil(network);
      return cached;
    }
    const response = await network;
    if (response) return response;
    return caches.match('./index.html');
  })());
});
