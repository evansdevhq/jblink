const C='jblink-admin-v53-webapp-voice';
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(['./','./index.html','./manifest.json','../icon-192.png','../icon-512.png','../order-voice-confirm-order.mp3'])));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('jblink-admin-')&&k!==C).map(k=>caches.delete(k)))).then(()=>clients.claim()))});
self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;var u=new URL(e.request.url);if(u.origin!==self.location.origin)return;e.respondWith(fetch(e.request,{cache:'no-store'}).then(r=>{if(r&&r.ok){var cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp))}return r}).catch(()=>caches.open(C).then(c=>c.match(e.request,{ignoreSearch:true})).then(hit=>hit||caches.match('./index.html'))))});
self.addEventListener('push',function(event){
  var p={};try{p=event.data?event.data.json():{};}catch(e){p={body:event.data?event.data.text():''};}
  var title=p.title||'Order from a customer';
  var body=p.body||'J-Blink. Confirm order.';
  var data={url:'./',title:title,body:body};
  event.waitUntil(self.registration.showNotification(title,{body:body,icon:'../icon-192.png',badge:'../icon-192.png',tag:p.tag||'jblink-order',renotify:true,silent:false,vibrate:[700,250,700,250,700],data:data})
    .catch(function(){return self.registration.showNotification(title,{body:body,tag:'jblink-order',data:data});})
    .then(function(){return self.clients.matchAll({type:'window',includeUncontrolled:true});})
    .then(function(clients){clients.forEach(function(c){try{c.postMessage({type:'jblink-order-notification',title:title,body:body});}catch(e){}});}));
});
self.addEventListener('notificationclick',function(event){
  event.notification.close();
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(function(clients){
    for(var i=0;i<clients.length;i++){var c=clients[i];if(c.url.indexOf('/admin/')>=0&&'focus'in c){c.postMessage({type:'jblink-order-notification'});return c.focus();}}
    return self.clients.openWindow('./');
  }));
});
