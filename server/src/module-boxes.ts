// Les boitiers d'un compte, vus par un module (module-contract.ts ModuleBox) : une copie en lecture seule de ce
// que le relais sait (device-families.ts), jamais l'etat lui-meme. Ce qu'un module en fait ne touche rien.
import { listDevices } from "./store.js";
import { familyById, boxState } from "./device-families.js";
import { deviceOnline } from "./mqtt.js";
import type { ModuleBox, ModuleDevice } from "./module-contract.js";
import type { Device } from "./types.js";

/** Le relais (essais : un faux). */
export type BoxesIo = { list: (account: string) => Promise<Device[]>; online: (family: string, box: string) => boolean };
const IO: BoxesIo = { list: listDevices, online: deviceOnline };

/** Un boitier du magasin, avec ce que le relais en sait. */
export function moduleBox(d: Device, online: boolean): ModuleBox {
  const fam = familyById(d.firmware);
  const st = boxState(d.firmware, d.deviceId);
  const devices: ModuleDevice[] = [...(st?.devices ?? new Map()).entries()].map(([id, dev]) => {
    const kind = dev.known ? fam?.kinds.find((k) => k.id === dev.kind) ?? null : null;
    return {
      id, identity: dev.identity, name: dev.name, kind: kind?.id ?? null, kindLabel: kind?.label ?? null,
      controls: (kind?.controls ?? []).filter((c) => !dev.hidden.has(c.id)).map((c) => ({ id: c.id, kind: c.kind, label: c.label })),
      settings: Object.fromEntries(dev.settings), values: Object.fromEntries(dev.values),
    };
  });
  const lists = (fam?.boxLists ?? []).map((l) => ({ id: l.id, max: l.max, items: st?.lists.get(l.id)?.items ?? null }));
  return { id: d.deviceId, name: d.name, family: d.firmware, online, devices, lists };
}

/** Les boitiers du compte. */
export async function accountBoxes(account: string, io: BoxesIo = IO): Promise<ModuleBox[]> {
  return (await io.list(account)).map((d) => moduleBox(d, io.online(d.firmware, d.deviceId)));
}
