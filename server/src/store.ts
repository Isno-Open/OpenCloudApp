// Frontière DB unique. Le serveur n'importe QUE ce module. Implémentation choisie au démarrage :
// MONGO_URL défini -> MongoDB (ISNO) ; sinon -> SQLite (défaut self-host). Pluggable, pas de JSON.
import type { Account, Device, Pairing, DeviceAuth, PushSubscriptionRow, BoxBlock } from "./types.js";
import { setBoxOwnerResolver } from "./box-events.js";
export type { Account, Device, Pairing, DeviceAuth, PushSubscriptionRow };

type Impl = typeof import("./store-sqlite.js");
let impl: Impl | null = null;
const m = (): Impl => { if (!impl) throw new Error("store non initialisé"); return impl; };

export async function init(): Promise<void> {
  impl = await (process.env.MONGO_URL ? import("./store-mongo.js") : import("./store-sqlite.js"));
  await impl.init();
  // les evenements du relais sont rattaches au compte du boitier : le magasin le dit (box-events.ts ne
  // l'importe pas, pour que le registre des familles reste sans base de donnees)
  setBoxOwnerResolver(deviceAccount);
  console.log(`[store] ${process.env.MONGO_URL ? "MongoDB" : "SQLite"}`);
}
export const getAccount = (id: string): Promise<Account | null> => m().getAccount(id);
export const setAccountPass = (id: string, h: string): Promise<void> => m().setAccountPass(id, h);
export const createAccount = (id: string, name: string, passHash: string | null, cap: number, admin: boolean): Promise<void> => m().createAccount(id, name, passHash, cap, admin);
export const listAccounts = (): Promise<Account[]> => m().listAccounts();
export const setAccountAdmin = (id: string, admin: boolean): Promise<void> => m().setAccountAdmin(id, admin);
export const recordLoginFailure = (id: string, max: number, minutes: number, now: number): Promise<number | null> => m().recordLoginFailure(id, max, minutes, now);
export const resetLoginFailures = (id: string): Promise<void> => m().resetLoginFailures(id);
export const setTotp = (id: string, secret: string | null, enabled: boolean): Promise<void> => m().setTotp(id, secret, enabled);
export const setGooglePinHash = (id: string, hash: string | null): Promise<void> => m().setGooglePinHash(id, hash);
export const setGoogleDevicePin = (accountId: string, applianceId: string, hash: string | null): Promise<void> => m().setGoogleDevicePin(accountId, applianceId, hash);
/** Codes propres du compte : identifiant d'appareil -> hache. */
export const listGoogleDevicePins = (accountId: string): Promise<Record<string, string>> => m().listGoogleDevicePins(accountId);
export const setTotpLastStep = (id: string, step: number): Promise<void> => m().setTotpLastStep(id, step);
// Un compte retire emporte ce que d'autres parties gardent a son nom (la liaison Google Home, par exemple).
// Le magasin ne les connait pas : il previent, apres le retrait, ceux qui se sont inscrits.
const accountRemovedListeners: ((id: string) => void)[] = [];
export function onAccountRemoved(l: (id: string) => void): void { accountRemovedListeners.push(l); }
export const removeAccount = async (id: string): Promise<void> => {
  await m().removeAccount(id);
  for (const l of accountRemovedListeners) { try { l(id); } catch (e) { console.error("[store] apres retrait d'un compte :", e instanceof Error ? e.message : e); } }
};
export const countDevices = (a: string): Promise<number> => m().countDevices(a);
export const listDevices = (a: string): Promise<Device[]> => m().listDevices(a);
export const findDevice = (d: string, a: string): Promise<Device | null> => m().findDevice(d, a);
/** Compte proprietaire d'un boitier, par son seul identifiant (le message MQTT ne porte pas le compte). */
export const deviceAccount = (d: string): Promise<string | null> => m().deviceAccount(d);
export const addDevice = (d: Device): Promise<void> => m().addDevice(d);
export const touchDevice = (d: string, at: number): Promise<void> => m().touchDevice(d, at);
export const touchAccount = (a: string, at: number): Promise<void> => m().touchAccount(a, at);
export const renameDevice = (d: string, a: string, name: string): Promise<void> => m().renameDevice(d, a, name);
export const removeDevice = (d: string, a: string): Promise<void> => m().removeDevice(d, a);
export const releaseDevice = (d: string): Promise<void> => m().releaseDevice(d);
export const saveBoxBlock = (b: BoxBlock): Promise<void> => m().saveBoxBlock(b);
export const listBoxBlocks = (): Promise<BoxBlock[]> => m().listBoxBlocks();
export const removeBoxBlock = (d: string): Promise<void> => m().removeBoxBlock(d);
export const addPairing = (p: Pairing): Promise<void> => m().addPairing(p);
export const takePairing = (c: string): Promise<Pairing | null> => m().takePairing(c);
export const ensureAccount = (id: string, cap: number, name?: string, source?: string): Promise<void> => m().ensureAccount(id, cap, name, source);
export const markMissingAccounts = (source: string, present: readonly string[], now: number): Promise<number> => m().markMissingAccounts(source, present, now);
export const claimDevice = (d: string, a: string, name: string, fw: string): Promise<boolean> => m().claimDevice(d, a, name, fw);
export const startDeviceAuth = (d: DeviceAuth): Promise<void> => m().startDeviceAuth(d);
export const getDeviceAuthByUserCode = (userCode: string): Promise<DeviceAuth | null> => m().getDeviceAuthByUserCode(userCode);
export const pollDeviceAuth = (deviceCode: string): Promise<DeviceAuth | null> => m().pollDeviceAuth(deviceCode);
export const approveDeviceAuth = (userCode: string, accountId: string, name: string, now: number): Promise<DeviceAuth | null> => m().approveDeviceAuth(userCode, accountId, name, now);
export const purgeExpiredDeviceAuth = (now: number): Promise<number> => m().purgeExpiredDeviceAuth(now);
export const consumeDeviceAuth = (deviceCode: string, now: number): Promise<DeviceAuth | null> => m().consumeDeviceAuth(deviceCode, now);
// donnees des modules (plugins), par compte : la valeur est un JSON, lu et verifie par plugin-data.ts
export const getPluginData = (plugin: string, account: string, key: string): Promise<string | null> => m().getPluginData(plugin, account, key);
export const setPluginData = (plugin: string, account: string, key: string, value: string): Promise<void> => m().setPluginData(plugin, account, key, value);
export const removePluginData = (plugin: string, account: string, key: string): Promise<void> => m().removePluginData(plugin, account, key);
export const listPluginDataKeys = (plugin: string, account: string, prefix: string): Promise<string[]> => m().listPluginDataKeys(plugin, account, prefix);
export const findPluginData = (plugin: string, key: string): Promise<{ account: string; value: string }[]> => m().findPluginData(plugin, key);
// abonnements aux notifications web (push.ts)
export const savePushSubscription = (p: PushSubscriptionRow): Promise<void> => m().savePushSubscription(p);
export const listPushSubscriptions = (account: string): Promise<PushSubscriptionRow[]> => m().listPushSubscriptions(account);
export const getPushSubscription = (endpoint: string): Promise<PushSubscriptionRow | null> => m().getPushSubscription(endpoint);
export const removePushSubscription = (endpoint: string): Promise<void> => m().removePushSubscription(endpoint);
