// Service worker du portail installable (plugin « Application installable »). Minimal : une page
// « portail injoignable » quand la navigation echoue hors connexion, et les notifications web des modules
// (push.ts du coeur). Aucune donnee du portail n'est gardee en cache : un portail de pilotage doit montrer
// l'etat reel ou rien.
const OFFLINE_URL = '/pwa/offline.html';
const CACHE = 'portal-offline-v1';

/** Icone des notifications : celle de l'application. */
const ICON = '/pwa/icon-192.png';
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
/** Une page du portail (chemin commencant par un seul /), sinon l'accueil. */
const pageOf = (v: unknown): string => {
  const u = isObj(v) ? v.url : undefined;
  return typeof u === 'string' && u.startsWith('/') && !u.startsWith('//') ? u : '/';
};
function readPush(d: PushMessageData | null): { title: string; body: string; url: string } {
  let v: unknown = null;
  try { v = d?.json(); } catch { v = null; }
  const title = isObj(v) && typeof v.title === 'string' && v.title ? v.title : 'ISNO';
  const body = isObj(v) && typeof v.body === 'string' ? v.body : '';
  return { title, body, url: pageOf(v) };
}

const isServiceWorker = (g: unknown): g is ServiceWorkerGlobalScope =>
  typeof g === 'object' && g !== null && 'registration' in g && 'clients' in g;

// les proprietes on* portent le type exact de chaque evenement (installation, activation, requete)
if (isServiceWorker(self)) {
  const sw = self;
  sw.oninstall = (e) => {
    e.waitUntil(caches.open(CACHE).then((c) => c.add(OFFLINE_URL)).then(() => sw.skipWaiting()));
  };
  sw.onactivate = (e) => {
    e.waitUntil(caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => sw.clients.claim()));
  };
  // notification web : titre, texte et page a ouvrir, deja bornes par le portail ; une charge illisible
  // montre quand meme une notification (le navigateur l'exige d'une reception)
  sw.onpush = (e) => {
    const n = readPush(e.data);
    e.waitUntil(sw.registration.showNotification(n.title, { body: n.body, data: { url: n.url }, icon: ICON }));
  };
  sw.onnotificationclick = (e) => {
    e.notification.close();
    const url = pageOf(e.notification.data);
    e.waitUntil(sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => new URL(c.url).origin === sw.location.origin);
      return open ? open.navigate(url).then((c) => c?.focus()) : sw.clients.openWindow(url);
    }));
  };
  sw.onfetch = (e) => {
    if (e.request.mode !== 'navigate') return;   // tout le reste passe tel quel, sans cache
    e.respondWith(fetch(e.request).catch(async () => (await caches.match(OFFLINE_URL)) ?? Response.error()));
  };
}
