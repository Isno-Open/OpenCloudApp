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
import * as store from "./store.js";
import type { BoxBlock } from "./types.js";

export const QUOTA = { messagesPerMinute: 6000, topics: 500 } as const;
export const BLOCK_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;
export const BLOCK_REASON = { rate: "rate", topics: "topics" } as const;
export type BlockReason = (typeof BLOCK_REASON)[keyof typeof BLOCK_REASON];

type Meter = { from: number; count: number; topics: Set<string> };
const meters = new Map<string, Meter>();
/** Compte un message d'un boitier ; rend la borne qu'il vient de depasser, ou null. Un message retenu resservi par
 *  le broker ne compte pas dans le debit (il ne vient pas d'etre publie). Une charge vide efface son sujet. */
export function meterMessage(box: string, path: string, empty: boolean, retained: boolean, now: number): BlockReason | null {
  let m = meters.get(box);
  if (!m) { m = { from: now, count: 0, topics: new Set() }; meters.set(box, m); }
  if (now - m.from >= MINUTE_MS) { m.from = now; m.count = 0; }
  if (!retained) m.count++;
  if (empty) m.topics.delete(path); else m.topics.add(path);
  if (m.count > QUOTA.messagesPerMinute) return BLOCK_REASON.rate;
  return m.topics.size > QUOTA.topics ? BLOCK_REASON.topics : null;
}

const blocks = new Map<string, BoxBlock>();
/** Boitiers ecartes en ce moment (pour l'ACL du broker). */
export const blockedBoxes = (now: number = Date.now()): string[] => [...blocks.values()].filter((b) => b.until > now).map((b) => b.deviceId);
export const boxBlock = (box: string, now: number = Date.now()): BoxBlock | null => { const b = blocks.get(box); return b && b.until > now ? b : null; };

/** Applique les boitiers ecartes au broker (ACL reecrite et relue). Fournie par le portail, qui parle au superviseur. */
type Apply = () => Promise<void>;
let apply: Apply | null = null;
let queue: Promise<void> = Promise.resolve();
let pending = false;   // un changement pas encore applique : retente a chaque tour
function applySoon(): Promise<void> {
  pending = true;
  return (queue = queue.then(async () => {
    if (!apply || !pending) return;
    pending = false;
    try { await apply(); } catch (e) { pending = true; console.error("[garde] ACL du broker non appliquee, nouvel essai dans une minute :", e instanceof Error ? e.message : e); }
  }));
}

/** Ecarte un boitier. Rend les sujets connus de lui (pour effacer ce que le broker en retient). */
export function blockBox(box: string, reason: BlockReason, now: number = Date.now()): readonly string[] {
  const topics = [...(meters.get(box)?.topics ?? [])];
  meters.delete(box);
  const b: BoxBlock = { deviceId: box, reason, until: now + BLOCK_MS };
  blocks.set(box, b);
  console.error(`[garde] ${box} ecarte jusqu'au ${new Date(b.until).toISOString()} : ${reason === BLOCK_REASON.rate ? `plus de ${QUOTA.messagesPerMinute} messages en une minute` : `plus de ${QUOTA.topics} sujets`}`);
  store.saveBoxBlock(b).catch((e: unknown) => console.error("[garde] mise a l'ecart non gardee :", e instanceof Error ? e.message : e));
  void applySoon();
  return topics;
}

/** Leve les mises a l'ecart arrivees a terme, et retente l'ACL si elle n'a pas pu etre appliquee. */
export async function releaseDue(now: number = Date.now()): Promise<void> {
  const due = [...blocks.values()].filter((b) => b.until <= now);
  for (const b of due) {
    blocks.delete(b.deviceId);
    await store.removeBoxBlock(b.deviceId);
    console.log(`[garde] ${b.deviceId} admis de nouveau`);
  }
  if (due.length || pending) await applySoon();
}
/** Relit les mises a l'ecart (AVANT d'ecrire la configuration du broker). */
export async function loadBlocks(): Promise<void> {
  blocks.clear(); meters.clear();
  for (const b of await store.listBoxBlocks()) if (BOX_ID_RE.test(b.deviceId)) blocks.set(b.deviceId, b);
}
let timer: NodeJS.Timeout | null = null;
export function startBoxGuard(applier: Apply): void {
  apply = applier;
  if (timer) return;
  timer = setInterval(() => { releaseDue().catch((e: unknown) => console.error("[garde]", e instanceof Error ? e.message : e)); }, MINUTE_MS);
  timer.unref();
}

/** Ce boitier est-il admis ? */
export const GATE = { open: "open", blocked: "blocked", unofficial: "unofficial" } as const;
export type Gate = (typeof GATE)[keyof typeof GATE];
export function gateOf(family: string, box: string, now: number = Date.now()): Gate {
  if (boxBlock(box, now)) return GATE.blocked;
  return refusedSince(family, box, boxState(family, box)?.firmware ?? null, now) ? GATE.unofficial : GATE.open;
}
