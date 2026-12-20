const C='jblink-v15-stay-logged-in';self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(['./','./index.html','./manifest.json'])));self.skipWaiting()});self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>clients.claim()))});self.addEventListener('fetch',e=>{e.respondWith(fetch(e.request).catch(()=>caches.match(e.request)))});

/* JBLINK order push: rings even when the app is closed (phone sound
   settings still apply; silent/DND cannot be overridden). */
self.addEventListener('push',function(event){
  var p={}; try{p=event.data?event.data.json():{};}catch(e){p={body:event.data?event.data.text():''};}
  var title=p.title||'Order from a customer';
  var show=self.registration.showNotification(title,{
    body:p.body||'JBLINK, please confirm order. Tap to open JBLINK Admin.',
    icon:'icon-192.png',badge:'icon-192.png',tag:p.tag||'jblink-order',
    renotify:true,requireInteraction:true,silent:false,vibrate:[700,250,700,250,700,250,700,250,700,250,700],actions:[{action:'accept',title:'Accept / Attend'},{action:'view',title:'Open Orders'}],
    timestamp:p.timestamp||Date.now(),data:{url:p.url||'./#/admin',title:title,body:p.body||''}
  });
  /* If JBLINK is open, also start the human voice immediately. */
  var tell=self.clients.matchAll({type:'window',includeUncontrolled:true})
    .then(function(clients){clients.forEach(function(c){
      c.postMessage({type:'jblink-order-notification',title:title,body:p.body||''});});})
    .catch(function(){});
  var badge=(self.navigator&&self.navigator.setAppBadge)?
    self.navigator.setAppBadge(1).catch(function(){}):Promise.resolve();
  event.waitUntil(Promise.all([show,tell,badge]));
});
self.addEventListener('notificationclick',function(event){
  event.notification.close(); if(self.navigator&&self.navigator.clearAppBadge)self.navigator.clearAppBadge().catch(function(){});
  var target=new URL(((event.notification.data||{}).url||'./#/admin')+(event.action==='accept'?'?attend=1':''),self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(function(clients){
    for(var i=0;i<clients.length;i++){var c=clients[i];
      if(c.url.startsWith(self.registration.scope)&&'focus'in c){
        if('navigate'in c)c.navigate(target).catch(function(){});
        c.postMessage({type:'jblink-order-notification',title:(event.notification.data||{}).title||'',body:(event.notification.data||{}).body||''});return c.focus();}}
    return self.clients.openWindow(target);
  }));
});

/* If the push subscription rotates/expires, resubscribe immediately
   with the same public key and ask open pages to re-register it. */
self.addEventListener('pushsubscriptionchange',function(event){
  var key='BBxk_TNVYO7-i_T8d47jBWDZ--1BpQjtcELjpXBrrk5_RsDos5kV_8PKuZM4Mf1lrZBy48n5wZOhRjGFwVY173Q';
  function u8(str){var pad='='.repeat((4-str.length%4)%4);
    var b=(str+pad).replace(/-/g,'+').replace(/_/g,'/');
    var raw=atob(b),out=new Uint8Array(raw.length);
    for(var i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);return out;}
  event.waitUntil(self.registration.pushManager.subscribe(
    {userVisibleOnly:true,applicationServerKey:u8(key)})
    .then(function(){return self.clients.matchAll({type:'window',includeUncontrolled:true});})
    .then(function(clients){clients.forEach(function(c){
      c.postMessage({type:'jblink-push-resubscribed'});});})
    .catch(function(){}));
});
