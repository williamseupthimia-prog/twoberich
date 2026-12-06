const CACHE='twoberich-shell-v30';
const ASSETS=['./','./index.html','./manifest.json','./icon.svg','./strategy-engine.js?v=8','./market.js?v=14','./chart.js?v=13','./terminal-ui.js?v=1','./mt5-bridge-client.js?v=1','./src/detectors/liquidity-sweep.js?v=3','./src/detectors/market-structure.js?v=2','./src/detectors/fair-value-gap.js?v=2','./src/engine/confirmation-engine.js?v=2'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{if(event.request.method==='GET'){event.respondWith(caches.match(event.request).then(cached=>cached||fetch(event.request).then(response=>{const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(event.request,copy));return response})))}});
