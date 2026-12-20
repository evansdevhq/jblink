const C='jblink-v10-order-popups';self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(['./','./index.html','./manifest.json'])));self.skipWaiting()});self.addEventListener('activate',e=>{e.waitUntil(clients.claim())});self.addEventListener('fetch',e=>{e.respondWith(fetch(e.request).catch(()=>caches.match(e.request)))});

/* JBLINK order push: rings even when the app is closed (phone sound
   settings still apply; silent/DND cannot be overridden). */
self.addEventListener('push',function(event){
  var p={}; try{p=event.data?event.data.json():{};}catch(e){p={body:event.data?event.data.text():''};}
  var title=p.title||'Order from a customer';
  event.waitUntil(self.registration.showNotification(title,{
    body:p.body||'JBLINK, confirm order. Tap to open JBLINK Admin.',
    icon:'icon-192.png',badge:'icon-192.png',tag:p.tag||'jblink-order',
    renotify:true,requireInteraction:true,vibrate:[500,200,500,200,500,200,500,200,500],actions:[{action:'accept',title:'Accept / Attend'}],
    timestamp:p.timestamp||Date.now(),data:{url:p.url||'./#/admin',title:title,body:p.body||''}
  }));
});
self.addEventListener('notificationclick',function(event){
  event.notification.close();
  var target=new URL(((event.notification.data||{}).url||'./#/admin')+(event.action==='accept'?'?attend=1':''),self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(function(clients){
    for(var i=0;i<clients.length;i++){var c=clients[i];
      if(c.url.startsWith(self.registration.scope)&&'focus'in c){
        if('navigate'in c)c.navigate(target).catch(function(){});
        c.postMessage({type:'jblink-order-notification',title:(event.notification.data||{}).title||'',body:(event.notification.data||{}).body||''});return c.focus();}}
    return self.clients.openWindow(target);
  }));
});
