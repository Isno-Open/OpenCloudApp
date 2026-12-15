// Plugin integre « Statistiques Matomo », desactive par defaut. Mesure d'audience COTE SERVEUR : le
// portail previent lui-meme un serveur Matomo de chaque page vue, par un POST (API de suivi, matomo.php).
// Aucun script ni cookie dans le navigateur : rien a consentir, rien a bloquer.
//
// Reglages (ecrou) : adresse du serveur Matomo (https), identifiant du site, jeton d'envoi. Le jeton est
// un SECRET saisi par l'operateur : il n'est jamais range dans la config (que l'ecran relit et renvoie au
// navigateur) mais dans le fichier des secrets des plugins (plugin-secrets.ts), et jamais reaffiche. Le
// contrat des reglages (OpenPluginHost) ne connait de secret que CREE par le plugin, montre en lecture
// seule : le jeton passe donc par un champ texte que toForm rend toujours vide.
//
// REGLE DU PLUGIN : il ne part chez Matomo QUE
// - l'adresse d'une page vue, reduite a l'origine publique et au MOTIF DE SA ROUTE (`/boitier/[id]`, jamais
//   `/boitier/<identifiant>` : un segment variable porte un boitier, un compte, un e-mail ; et jamais la
//   query string, qui peut porter un code OAuth, un `state`, un jeton), son referent s'il vient d'un AUTRE
//   site (reduit a origine + chemin ; un referent du portail lui-meme porterait les memes segments), la
//   langue et le navigateur ;
// - les evenements du parcours de liaison Google (MATOMO_EVENT) ;
// - l'adresse IP du visiteur (cip), que Matomo anonymise selon ses propres reglages, et une empreinte du
//   jour (visitorId) qui ne se recalcule pas sans l'adresse et le navigateur.
// RIEN d'autre : ni identifiant de boitier, ni commande d'appareil, ni compte, ni e-mail, ni uid. Un ajout
// a cette liste se discute ici, pas au point d'appel.
//
// Plugin desactive, ou reglages incomplets : aucun envoi, aucun cout (pas de lecture de fichier par page).
import { createHash, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { loadConfig } from "../config.js";
import { PLUGIN_CATEGORY, SETTING_KIND, TEXT_FORMAT, type Plugin, type PluginSettings } from "../plugin-types.js";
import { setPluginSecret, storedPluginSecret } from "../plugin-secrets.js";

export const MATOMO_ID = "matomo";

/** Cles des reglages, telles que l'ecran les montre et que la config les range (le jeton excepte, range
 *  a part). Une seule definition : les champs, la lecture et les essais s'y referent. */
export const MATOMO_SETTING = { url: "url", siteId: "siteId", token: "token" } as const;

export type MatomoSettings = { url: string; siteId: number };
const URL_MAX = 500;
const SITE_ID_MAX = 1_000_000;
const TOKEN_MAX = 256;
/** Jeton d'API Matomo : des lettres et des chiffres (32 hexadecimaux aujourd'hui), sans blanc. */
const TOKEN_RE = /^[A-Za-z0-9_-]{16,256}$/;
/** Point d'entree de l'API de suivi, relatif a l'adresse du serveur. */
const TRACKER_PATH = "matomo.php";
/** Delai au-dela duquel un envoi est abandonne : une page n'attend jamais Matomo, mais une connexion
 *  pendante ne doit pas non plus s'accumuler. */
const SEND_TIMEOUT_MS = 5000;
const UA_MAX = 500, LANG_MAX = 200;
/** Empreinte du visiteur : 16 hexadecimaux, la forme que Matomo attend pour `_id`. */
const VISITOR_ID_HEX = 16;

const own = (raw: unknown, key: string): unknown =>
  raw !== null && typeof raw === "object" ? Object.getOwnPropertyDescriptor(raw, key)?.value : undefined;
const str = (raw: unknown, key: string): string => { const v = own(raw, key); return typeof v === "string" ? v.trim() : ""; };

/** Adresse du serveur : https seulement, sans query ni ancre, terminee par « / » (matomo.php s'y ajoute
 *  sans remplacer le dernier segment d'un Matomo installe dans un sous-dossier). Vide si invalide. */
function serverUrl(v: string): string {
  if (!v || v.length > URL_MAX) return "";
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" || u.username || u.password) return "";
    return `${u.origin}${u.pathname.endsWith("/") ? u.pathname : `${u.pathname}/`}`;
  } catch { return ""; }
}
/** Identifiant de site : entier strictement positif (nombre, ou chiffres seuls). 0 si invalide. */
function siteId(raw: unknown): number {
  const v = own(raw, MATOMO_SETTING.siteId);
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN;
  return Number.isInteger(n) && n > 0 && n <= SITE_ID_MAX ? n : 0;
}

/** Reglages bornes : une valeur hors forme est remplacee par du vide (adresse) ou 0 (site), jamais gardee. */
export function normalizeMatomo(raw: unknown): MatomoSettings {
  return { url: serverUrl(str(raw, MATOMO_SETTING.url)), siteId: siteId(raw) };
}
/** Le jeton saisi, s'il a la forme d'un jeton ; vide sinon (champ laisse vide : on garde l'ancien). */
export const readMatomoToken = (raw: unknown): string => {
  const v = str(raw, MATOMO_SETTING.token);
  return TOKEN_RE.test(v) ? v : "";
};

// Jeton en memoire : lu une fois dans le fichier des secrets, remplace a l'enregistrement de l'ecrou.
let token: string | null | undefined;
const currentToken = (): string | null => (token ??= storedPluginSecret(MATOMO_ID));

/** Ecran des reglages. `fromForm` range le jeton saisi a part ; la valeur qu'il rend (et que la config
 *  garde) ne le contient jamais. */
export const MATOMO_SETTINGS: PluginSettings = {
  fields: [
    { key: MATOMO_SETTING.url, kind: SETTING_KIND.text, format: TEXT_FORMAT.url, maxLength: URL_MAX, placeholder: "https://matomo.exemple.fr/",
      label: { fr: "Adresse du serveur Matomo", en: "Matomo server address" },
      hint: { fr: "En https. Le portail y envoie ses pages vues (matomo.php), depuis le serveur.", en: "Over https. The portal sends its page views there (matomo.php), from the server." } },
    { key: MATOMO_SETTING.siteId, kind: SETTING_KIND.number, min: 1, max: SITE_ID_MAX,
      label: { fr: "Identifiant du site", en: "Site ID" },
      hint: { fr: "Le numéro du site dans Matomo (Administration, Sites, Gérer).", en: "The site number in Matomo (Administration, Websites, Manage)." } },
    { key: MATOMO_SETTING.token, kind: SETTING_KIND.text, format: TEXT_FORMAT.plain, maxLength: TOKEN_MAX,
      label: { fr: "Jeton d'envoi", en: "Tracking token" },
      hint: { fr: "Jeton d'API d'un utilisateur Matomo ayant le droit d'écriture sur ce site : il permet de transmettre l'adresse IP du visiteur. Gardé à part, jamais réaffiché ; laisser vide pour garder le jeton enregistré.", en: "API token of a Matomo user with write access to this site: it allows forwarding the visitor's IP address. Kept apart, never shown again; leave empty to keep the saved token." } },
  ],
  toForm: (stored) => {
    const s = normalizeMatomo(stored);
    return { [MATOMO_SETTING.url]: s.url, [MATOMO_SETTING.siteId]: s.siteId || "", [MATOMO_SETTING.token]: "" };
  },
  fromForm: (input) => {
    const t = readMatomoToken(input);
    if (t) { setPluginSecret(MATOMO_ID, t); token = t; }
    return normalizeMatomo(input);
  },
};

// ── Ce qui est suivi ──

/** Chemins (et motifs de route) jamais suivis : ressources du portail, API, installation, et routes appelees par les serveurs
 *  de Google (jetons, fulfillment), qui ne sont pas des visites. La page de liaison /google/authorize,
 *  elle, est une page vue. */
export const UNTRACKED_PATHS: readonly string[] = ["/_app", "/api", "/setup", "/google/token", "/google/fulfillment"];
const HTML_TYPE = "text/html";
const GET = "GET";
const ERROR_STATUS = 400;

/** La reponse, telle que le filtre la regarde. */
export type PageResponse = { method: string; status: number; contentType: string | null };

/** Fonction pure : ce chemin est-il hors de UNTRACKED_PATHS (le chemin lui-meme ou ce qui est dessous) ? */
const outsideUntracked = (path: string): boolean => !UNTRACKED_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

/** Fonction pure : cette reponse est-elle une page vue ? GET, HTML, sans erreur, hors UNTRACKED_PATHS.
 *  `path` : le chemin reel de la requete. Un point n'y est PAS un critere : l'e-mail d'un compte en porte
 *  un (/utilisateurs/alice%40exemple.fr) ; les fichiers sont ecartes sur leur motif de route
 *  (isTrackedRoute), qui n'est donne que par le routeur. */
export function isTrackedPage(path: string, res: PageResponse): boolean {
  if (res.method !== GET || res.status >= ERROR_STATUS) return false;
  if (!(res.contentType ?? "").toLowerCase().startsWith(HTML_TYPE)) return false;
  return outsideUntracked(path);
}

/** Motif de route SvelteKit (`/boitier/[id]`) : des segments, rien d'autre, borne. */
const ROUTE_RE = /^\/[A-Za-z0-9_\-\/\[\]]{0,200}$/;
/** Fonction pure : ce motif de route peut-il partir ? De la bonne forme (donc sans point : un fichier,
 *  /manifest.webmanifest), et hors UNTRACKED_PATHS. Un motif venu du navigateur (navigation cote client)
 *  passe par ici : rien d'autre qu'un motif n'est accepte. */
export const isTrackedRoute = (route: string | null): route is string => route !== null && ROUTE_RE.test(route) && outsideUntracked(route);

/** Evenements suivis : une categorie, et les actions qu'elle connait. Rien d'autre ne part en evenement. */
export const MATOMO_EVENT_CATEGORY = { googleLink: "Liaison Google" } as const;
export type MatomoEventCategory = (typeof MATOMO_EVENT_CATEGORY)[keyof typeof MATOMO_EVENT_CATEGORY];
export const MATOMO_EVENT_ACTION = {
  linkAllowed: "Décision acceptée",
  linkDenied: "Décision refusée",
  linkSwitchAccount: "Changement de compte",
} as const;
export type MatomoEventAction = (typeof MATOMO_EVENT_ACTION)[keyof typeof MATOMO_EVENT_ACTION];
export type MatomoEvent = { category: MatomoEventCategory; action: MatomoEventAction };

/** Ce que le portail sait d'une requete, et seulement cela (voir la regle en tete). `origin` : celle de
 *  la requete (repli sans adresse publique) ; `route` : le MOTIF de la route, jamais le chemin reel. */
export type MatomoHit = { origin: string; route: string | null; referer: string | null; ua: string; lang: string; ip: string };

/** Ou et comment envoyer : null tant que le plugin n'est pas actif ou que ses reglages sont incomplets. */
export type MatomoTarget = { endpoint: string; siteId: number; token: string; origin: string | null };

let enabled = false;   // vrai une fois le plugin charge, c'est-a-dire active
/** La cible en vigueur, ou null : plugin inactif, adresse ou site manquant, ou aucun jeton. */
export function matomoTarget(): MatomoTarget | null {
  if (!enabled) return null;
  const cfg = loadConfig();
  const s = normalizeMatomo(cfg?.pluginSettings?.[MATOMO_ID]);
  const t = s.url && s.siteId ? currentToken() : null;
  if (!t) return null;
  return { endpoint: `${s.url}${TRACKER_PATH}`, siteId: s.siteId, token: t, origin: originOf(cfg?.publicAppUrl ?? "") };
}

/** Le referent vient-il du portail lui-meme ? Alors il ne part pas : son chemin porterait les segments
 *  variables (boitier, compte) que le motif de route retire de l'adresse. */
const samePortal = (ref: string, ...origins: readonly (string | null)[]): boolean => origins.some((o) => o !== null && originOf(ref) === o);

/** Origine d'une adresse, ou null si elle n'en est pas une. */
function originOf(u: string): string | null {
  try { return new URL(u).origin; } catch { return null; }
}
/** Une adresse reduite a son origine et son chemin : ni query string, ni ancre, ni identifiants de connexion. */
export function originAndPath(u: string): string | null {
  try { const x = new URL(u); return `${x.origin}${x.pathname}`; } catch { return null; }
}

/** Adresse du client : la premiere de X-Forwarded-For (le mandataire de l'instance la pose), sinon celle
 *  de la connexion. Une valeur qui n'est pas une adresse IP est ecartee. */
export function clientIp(forwardedFor: string | null, fallback: string): string {
  const first = (forwardedFor ?? "").split(",")[0]?.trim() ?? "";
  return isIP(first) ? first : fallback;
}

/** Empreinte du visiteur pour Matomo (`_id`) : stable pour une meme adresse et un meme navigateur le
 *  meme jour UTC, differente sinon. Un identifiant tire au hasard a chaque requete fait remplacer par
 *  Matomo celui de la visite a chaque page (releve le 2026-12-15 : la fiche visiteur repondait « visiteur
 *  inconnu »). Aucun cookie : rien n'est garde dans le navigateur. */
export function visitorId(ip: string, ua: string, now: Date): string {
  const day = now.toISOString().slice(0, 10);
  return createHash("sha256").update(`${ip}|${ua}|${day}`).digest("hex").slice(0, VISITOR_ID_HEX);
}

/** Fonction pure : le corps du POST pour une page vue (sans `event`) ou un evenement. Le jeton est dans
 *  le CORPS, jamais dans l'adresse : un jeton « requetes securisees seulement » en query est refuse. */
export function matomoBody(t: MatomoTarget, hit: MatomoHit & { route: string }, event: MatomoEvent | null, now: Date, rand: string): URLSearchParams {
  const b = new URLSearchParams({
    idsite: String(t.siteId), rec: "1", apiv: "1", send_image: "0",
    url: `${t.origin ?? hit.origin}${hit.route}`,
    _id: visitorId(hit.ip, hit.ua, now), rand,
  });
  const ref = hit.referer ? originAndPath(hit.referer) : null;
  if (ref && !samePortal(ref, t.origin, hit.origin)) b.set("urlref", ref);
  if (hit.ua) b.set("ua", hit.ua.slice(0, UA_MAX));
  if (hit.lang) b.set("lang", hit.lang.slice(0, LANG_MAX));
  if (event) { b.set("e_c", event.category); b.set("e_a", event.action); }
  b.set("cip", hit.ip);
  b.set("token_auth", t.token);
  return b;
}

/** Ce dont l'envoi depend (remplace dans les essais). */
export type MatomoDeps = { target: () => MatomoTarget | null; fetch: typeof fetch; now: () => Date };
const DEFAULT_DEPS: MatomoDeps = { target: matomoTarget, fetch: (...a) => fetch(...a), now: () => new Date() };

let failing = false;   // une panne se journalise une fois, pas a chaque page
/** Envoie un coup a Matomo. Ne leve jamais : la promesse se resout quoi qu'il arrive, et l'appelant ne
 *  l'attend pas. L'erreur journalisee ne contient pas le jeton (il n'est que dans le corps). */
async function send(hit: MatomoHit, event: MatomoEvent | null, deps: MatomoDeps): Promise<boolean> {
  try {
    const { route } = hit;
    if (route === null) return false;   // sans motif de route, pas d'adresse a envoyer
    const t = deps.target();
    if (!t) return false;
    const r = await deps.fetch(t.endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: matomoBody(t, { ...hit, route }, event, deps.now(), randomBytes(6).toString("hex")),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    failing = false;
    return true;
  } catch (e) {
    if (!failing) console.error(`[plugin ${MATOMO_ID}] envoi impossible :`, e instanceof Error ? e.message : String(e));
    failing = true;
    return false;
  }
}

/** Une page vue, si la reponse en est une (isTrackedPage, sur le chemin reel `path`) et que sa route peut
 *  partir. Non bloquant : a appeler sans attendre. Rend vrai si un coup est parti (pour les essais). */
export function trackPageView(hit: MatomoHit, path: string, res: PageResponse, deps: MatomoDeps = DEFAULT_DEPS): Promise<boolean> {
  if (!isTrackedPage(path, res) || !isTrackedRoute(hit.route)) return Promise.resolve(false);
  return send(hit, null, deps);
}
/** Une page vue par navigation COTE CLIENT (le routeur de SvelteKit ne redemande pas de HTML) : le
 *  navigateur ne donne que le motif de la route, verifie ici. Non bloquant. */
export function trackNavigation(hit: MatomoHit, deps: MatomoDeps = DEFAULT_DEPS): Promise<boolean> {
  if (!isTrackedRoute(hit.route)) return Promise.resolve(false);
  return send(hit, null, deps);
}
/** Le plugin enverrait-il ? (Le gabarit ne branche le signal des navigations cote client que dans ce cas.) */
export const matomoActive = (): boolean => matomoTarget() !== null;
/** Un evenement (MATOMO_EVENT_CATEGORY, MATOMO_EVENT_ACTION). Non bloquant, comme trackPageView. */
export function trackEvent(hit: MatomoHit, event: MatomoEvent, deps: MatomoDeps = DEFAULT_DEPS): Promise<boolean> {
  return send(hit, event, deps);
}

export const matomoPlugin: Plugin = {
  id: MATOMO_ID,
  title: { fr: "Statistiques Matomo", en: "Matomo analytics" },
  // histogramme (un seul trace)
  icon: { path: "M3 21h18M6 18v-5M11 18V6M16 18v-8M21 18V3" },
  category: PLUGIN_CATEGORY.other,
  description: {
    fr: "Mesure d'audience depuis le serveur : chaque page vue du portail est envoyée à votre Matomo. Aucun script ni cookie dans le navigateur ; ni compte, ni boîtier, ni e-mail ne sont transmis.",
    en: "Server-side analytics: each portal page view is sent to your Matomo. No script or cookie in the browser; no account, box or e-mail is sent.",
  },
  settings: MATOMO_SETTINGS,
  register() { enabled = true; },
};
