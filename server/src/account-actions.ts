// Ce qu'un compte fait a ses boitiers, par un seul chemin, qu'il passe par une page du portail ou par un module :
// un ordre a un appareil, une liste envoyee au boitier. La propriete compte/boitier est verifiee ICI, avant toute
// traduction par la famille ; la suite est celle du relais (device-families.ts : buildCommand, sendBoxList).
// Les routes /api/cmd et /api/boitier/list et l'api des modules (plugins.ts) appellent ces fonctions, aucune ne
// refait le chemin a la main.
import { findDevice } from "./store.js";
import { familyById, buildCommand, sendBoxList, LIST_SEND, type ListSendResult } from "./device-families.js";
import { publishCommand, deviceUsable } from "./mqtt.js";
import { dispatchBoxEvent } from "./box-events.js";
import { BOX_EVENT, MODULE_COMMAND, MODULE_LIST_NOT_OWNED, type CommandOrigin, type ModuleCommandResult } from "./module-contract.js";
import type { CommandTarget, ListItem } from "./family-contract.js";
export type { ListItem };

/** Attente de la reponse d'un boitier a une liste : celle d'un fichier (un Wi-Fi qui perd des paquets). */
export const LIST_WAIT_MS = 20_000;

/** Le relais : le vrai, ou un faux dans les essais. */
export type RelayIo = { publish: (topic: string, payload: string, retain: boolean, evenUnofficial?: boolean) => void; online: (family: string, box: string) => boolean };
const RELAY: RelayIo = { publish: publishCommand, online: deviceUsable };

/** Un ordre du compte `account` a un appareil de l'un de SES boitiers (ou au boitier entier). Publie, il est
 *  signale aux modules (BOX_EVENT.command) avec son origine. */
export async function sendCommandFor(account: string, target: CommandTarget, control: string, value: unknown, origin: CommandOrigin,
  io: RelayIo = RELAY): Promise<ModuleCommandResult> {
  const dev = await findDevice(target.box, account);
  if (!dev) return { outcome: MODULE_COMMAND.notOwned };
  const fam = familyById(dev.firmware);
  if (!fam) return { outcome: MODULE_COMMAND.invalid, error: "famille de cartes non installée" };
  const r = buildCommand(fam, target, control, value);
  if ("error" in r) return { outcome: MODULE_COMMAND.invalid, error: r.error };
  // la mise a jour reste permise a une version non officielle : c'est elle qui la ramene a une officielle
  const update = target.device === undefined && (fam.boxControls ?? []).some((c) => c.id === control && c.update === true);
  try { io.publish(r.topic, r.payload, r.retain, update); } catch { return { outcome: MODULE_COMMAND.relayDown }; }
  // la valeur publiee est celle que buildCommand a verifiee : une action n'en a pas
  const sent = typeof value === "number" || typeof value === "boolean" || typeof value === "string" ? value : null;
  dispatchBoxEvent({ kind: BOX_EVENT.command, at: Date.now(), account, family: fam.id, box: target.box,
    ...(target.device !== undefined ? { device: target.device } : {}), control, value: sent, origin });
  return { outcome: MODULE_COMMAND.sent };
}

/** Une liste ENTIERE envoyee a l'un des boitiers du compte, et la reponse du boitier (sendBoxList). */
export async function sendListFor(account: string, box: string, list: string, items: unknown,
  io: RelayIo = RELAY, timeoutMs: number = LIST_WAIT_MS): Promise<ListSendResult | { outcome: typeof MODULE_LIST_NOT_OWNED }> {
  const dev = await findDevice(box, account);
  if (!dev) return { outcome: MODULE_LIST_NOT_OWNED };
  const fam = familyById(dev.firmware);
  if (!fam) return { outcome: LIST_SEND.invalid, error: "famille de cartes non installée" };
  return sendBoxList(fam, box, list, items, { online: io.online(dev.firmware, box), publish: io.publish, timeoutMs });
}
