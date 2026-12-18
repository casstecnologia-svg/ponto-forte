// Ponto Forte — service worker só para notificações (não guarda páginas em cache:
// o registro de ponto sempre precisa de internet, sem falso sucesso).
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('push', (evento) => {
  let d = {}
  try { d = evento.data ? evento.data.json() : {} } catch { d = {} }
  evento.waitUntil(self.registration.showNotification(d.titulo || 'Ponto Forte', {
    body: 'Toque para abrir',
    icon: '/icone.svg',
    badge: '/icone.svg',
    data: { link: d.link || '/' },
    tag: d.link || 'ponto-forte',
  }))
})

self.addEventListener('notificationclick', (evento) => {
  evento.notification.close()
  const destino = new URL(evento.notification.data?.link || '/', self.location.origin).href
  evento.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((janelas) => {
    for (const j of janelas) if ('focus' in j) { j.navigate(destino); return j.focus() }
    return self.clients.openWindow(destino)
  }))
})
