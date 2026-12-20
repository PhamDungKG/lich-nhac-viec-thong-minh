const CACHE_NAME = 'lich-nhac-viec-beta-v12';
const OFFLINE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './privacy.html',
  './css/styles.css?v=beta10',
  './fonts/be-vietnam-pro.css',
  './fonts/be-vietnam-pro-vietnamese-400-normal.woff2',
  './fonts/be-vietnam-pro-latin-ext-400-normal.woff2',
  './fonts/be-vietnam-pro-latin-400-normal.woff2',
  './fonts/be-vietnam-pro-vietnamese-500-normal.woff2',
  './fonts/be-vietnam-pro-latin-ext-500-normal.woff2',
  './fonts/be-vietnam-pro-latin-500-normal.woff2',
  './fonts/be-vietnam-pro-vietnamese-600-normal.woff2',
  './fonts/be-vietnam-pro-latin-ext-600-normal.woff2',
  './fonts/be-vietnam-pro-latin-600-normal.woff2',
  './fonts/be-vietnam-pro-vietnamese-700-normal.woff2',
  './fonts/be-vietnam-pro-latin-ext-700-normal.woff2',
  './fonts/be-vietnam-pro-latin-700-normal.woff2',
  './fonts/be-vietnam-pro-vietnamese-800-normal.woff2',
  './fonts/be-vietnam-pro-latin-ext-800-normal.woff2',
  './fonts/be-vietnam-pro-latin-800-normal.woff2',
  './vendor/xlsx.full.min.js',
  './vendor/tesseract.min.js',
  './js/lunar-wisdom.js?v=beta10',
  './js/native-bridge.js?v=beta10',
  './js/local-engine.js?v=beta10',
  './js/tiet-grid-scanner.js?v=beta10',
  './js/image-schedule-scanner.js?v=beta10',
  './js/schedule-parser.js?v=beta10',
  './js/schedule-import.js?v=beta10',
  './js/period-settings.js?v=beta10',
  './css/schedule-import.css?v=beta10',
  './vendor/pdfjs/pdf.min.js',
  './vendor/pdfjs/pdf.worker.min.js',
  './vendor/tesseract/worker.min.js',
  './vendor/tesseract/lang/vie.traineddata.gz',
  './js/news-clock.js?v=beta10',
  './js/app.js?v=beta10',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/lucky/lucky_maivang.jpg',
  './assets/lucky/lucky_sailboat.jpg',
  './assets/lucky/lucky_lotus.jpg',
  './assets/lucky/lucky_koi.jpg',
  './assets/lucky/lucky_tunghac.jpg',
  './assets/lucky/lucky_clover.jpg',
  './assets/lucky/lucky_trucdang.jpg',
  './assets/lucky/lucky_04_blossom.jpg',
  './assets/lucky/lucky_05_mountains.jpg',
  './assets/lucky/lucky_06_oceansunrise.jpg',
  './assets/lucky/lucky_07_waterfall.jpg',
  './assets/lucky/lucky_08_sunflower.jpg',
  './assets/lucky/lucky_11_goldensunrise.jpg',
  './assets/lucky/lucky_14_dawnflight.jpg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(OFFLINE_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  // Chỉ lưu bộ nhớ đệm tệp của app; tin tức (trang khác) luôn lấy mới từ mạng
  if (new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(event.request)
      .then((resp) => {
        const clone = resp.clone();
        caches.open(CACHE_NAME).then((c) => c.put(event.request, clone)).catch(() => {});
        return resp;
      })
      .catch(() => caches.match(event.request))
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './?autovoice=1';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.focus();
          client.postMessage({ type: 'SPEAK_NOW', speech: event.notification.data && event.notification.data.speech });
          return;
        }
      }
      if (clients.openWindow) return clients.openWindow(targetUrl);
    })
  );
});
