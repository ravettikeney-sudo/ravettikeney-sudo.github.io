const CACHE='weld-a4-v3',ASSETS=['./','./index.html','./engine.js?v=3','./app.js?v=3','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'],OCR='weld-a4-ocr-v1';
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('weld-a4-')&&k!==CACHE&&k!==OCR).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);if(r.method!=='GET')return;
 const local=r.url.startsWith(self.registration.scope),ocr=u.hostname==='cdn.jsdelivr.net'&&(u.pathname.includes('/tesseract.js@')||u.pathname.includes('/tesseract.js-core@')||u.pathname.includes('/@tesseract.js-data/'));if(!local&&!ocr)return;
 e.respondWith(caches.open(local?CACHE:OCR).then(async c=>{const old=await c.match(r);if(local&&r.mode==='navigate'){try{const res=await fetch(r);if(res.ok)await c.put(r,res.clone());return res}catch{return old||c.match('./')}}if(old)return old;const res=await fetch(r);if(res.ok||res.type==='opaque')await c.put(r,res.clone());return res}))});
