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
/** Les levees sont groupees : chacune redemarre le broker (voir releaseDue), au plus une fois par ce delai. */
export const RELEASE_EVERY_MS = 60 * 60 * 1000;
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
 *  place jusqu'a ce que clearedTopics() l'ait fait effacer pour de bon. */
export function meterMessage(box: string, path: string, bytes: number, retained: boolean, now: number): BlockReason | null {
  let m = meters.get(box);
  if (!m) { m = { from: now, count: 0, bytes: 0, topics: new Set(), cleared: new Map() }; meters.set(box, m); }
  if (now - m.from >= MINUTE_MS) { m.from = now; m.count = 0; m.bytes = 0; }
  if (!retained) { m.count++; m.bytes += bytes; }
  if (bytes > 0) { m.topics.add(path); m.cleared.delete(path); }
  else if (m.topics.delete(path)) m.cleared.set(path, now);
  if (m.count > QUOTA.messagesPerMinute || m.bytes > QUOTA.bytesPerMinute) return BLOCK_REASON.rate;
  return m.topics.size + m.cleared.size > QUOTA.topics ? BLOCK_REASON.topics : null;
}
/** Sujets vides depuis une minute et pas republies : a effacer du broker par le relais. */
export function clearedTopics(now: number): { box: string; path: string }[] {
  const out: { box: string; path: string }[] = [];
  for (const [box, m] of meters) for (const [path, at] of m.cleared) if (now - at >= MINUTE_MS) { m.cleared.delete(path); out.push({ box, path }); }
  return out;
}

const blocks = new Map<string, BoxBlock>();
/** Boitiers ecartes en ce moment (pour l'ACL du broker). */
export const blockedBoxes = (): string[] => [...blocks.keys()];
/** Sa mise a l'ecart, tant qu'elle n'est pas LEVEE (un terme passe attend releaseDue : l'ACL l'interdit encore). */
export const boxBlock = (box: string): BoxBlock | null => blocks.get(box) ?? null;

/** Applique les boitiers ecartes au broker (ACL reecrite). Fournie par le portail, qui parle au superviseur.
 *  `restart` : le broker redemarre au lieu de relire l'ACL. */
type Apply = (restart: boolean) => Promise<void>;
let apply: Apply | null = null;
let queue: Promise<void> = Promise.resolve();
let pending: { restart: boolean } | null = null;   // un changement pas encore applique : retente a chaque tour
function applySoon(restart: boolean): Promise<void> {
  pending = { restart: restart || pending?.restart === true };
  return (queue = queue.then(async () => {
    if (!apply || !pending) return;
    const now = pending;
    pending = null;
    try { await apply(now.restart); }
    catch (e) { pending = now; console.error("[garde] ACL du broker non appliquee, nouvel essai dans une minute :", e instanceof Error ? e.message : e); }
  }));
}

/** Ecarte un boitier. Rend les sujets connus de lui : le relais efface ce que le broker en retient, qui serait faux a
 *  son retour (son testament est refuse pendant l'ecart). */
export function blockBox(box: string, reason: BlockReason, now: number = Date.now()): readonly string[] {
  const m = meters.get(box);
  meters.delete(box);
  const b: BoxBlock = { deviceId: box, reason, until: now + BLOCK_MS };
  blocks.set(box, b);
  console.error(`[garde] ${box} ecarte jusqu'au ${new Date(b.until).toISOString()} : ${REASON_TEXT[reason]}`);
  store.saveBoxBlock(b).catch((e: unknown) => console.error("[garde] mise a l'ecart non gardee :", e instanceof Error ? e.message : e));
  void applySoon(false);
  return m ? [...m.topics, ...m.cleared.keys()] : [];
}

let releasedAt = 0;
/** Leve les mises a l'ecart arrivees a terme, et retente l'ACL si elle n'a pas pu etre appliquee. Une levee redemarre
 *  le broker : la carte, restee branchee, ne redirait sinon ni sa presence ni ses appareils. */
export async function releaseDue(now: number = Date.now()): Promise<void> {
  let restart = false;
  if (now - releasedAt >= RELEASE_EVERY_MS) for (const b of [...blocks.values()].filter((x) => x.until <= now)) {
    // la base d'abord : si elle echoue, la carte reste ecartee partout et sera levee au tour suivant
    try { await store.removeBoxBlock(b.deviceId); } catch (e) { console.error(`[garde] ${b.deviceId} pas encore admis :`, e instanceof Error ? e.message : e); continue; }
    blocks.delete(b.deviceId);
    kept.delete(b.deviceId);
    restart = true;
    console.log(`[garde] ${b.deviceId} admis de nouveau`);
  }
  if (restart) releasedAt = now;
  if (restart || pending) await applySoon(restart);
}
/** Relit les mises a l'ecart (AVANT d'ecrire la configuration du broker). */
export async function loadBlocks(): Promise<void> {
  blocks.clear(); meters.clear(); kept.clear();
  for (const b of await store.listBoxBlocks()) if (isBoxName(b.deviceId)) blocks.set(b.deviceId, b);
}
let timer: NodeJS.Timeout | null = null;
/** onTick : ce que le relais fait a chaque tour (effacer les sujets vides). */
export function startBoxGuard(applier: Apply, onTick: (now: number) => void = () => {}): void {
  apply = applier;
  if (timer) return;
  timer = setInterval(() => {
    onTick(Date.now());
    releaseDue().catch((e: unknown) => console.error("[garde]", e instanceof Error ? e.message : e));
  }, MINUTE_MS);
  timer.unref();
}

/** Ordres retenus deposes par le portail pour un boitier ecarte (l'oubli) : gardes sur le broker, il les lira a son
 *  retour. */
const kept = new Map<string, Set<string>>();
export const keepTopic = (box: string, topic: string): void => { kept.set(box, (kept.get(box) ?? new Set()).add(topic)); };
export const isKept = (box: string, topic: string): boolean => kept.get(box)?.has(topic) === true;

/** Ce boitier est-il admis ? */
export const GATE = { open: "open", blocked: "blocked", unofficial: "unofficial" } as const;
export type Gate = (typeof GATE)[keyof typeof GATE];
export function gateOf(family: string, box: string, now: number = Date.now()): Gate {
  if (boxBlock(box)) return GATE.blocked;
  return refusedSince(family, box, boxState(family, box)?.firmware ?? null, now) ? GATE.unofficial : GATE.open;
}
