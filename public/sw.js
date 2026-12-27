self.addEventListener('push',event=>{
  let data={};
  try { data=event.data.json(); } catch {}
  event.waitUntil(self.registration.showNotification(data.title || 'sanchocash',{
    body:data.body || 'Время пополнить копилку',icon:'/icon-192.png',tag:data.tag
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const windows=await clients.matchAll({type:'window',includeUncontrolled:true});
    return windows.length ? windows[0].focus() : clients.openWindow('/');
  })());
});
