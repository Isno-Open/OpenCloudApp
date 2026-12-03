// Notifications web (Push API) : un module previent l'utilisateur sur son telephone (api.notify). Le portail
// garde ses cles VAPID (generees une fois, dans le dossier de donnees, comme la PKI), les abonnements des
// navigateurs (un par appareil, avec les sujets coches sur CET appareil) et les sujets declares par les modules.
// Une notification ne part que si : le sujet est declare par CE module, le compte a droit a l'option du sujet,
// et l'appareil a coche ce sujet. Un abonnement que le service d'envoi dit perime (404, 410) est retire.
//
// Sur iPhone, une notification web n'arrive que si le portail est installe sur l'ecran d'accueil (iOS 16.4 et
// plus) : le service worker est celui du plugin « Application installable ».
import { readFileSync, writeFileSync, existsSync, mkdirSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { generateVAPIDKeys, sendNotification, WebPushError } from "web-push";
import { dataDir, loadConfig } from "./config.js";
import { OPTION_ID_RE } from "./options.js";
import { optionGrantedFor } from "./option-access.js";
import * as store from "./store.js";
import type { LocalizedText } from "./plugin-contract.js";
import type { ModuleNotification, NotificationTopicDecl } from "./module-contract.js";
import type { PushSubscriptionRow } from "./types.js";

/** Bornes de ce qu'un module envoie et de ce qu'un navigateur donne. */
export const PUSH_LIMIT = { title: 120, body: 400, url: 300, endpoint: 1024, key: 200, topics: 32 } as const;
/** Duree de vie d'une notification chez le service d'envoi, si le telephone est eteint : une alerte de la
 *  veille ne sert plus a rien. */
const PUSH_TTL_S = 12 * 3600;
/** Statuts du service d'envoi qui disent que l'abonnement n'existe plus. */
const GONE_STATUS: readonly number[] = [404, 410];

// ── Sujets ──
const topics = new Map<string, NotificationTopicDecl & { plugin: string }>();
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isText = (v: unknown): v is LocalizedText => isObj(v) && typeof v.fr === "string" && !!v.fr && typeof v.en === "string" && !!v.en;

/** Un module declare un sujet : de CE module (identifiant `<plugin>.<sujet>`), libelle fr et en, option facultative. */
export function declareTopic(plugin: string, raw: unknown): void {
  const o = isObj(raw) ? raw : null;
  if (!o || typeof o.id !== "string" || !OPTION_ID_RE.test(o.id) || !o.id.startsWith(`${plugin}.`))
    throw new Error(`sujet de notification invalide du plugin ${plugin} : identifiant « ${plugin}.<sujet> » attendu`);
  if (!isText(o.label)) throw new Error(`${o.id} : libelle fr et en requis`);
  if (o.option !== undefined && (typeof o.option !== "string" || !OPTION_ID_RE.test(o.option))) throw new Error(`${o.id} : option invalide`);
  topics.set(o.id, { id: o.id, label: { fr: o.label.fr, en: o.label.en }, plugin, ...(typeof o.option === "string" ? { option: o.option } : {}) });
}
export const clearTopics = (): void => { topics.clear(); };   // essais

/** Droit d'un compte sur une option (option-access.ts), remplacable dans les essais. */
export type Grant = (account: string, option: string) => Promise<boolean>;
const allowed = async (t: NotificationTopicDecl, account: string, grant: Grant): Promise<boolean> => t.option === undefined || grant(account, t.option);

/** Les sujets qu'un compte peut cocher (ceux auxquels il a droit), dans l'ordre de leur declaration. */
export async function topicsFor(account: string, grant: Grant = optionGrantedFor): Promise<{ id: string; label: LocalizedText }[]> {
  const out: { id: string; label: LocalizedText }[] = [];
  for (const t of topics.values()) if (await allowed(t, account, grant)) out.push({ id: t.id, label: t.label });
  return out;
}

// ── Cles VAPID ──
type Vapid = { publicKey: string; privateKey: string };
const isVapid = (v: unknown): v is Vapid => isObj(v) && typeof v.publicKey === "string" && typeof v.privateKey === "string";
const vapidPath = (): string => join(dataDir(), "push-vapid.json");
let vapid: Vapid | null = null;
/** Les cles du portail : lues, ou generees a la premiere demande et gardees (mode 600). Changer de cles rendrait
 *  tous les abonnements muets : on ne les regenere jamais. */
export function vapidKeys(): Vapid {
  if (vapid) return vapid;
  const p = vapidPath();
  if (existsSync(p)) {
    const v: unknown = JSON.parse(readFileSync(p, "utf8"));
    if (isVapid(v)) return (vapid = { publicKey: v.publicKey, privateKey: v.privateKey });
    throw new Error(`${p} illisible : cles des notifications web absentes`);
  }
  const k = generateVAPIDKeys();
  mkdirSync(dataDir(), { recursive: true });
  writeFileSync(p, JSON.stringify({ publicKey: k.publicKey, privateKey: k.privateKey }), { mode: 0o600 });
  chmodSync(p, 0o600);
  return (vapid = { publicKey: k.publicKey, privateKey: k.privateKey });
}
/** L'identite de l'expediteur que demandent les services d'envoi : l'adresse publique du portail, en https.
 *  Sans elle, pas de notification (Apple refuse un expediteur qui n'est ni https ni mailto). */
export function pushSubject(): string | null {
  const u = loadConfig()?.publicAppUrl;
  try { return u && new URL(u).protocol === "https:" ? new URL(u).origin : null; } catch { return null; }
}

// ── Abonnements ──
/** Les services d'envoi des navigateurs : seule destination permise d'une notification. Une adresse que donne le
 *  navigateur n'est pas crue sur parole : le portail ferait sinon des requetes vers n'importe quel serveur https
 *  (y compris interne) au nom d'un compte. Chrome, Edge, Opera (FCM), Firefox (Mozilla), Safari (Apple),
 *  Windows (WNS). Un service absent d'ici s'ajoute ici. */
export const PUSH_SERVICE_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com", "notify.windows.com"] as const;
/** L'adresse vise-t-elle un service d'envoi connu (l'hote lui-meme, ou l'un de ses sous-domaines), en https sur le
 *  port par defaut ? */
export function isPushService(endpoint: string): boolean {
  let u: URL;
  try { u = new URL(endpoint); } catch { return false; }
  if (u.protocol !== "https:" || u.port !== "" || u.username !== "" || u.password !== "") return false;
  return PUSH_SERVICE_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
}
const isB64url = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max && /^[A-Za-z0-9_-]+=*$/.test(v);
const isEndpoint = (v: unknown): v is string => typeof v === "string" && v.length <= PUSH_LIMIT.endpoint && isPushService(v);
/** Lit l'abonnement que donne le navigateur (PushSubscription.toJSON()), ou null s'il est mal forme. */
export function asSubscription(raw: unknown): { endpoint: string; p256dh: string; auth: string } | null {
  const o = isObj(raw) ? raw : null;
  const keys = o && isObj(o.keys) ? o.keys : null;
  if (!o || !keys || !isEndpoint(o.endpoint) || !isB64url(keys.p256dh, PUSH_LIMIT.key) || !isB64url(keys.auth, PUSH_LIMIT.key)) return null;
  return { endpoint: o.endpoint, p256dh: keys.p256dh, auth: keys.auth };
}

export type PushStore = Pick<typeof store, "savePushSubscription" | "listPushSubscriptions" | "getPushSubscription" | "removePushSubscription">;

/** Abonne CET appareil du compte, avec les sujets coches parmi ceux auxquels le compte a droit (les autres sont
 *  ignores). Rend les sujets retenus, ou null si l'abonnement est mal forme. */
export async function subscribe(account: string, raw: unknown, wanted: unknown, io: PushStore = store, grant: Grant = optionGrantedFor): Promise<string[] | null> {
  const sub = asSubscription(raw);
  if (!sub) return null;
  const ok = new Set((await topicsFor(account, grant)).map((t) => t.id));
  const chosen = Array.isArray(wanted) ? [...new Set(wanted.filter((x): x is string => typeof x === "string" && ok.has(x)))].slice(0, PUSH_LIMIT.topics) : [];
  await io.savePushSubscription({ ...sub, account, topics: chosen, createdAt: Date.now() });
  return chosen;
}
/** Desabonne cet appareil, s'il est a ce compte. */
export async function unsubscribe(account: string, endpoint: unknown, io: PushStore = store): Promise<void> {
  if (typeof endpoint !== "string") return;
  const cur = await io.getPushSubscription(endpoint);
  if (cur?.account === account) await io.removePushSubscription(endpoint);
}
/** Les sujets coches sur cet appareil (null : il n'est pas abonne pour ce compte). */
export async function subscriptionTopics(account: string, endpoint: unknown, io: PushStore = store): Promise<readonly string[] | null> {
  if (typeof endpoint !== "string") return null;
  const cur = await io.getPushSubscription(endpoint);
  return cur?.account === account ? cur.topics : null;
}

// ── Envoi ──
/** Ce qui part au service d'envoi : la charge chiffree pour un abonnement. Rend le statut HTTP. */
export type PushSender = (sub: PushSubscriptionRow, payload: string) => Promise<number>;
const webPushSender: PushSender = async (sub, payload) => {
  const subject = pushSubject();
  if (!subject) throw new Error("adresse publique du portail en https absente : notifications web impossibles");
  const k = vapidKeys();
  try {
    const r = await sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload,
      { vapidDetails: { subject, publicKey: k.publicKey, privateKey: k.privateKey }, TTL: PUSH_TTL_S });
    return r.statusCode;
  } catch (e) {
    if (e instanceof WebPushError) return e.statusCode;
    throw e;
  }
};

/** Verifie une notification d'un module : sujet de CE module, textes bornes, adresse interne au portail. */
export function asNotification(plugin: string, raw: unknown): ModuleNotification {
  const o = isObj(raw) ? raw : null;
  const t = o && typeof o.topic === "string" ? topics.get(o.topic) : undefined;
  if (!o || !t || t.plugin !== plugin) throw new Error(`notification : sujet non declare par ${plugin}`);
  if (typeof o.title !== "string" || !o.title || o.title.length > PUSH_LIMIT.title) throw new Error("notification : titre invalide");
  if (typeof o.body !== "string" || o.body.length > PUSH_LIMIT.body) throw new Error("notification : texte invalide");
  // une page du portail seulement : jamais un autre site (« //site » en est un)
  if (o.url !== undefined && (typeof o.url !== "string" || o.url.length > PUSH_LIMIT.url || !o.url.startsWith("/") || o.url.startsWith("//")))
    throw new Error("notification : adresse invalide (chemin du portail attendu)");
  return { topic: t.id, title: o.title, body: o.body, ...(typeof o.url === "string" ? { url: o.url } : {}) };
}

/** Envoie la notification d'un module aux appareils du compte qui ont coche son sujet, si le compte a droit a
 *  l'option du sujet. Rend le nombre d'appareils atteints. */
export async function notifyAccount(plugin: string, account: string, raw: unknown,
  io: PushStore = store, send: PushSender = webPushSender, grant: Grant = optionGrantedFor): Promise<number> {
  const n = asNotification(plugin, raw);
  const t = topics.get(n.topic);
  if (!t || !(await allowed(t, account, grant))) return 0;
  return deliver(account, n, (s) => s.topics.includes(n.topic), io, send);
}

/** Notification d'essai, demandee depuis la page Compte, vers CET appareil seulement. */
export async function sendTest(account: string, endpoint: unknown, text: { title: string; body: string }, io: PushStore = store, send: PushSender = webPushSender): Promise<number> {
  if (typeof endpoint !== "string") return 0;
  return deliver(account, { topic: "", title: text.title, body: text.body, url: "/" }, (s) => s.endpoint === endpoint, io, send);
}

async function deliver(account: string, n: ModuleNotification, pick: (s: PushSubscriptionRow) => boolean, io: PushStore, send: PushSender): Promise<number> {
  const payload = JSON.stringify({ title: n.title, body: n.body, url: n.url ?? "/" });
  let reached = 0;
  // une adresse gardee qui n'est plus celle d'un service connu (liste changee) n'est pas visee
  for (const s of (await io.listPushSubscriptions(account)).filter((x) => pick(x) && isPushService(x.endpoint))) {
    try {
      const status = await send(s, payload);
      if (GONE_STATUS.includes(status)) await io.removePushSubscription(s.endpoint);
      else if (status >= 200 && status < 300) reached++;
      else console.error(`[push] envoi refuse (${status})`);
    } catch (e) { console.error("[push] envoi :", e instanceof Error ? e.message : e); }
  }
  return reached;
}
