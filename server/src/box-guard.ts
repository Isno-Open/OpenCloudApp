// Garde des boitiers : ce que le portail refuse a un boitier, quelle que soit la version qu'il annonce.
//
// QUOTA. Le cloud est ouvert aux firmwares modifies ; un seul ne doit pas pouvoir l'encombrer pour les autres. Le
// relais compte ce que chacun publie. Au-dela, le boitier est ECARTE pour BLOCK_MS : l'ACL du broker lui interdit sa
// racine (il ne publie ni ne recoit plus rien, les autres ne sont pas coupes), puis il est admis de nouveau tout seul.
// Les bornes sont tres au-dessus d'un usage normal : releve du 2026-12-23, 49 sujets et moins de 5 messages par minute
// au repos pour le plus gros boitier (14 volets).
//
// VERSION. Passe la date annoncee par l'instance (official-versions.ts), un boitier en version non officielle n'est
// plus commande. Il parle encore au broker : c'est ainsi qu'il annonce une version officielle, et qu'il revient.
import { refusedSince } from "./official-versions.js";
import { boxState, BOX_ID_RE } from "./device-families.js";
import { RELAY_CN } from "./pki.js";
import * as store from "./store.js";
import type { BoxBlock } from "./types.js";

export const QUOTA = { messagesPerMinute: 6000, bytesPerMinute: 8 * 1024 * 1024, topics: 500 } as const;
export const BLOCK_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;
/** Plus long sujet admis. Mosquitto en accepte de 64 Ko, hors de sa limite de taille de message. */
export const TOPIC_MAX = 256;
export const BLOCK_REASON = { rate: "rate", topics: "topics" } as const;
export type BlockReason = (typeof BLOCK_REASON)[keyof typeof BLOCK_REASON];
const REASON_TEXT = { [BLOCK_REASON.rate]: "trop de messages en une minute", [BLOCK_REASON.topics]: `plus de ${QUOTA.topics} sujets` } as const satisfies Record<BlockReason, string>;

/** Un nom que porte un boitier : un segment simple, jamais celui du relais (ca.ts n'en emet pas d'autre). */
export const isBoxName = (box: string): boolean => BOX_ID_RE.test(box) && box.toLowerCase() !== RELAY_CN;

type Meter = { from: number; count: number; bytes: number; topics: Set<string>; cleared: Map<string, number> };
const meters = new Map<string, Meter>();
/** Compte un message d'un boitier ; rend la borne qu'il vient de depasser, ou null. Un message retenu resservi par
 *  le broker ne compte pas dans le debit (il ne vient pas d'etre publie).
 *  Une charge vide efface son sujet, si elle etait retenue : le relais ne peut pas le savoir. Le sujet garde donc sa
 *  place jusqu'a ce que clearedTopics() l'ait fait effacer pour de bon.
 *  `own` : sujet d'une commande du portail, que le relais relit. Il compte dans le debit, pas dans les sujets de la
 *  carte : l'effacer enverrait a la carte une commande vide. */
export function meterMessage(box: string, path: string, bytes: number, retained: boolean, now: number, own = false): BlockReason | null {
  let m = meters.get(box);
  if (!m) { m = { from: now, count: 0, bytes: 0, topics: new Set(), cleared: new Map() }; meters.set(box, m); }
  if (now - m.from >= MINUTE_MS) { m.from = now; m.count = 0; m.bytes = 0; }
  if (!retained) { m.count++; m.bytes += path.length + bytes; }
  if (path.length > TOPIC_MAX) return BLOCK_REASON.topics;
  if (own) { /* rien a retenir */ }
  else if (bytes > 0) { m.topics.add(path); m.cleared.delete(path); }
  else if (m.topics.delete(path)) m.cleared.set(path, now);
  if (m.count > QUOTA.messagesPerMinute || m.bytes > QUOTA.bytesPerMinute) return BLOCK_REASON.rate;
  return m.topics.size + m.cleared.size > QUOTA.topics ? BLOCK_REASON.topics : null;
}
/** Sujets vides depuis une minute et pas republies : a effacer du broker par le relais. */
export function clearedTopics(now: number): string[] {
  const out: string[] = [];
  for (const m of meters.values()) for (const [path, at] of m.cleared) if (now - at >= MINUTE_MS) { m.cleared.delete(path); out.push(path); }
  return out;
}

const blocks = new Map<string, BoxBlock>();
/** Boitiers ecartes en ce moment (pour l'ACL du broker). */
export const blockedBoxes = (): string[] => [...blocks.keys()];
/** Sa mise a l'ecart, tant qu'elle n'est pas LEVEE (un terme passe attend releaseDue : l'ACL l'interdit encore). */
export const boxBlock = (box: string): BoxBlock | null => blocks.get(box) ?? null;

/** Ce que la garde demande autour d'elle. */
export type GuardHooks = {
  /** Reecrit l'ACL (boitiers ecartes) et la fait relire par le broker, sans couper personne. */
  apply: () => Promise<void>;
  /** Efface ce que le broker retient sur ces sujets. */
  erase: (topics: readonly string[]) => void;
  /** Coupe la connexion de ce boitier, qui se rebranche et redit tout. Faux si la coupure n'a pas pu se faire. */
  kick: (box: string) => Promise<boolean>;
};
let hooks: GuardHooks | null = null;
/** Le temps que le broker ait relu son ACL : le signal rend la main avant. */
let settleMs = 2000;
let queue: Promise<void> = Promise.resolve();
// un changement pas encore applique : retente a chaque tour. Vrai au demarrage : le fichier peut avoir ete ecrit sans
// que le broker l'ait relu, et rien ne le dirait
let pending = true;
let settling = false;   // applique, mais peut-etre pas encore relu par le broker
// A effacer pour chaque boitier ecarte, et boitiers leves a couper. JAMAIS avant que l'ACL soit en place : un vide
// publie sur un sujet de commande est une commande (position vide = volet ferme), et la carte la recevrait encore.
const toErase = new Map<string, Set<string>>();
const toKick = new Set<string>();
const ERASE_MAX = 5000;
function applySoon(): Promise<void> {
  pending = true;
  return (queue = queue.then(async () => {
    if (!hooks || !pending) return;
    pending = false; settling = true;
    try {
      await hooks.apply();
      await new Promise((r) => setTimeout(r, settleMs));
    } catch (e) { pending = true; console.error("[garde] ACL du broker non appliquee, nouvel essai dans une minute :", e instanceof Error ? e.message : e); }
    settling = false;
    afterApply();
  }));
}
/** L'ACL est en place : on efface les restes des ecartes, on coupe les leves. */
function afterApply(): void {
  if (pending || settling || !hooks) return;
  for (const [box, topics] of toErase) { toErase.delete(box); if (blocks.has(box)) hooks.erase([...topics]); }
  for (const box of toKick) { toKick.delete(box); if (!blocks.has(box)) void hooks.kick(box).then((ok) => { if (!ok) toKick.add(box); }); }   // manquee : au tour suivant
}
/** Un reste d'un boitier ecarte, vu par le relais. */
export function leftover(box: string, topic: string): void {
  const t = toErase.get(box) ?? new Set<string>();
  if (t.size < ERASE_MAX) t.add(topic);
  toErase.set(box, t);
}

/** Ecarte un boitier. Ce que le broker retient de lui sera efface : ce serait faux a son retour (son testament est
 *  refuse pendant l'ecart). */
export function blockBox(box: string, reason: BlockReason, now: number = Date.now()): void {
  const m = meters.get(box);
  meters.delete(box);
  if (m) for (const t of [...m.topics, ...m.cleared.keys()]) leftover(box, t);
  const b: BoxBlock = { deviceId: box, reason, until: now + BLOCK_MS };
  blocks.set(box, b);
  console.error(`[garde] ${box} ecarte jusqu'au ${new Date(b.until).toISOString()} : ${REASON_TEXT[reason]}`);
  store.saveBoxBlock(b).catch((e: unknown) => console.error("[garde] mise a l'ecart non gardee :", e instanceof Error ? e.message : e));
  void applySoon();
}

/** Leve les mises a l'ecart arrivees a terme, et retente l'ACL si elle n'a pas pu etre appliquee. */
export async function releaseDue(now: number = Date.now()): Promise<void> {
  let released = false;
  for (const b of [...blocks.values()].filter((x) => x.until <= now)) {
    // la base d'abord : si elle echoue, la carte reste ecartee partout et sera levee au tour suivant
    try { await store.removeBoxBlock(b.deviceId); } catch (e) { console.error(`[garde] ${b.deviceId} pas encore admis :`, e instanceof Error ? e.message : e); continue; }
    blocks.delete(b.deviceId);
    toErase.delete(b.deviceId);
    toKick.add(b.deviceId);
    released = true;
    console.log(`[garde] ${b.deviceId} admis de nouveau`);
  }
  if (released || pending) await applySoon(); else afterApply();
}
/** Relit les mises a l'ecart (AVANT d'ecrire la configuration du broker). */
export async function loadBlocks(): Promise<void> {
  blocks.clear(); meters.clear(); toErase.clear(); toKick.clear();
  for (const b of await store.listBoxBlocks()) if (isBoxName(b.deviceId)) blocks.set(b.deviceId, b);
}
let timer: NodeJS.Timeout | null = null;
export function startBoxGuard(h: GuardHooks, settle: number = settleMs): void {
  hooks = h; settleMs = settle;
  if (timer) return;
  timer = setInterval(() => {
    h.erase(clearedTopics(Date.now()));
    releaseDue().catch((e: unknown) => console.error("[garde]", e instanceof Error ? e.message : e));
  }, MINUTE_MS);
  timer.unref();
}

/** Ce boitier est-il admis ? */
export const GATE = { open: "open", blocked: "blocked", unofficial: "unofficial" } as const;
export type Gate = (typeof GATE)[keyof typeof GATE];
export function gateOf(family: string, box: string, now: number = Date.now()): Gate {
  if (boxBlock(box)) return GATE.blocked;
  return refusedSince(family, box, boxState(family, box)?.firmware ?? null, now) ? GATE.unofficial : GATE.open;
}
