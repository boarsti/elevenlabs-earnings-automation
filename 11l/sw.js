// Service Worker fuer die Badge-Zahl aufs App-Icon.
// Der Push von push-cron.php kommt ohne Payload rein.
//
// WICHTIG (iOS): Auf jeden Push MUSS unverzueglich eine sichtbare Mitteilung
// folgen. Zeigt der Service Worker keine (weil ein Fetch haengt oder scheitert),
// wertet iOS den Push als "still" und kappt nach wenigen Malen die Zustellung
// fuer die ganze PWA.
//
// ab v5: die Zahl kommt aus badge.php (liest nur .subs/_state.json, < 100 ms)
// statt aus 11l.php (Umweg ueber Google Apps Script war zu langsam -> lief in
// den Timeout -> "Neue Zahlen verfuegbar" statt Badge, Nutzer-Beobachtung
// 02.09.2026, 22:13). Ablauf:
//   1. badge.php mit hartem Timeout holen (Race bei 5 s).
//   2. Mitteilung IMMER anzeigen - mit echter Zahl wenn da, sonst generisch.
//   3. setAppBadge nur best-effort obendrauf.

const SW_VERSION = 'v5';

self.addEventListener('install', (e) => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

async function currentWeekEur() {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    let r;
    try {
      r = await fetch('badge.php', { credentials: 'include', cache: 'no-store', signal: ctrl.signal });
    } finally {
      clearTimeout(t);
    }
    if (!r.ok) return null;
    const d = await r.json();
    return (d && typeof d.eur === 'number') ? d.eur : null;
  } catch (e) { /* offline / kein Login / Timeout */ }
  return null;
}

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    // Zahl holen, aber nach spaetestens 5 s weitermachen - die Mitteilung
    // darf nicht auf einen haengenden Fetch warten.
    const n = await Promise.race([
      currentWeekEur(),
      new Promise((resolve) => setTimeout(() => resolve(null), 5000)),
    ]);

    let body = 'Neue Zahlen verfügbar';
    if (typeof n === 'number') {
      body = 'Diese KW: ' + n + ' €';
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
