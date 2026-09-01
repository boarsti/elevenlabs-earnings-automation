// Service Worker fuer die Badge-Zahl aufs App-Icon.
// Der Push von push-cron.php kommt ohne Payload rein.
//
// WICHTIG (iOS): Auf jeden Push MUSS unverzueglich eine sichtbare Mitteilung
// folgen. Zeigt der Service Worker keine (weil ein Fetch haengt oder scheitert),
// wertet iOS den Push als "still" und kappt nach wenigen Malen die Zustellung
// fuer die ganze PWA. Deshalb ab v4:
//   1. Die aktuellen Zahlen nur mit hartem Timeout holen (max ~4 s bis zur
//      Mitteilung, der Fetch selbst bricht spaetestens nach 8 s ab).
//   2. Die Mitteilung wird IMMER angezeigt - mit echter Zahl, wenn sie
//      rechtzeitig da war, sonst generisch.
//   3. Badge (setAppBadge) nur best-effort obendrauf.

const SW_VERSION = 'v4';

self.addEventListener('install', (e) => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

async function currentWeek() {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    let r;
    try {
      r = await fetch('11l.php', { credentials: 'include', cache: 'no-store', signal: ctrl.signal });
    } finally {
      clearTimeout(t);
    }
    if (!r.ok) return null;
    const d = await r.json();
    const fx = typeof d.fxRateUsdEur === 'number' ? d.fxRateUsdEur : null;
    if (d && typeof d.thisWeekUsdNet === 'number' && fx) {
      return {
        wk: d.thisWeekUsdNet * fx,
        avg: typeof d.avgDailyUsd === 'number' ? d.avgDailyUsd * fx : null,
      };
    }
  } catch (e) { /* offline / kein Login / Timeout */ }
  return null;
}

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    // Zahlen holen, aber nach spaetestens 4 s weitermachen - die Mitteilung
    // darf nicht auf einen langsamen Fetch warten.
    const c = await Promise.race([
      currentWeek(),
      new Promise((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);

    let body = 'Neue Zahlen verfügbar';
    if (c) {
      const n = Math.round(c.wk);
      body = 'Diese KW: ' + n + ' €' + (c.avg !== null ? '  ·  Ø/Tag ' + Math.round(c.avg) + ' €' : '');
      if ('setAppBadge' in self.navigator) {
        try { await self.navigator.setAppBadge(n); } catch (e) {}
      }
    }

    await self.registration.showNotification('11l', {
      body,
      tag: '11l-daily',
      renotify: true,
      icon: 'icon-192.png',
      badge: 'icon-192.png',
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.indexOf('/11l/') !== -1 && 'focus' in w) return w.focus();
    }
    if (self.clients.openWindow) return self.clients.openWindow('./');
  })());
});
