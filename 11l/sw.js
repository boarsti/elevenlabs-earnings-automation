// Service Worker fuer die Badge-Zahl aufs App-Icon.
// Der Push von push-cron.php kommt ohne Payload rein; wir holen hier selbst die
// aktuellen Zahlen (Cookie wird bei same-origin fetch mitgeschickt) und setzen
// Badge + eine kurze Mitteilung (iOS verlangt pro Push eine sichtbare Mitteilung).

self.addEventListener('install', (e) => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

async function currentWeek() {
  try {
    const r = await fetch('11l.php', { credentials: 'include', cache: 'no-store' });
    if (!r.ok) return null;
    const d = await r.json();
    const fx = typeof d.fxRateUsdEur === 'number' ? d.fxRateUsdEur : null;
    if (d && typeof d.thisWeekUsdNet === 'number' && fx) {
      return {
        wk: d.thisWeekUsdNet * fx,
        avg: typeof d.avgDailyUsd === 'number' ? d.avgDailyUsd * fx : null,
      };
    }
  } catch (e) { /* offline / kein Login */ }
  return null;
}

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    const c = await currentWeek();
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
