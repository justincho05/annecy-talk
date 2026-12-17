self.addEventListener('push', (e) => {
  const msg = e.data.json();
  e.waitUntil(
    (async () => {
      await self.registration.showNotification(msg.title, { body: msg.text, icon: '/media/logo.png' });
      if (msg.proof)
        await fetch('/push', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json', 'x-annecy': '1' },
          body: JSON.stringify({ op: 'received', proof: msg.proof }),
        });
    })(),
  );
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(clients.openWindow('/'));
});
