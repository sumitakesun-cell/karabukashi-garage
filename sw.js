// 電波がなくても遊べるようにする。ふだんはネットの新しい版を使い、つながらない時だけためた版を出す。
// 同じ github.io のほかのアプリと置き場所を共有しているので、消すのは自分の名前（karabukashi-）の分だけ。
const CACHE = 'karabukashi-v1', FILES = ['./', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('karabukashi-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  const font = /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname); if (u.origin !== location.origin && !font) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), old = await c.match(key);
    if (font && old) return old;
    try {
      const stop = new AbortController(), t = old && setTimeout(() => stop.abort(), 4000); // 電波が弱い時は4秒であきらめる
      const r = await fetch(e.request.mode === 'navigate' ? u.href : e.request, { signal: stop.signal, cache: font ? 'default' : 'no-cache' }); clearTimeout(t);
      if (r.ok || r.type === 'opaque') e.waitUntil(c.put(key, r.clone())); else if (old) return old;
      return r;
    } catch (err) { if (old) return old; throw err; }
  })());
});
