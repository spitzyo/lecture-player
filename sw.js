/* Lecture Player: keeps a copy of the page in the browser, so the online player also opens without internet.
   Online, the page comes fresh from the site each time and the copy is updated with it.
   Offline, or when the site takes longer than WAIT_MS to answer, the kept copy opens instead.
   If the site says the page is gone (404 or 410), the copy and this worker are removed, so nothing lingers.
   Only the files in FILES pass through here. Videos never do: the page reads them straight from your own folders. */
const SCOPE=self.registration.scope;
const CACHE='lp-page:'+SCOPE;                 // one copy for each place the player is served from
const FILES=['./','assets/manifest.webmanifest','assets/icon-180.png','assets/icon-192.png','assets/icon-512.png'];
const KEEP=new Set(FILES.map(f=>new URL(f,SCOPE).href));
const WAIT_MS=3000;

self.addEventListener('install',e=>{
  e.waitUntil(caches.open(CACHE)
    .then(c=>c.addAll(FILES.map(f=>new Request(new URL(f,SCOPE),{cache:'reload'}))))
    .then(()=>self.skipWaiting()));
});
// On taking over, drop anything kept that is no longer in FILES (such as files that moved).
self.addEventListener('activate',e=>e.waitUntil(caches.open(CACHE)
  .then(c=>c.keys().then(ks=>Promise.all(ks.filter(r=>!KEEP.has(r.url)).map(r=>c.delete(r)))))
  .then(()=>self.clients.claim())));

// The address a request is kept under: index.html and any ?query count as the page itself. null: not ours to keep.
function keyFor(req){
  const u=new URL(req.url); u.search=''; u.hash='';
  const k=u.href===SCOPE+'index.html'?SCOPE:u.href;
  return KEEP.has(k)?k:null;
}

self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET') return;
  const key=keyFor(e.request);
  if(!key) return;                            // everything else goes to the network as usual
  const net=fetch(key,{cache:'no-cache'});    // no-cache: ask the site whether the page changed, so a new version shows at once
  const saved=net.then(r=>{
    if(key===SCOPE && (r.status===404 || r.status===410))   // the page was taken down: forget it
      return caches.delete(CACHE).then(()=>self.registration.unregister());
    if(!r.ok) return;
    const copy=r.clone();
    return caches.open(CACHE).then(c=>c.put(key,copy));
  }).catch(()=>{});
  e.waitUntil(saved);
  e.respondWith(answer(key,net));
});

async function answer(key,net){
  const copy=await (await caches.open(CACHE)).match(key);
  if(!copy) return net;                       // nothing kept yet: wait for the site
  const slow=new Promise(res=>setTimeout(()=>res(copy),WAIT_MS));
  return Promise.race([net.then(r=>(r.ok||r.status===404||r.status===410)?r:copy,()=>copy),slow]);
}
