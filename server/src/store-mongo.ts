// Implémentation MongoDB (instance ISNO / à l'échelle). Activée quand MONGO_URL est défini.
import { MongoClient, type Collection } from "mongodb";
import { DEVICE_AUTH_STATE, type Account, type Device, type Pairing, type DeviceAuth, type GoogleDevicePin, type PluginDatum, type PushSubscriptionRow, type BoxBlock } from "./types.js";

const URL = process.env.MONGO_URL ?? "mongodb://mongo:27017";
const DBNAME = process.env.MONGO_DB ?? "isno_cloud";
const client = new MongoClient(URL);
type PairingRow = Pairing & { used: boolean };
const accounts = (): Collection<Account> => client.db(DBNAME).collection<Account>("accounts");
const devices = (): Collection<Device> => client.db(DBNAME).collection<Device>("devices");
const pairings = (): Collection<PairingRow> => client.db(DBNAME).collection<PairingRow>("pairings");
const boxBlocks = (): Collection<BoxBlock> => client.db(DBNAME).collection<BoxBlock>("box_blocks");
const googleDevicePins = (): Collection<GoogleDevicePin> => client.db(DBNAME).collection<GoogleDevicePin>("google_device_pins");
const deviceAuth = (): Collection<DeviceAuth> => client.db(DBNAME).collection<DeviceAuth>("device_auth");
const pluginData = (): Collection<PluginDatum> => client.db(DBNAME).collection<PluginDatum>("plugin_data");
const pushSubs = (): Collection<PushSubscriptionRow> => client.db(DBNAME).collection<PushSubscriptionRow>("push_subscriptions");

export async function init(): Promise<void> {
  await client.connect();
  await accounts().createIndex({ id: 1 }, { unique: true });
  await devices().createIndex({ deviceId: 1 }, { unique: true });
  await pairings().createIndex({ code: 1 }, { unique: true });
  await boxBlocks().createIndex({ deviceId: 1 }, { unique: true });
  await googleDevicePins().createIndex({ accountId: 1, applianceId: 1 }, { unique: true });
  await deviceAuth().createIndex({ deviceCode: 1 }, { unique: true });
  await deviceAuth().createIndex({ userCode: 1 }, { unique: true });
  await pluginData().createIndex({ plugin: 1, account: 1, key: 1 }, { unique: true });
  await pluginData().createIndex({ plugin: 1, key: 1 });
  await pushSubs().createIndex({ endpoint: 1 }, { unique: true });
  await pushSubs().createIndex({ account: 1 });
}
const withAdmin = (a: Account | null): Account | null => (a ? {
  ...a, admin: a.admin ?? false, name: a.name ?? null, failedCount: a.failedCount ?? 0, lockedUntil: a.lockedUntil ?? null,
  totpSecret: a.totpSecret ?? null, totpEnabled: a.totpEnabled ?? false, totpLastStep: a.totpLastStep ?? null, googlePinHash: a.googlePinHash ?? null,
  source: a.source ?? null, missingSince: a.missingSince ?? null, createdAt: a.createdAt ?? null, lastActiveAt: a.lastActiveAt ?? null } : null);
export const getAccount = (id: string): Promise<Account | null> => accounts().findOne({ id }, { projection: { _id: 0 } }).then(withAdmin);
export async function createAccount(id: string, name: string, passHash: string | null, cap: number, admin: boolean): Promise<void> {
  await accounts().insertOne({ id, name, deviceCap: cap, passHash, admin, failedCount: 0, lockedUntil: null, totpSecret: null, totpEnabled: false, totpLastStep: null, googlePinHash: null, source: null, missingSince: null, createdAt: Date.now(), lastActiveAt: null });
}
export async function recordLoginFailure(id: string, maxFailures: number, minutes: number, now: number): Promise<number | null> {
  const a = await accounts().findOneAndUpdate({ id }, { $inc: { failedCount: 1 } }, { returnDocument: "after" });
  if (!a) return null;
  if ((a.failedCount ?? 0) < maxFailures) return null;
  const until = now + minutes * 60_000;
  await accounts().updateOne({ id }, { $set: { failedCount: 0, lockedUntil: until } });
  return until;
}
export async function resetLoginFailures(id: string): Promise<void> { await accounts().updateOne({ id }, { $set: { failedCount: 0, lockedUntil: null } }); }
export async function setTotp(id: string, secret: string | null, enabled: boolean): Promise<void> {
  await accounts().updateOne({ id }, { $set: { totpSecret: secret, totpEnabled: enabled, totpLastStep: null } });
}
export async function setGooglePinHash(id: string, hash: string | null): Promise<void> { await accounts().updateOne({ id }, { $set: { googlePinHash: hash } }); }
export async function setGoogleDevicePin(accountId: string, applianceId: string, hash: string | null): Promise<void> {
  if (hash === null) await googleDevicePins().deleteOne({ accountId, applianceId });
  else await googleDevicePins().updateOne({ accountId, applianceId }, { $set: { pinHash: hash } }, { upsert: true });
}
export async function listGoogleDevicePins(accountId: string): Promise<Record<string, string>> {
  const rows = await googleDevicePins().find({ accountId }, { projection: { _id: 0 } }).toArray();
  return Object.fromEntries(rows.map((r) => [r.applianceId, r.pinHash]));
}
export async function setTotpLastStep(id: string, step: number): Promise<void> { await accounts().updateOne({ id }, { $set: { totpLastStep: step } }); }
export async function setAccountAdmin(id: string, admin: boolean): Promise<void> { await accounts().updateOne({ id }, { $set: { admin } }); }
export async function listAccounts(): Promise<Account[]> {
  const rows = await accounts().find({}, { projection: { _id: 0 } }).toArray();
  return rows.map((a) => withAdmin(a)!).sort((x, y) => Number(y.admin) - Number(x.admin) || x.id.localeCompare(y.id));
}
export async function removeAccount(id: string): Promise<void> {
  await devices().deleteMany({ accountId: id });
  await googleDevicePins().deleteMany({ accountId: id });
  // ce que les modules gardent au nom du compte, et ses abonnements aux notifications, partent avec lui
  await pluginData().deleteMany({ account: id });
  await pushSubs().deleteMany({ account: id });
  await accounts().deleteOne({ id });
}
export async function setAccountPass(id: string, passHash: string): Promise<void> { await accounts().updateOne({ id }, { $set: { passHash } }); }
export const countDevices = (accountId: string): Promise<number> => devices().countDocuments({ accountId });
export const listDevices = (accountId: string): Promise<Device[]> => devices().find({ accountId }, { projection: { _id: 0 } }).toArray();
export const findDevice = (deviceId: string, accountId: string): Promise<Device | null> => devices().findOne({ deviceId, accountId }, { projection: { _id: 0 } });
export const deviceAccount = async (deviceId: string): Promise<string | null> => (await devices().findOne({ deviceId }, { projection: { accountId: 1, _id: 0 } }))?.accountId ?? null;
export async function addDevice(d: Device): Promise<void> { await devices().insertOne({ ...d, pairedAt: Date.now() }); }
/** Note la derniere activite d'un boitier (quel que soit son compte). */
export async function touchDevice(deviceId: string, at: number): Promise<void> { await devices().updateOne({ deviceId }, { $set: { lastSeenAt: at } }); }
export async function touchAccount(id: string, at: number): Promise<void> { await accounts().updateOne({ id }, { $set: { lastActiveAt: at } }); }
export async function renameDevice(deviceId: string, accountId: string, name: string): Promise<void> { await devices().updateOne({ deviceId, accountId }, { $set: { name } }); }
export async function removeDevice(deviceId: string, accountId: string): Promise<void> { await devices().deleteOne({ deviceId, accountId }); }
/** Retire un boitier QUEL QUE SOIT son compte : le boitier s'est oublie lui-meme (voir mqtt.ts). */
export async function releaseDevice(deviceId: string): Promise<void> { await devices().deleteOne({ deviceId }); }
export async function saveBoxBlock(b: BoxBlock): Promise<void> { await boxBlocks().replaceOne({ deviceId: b.deviceId }, { ...b }, { upsert: true }); }
export const listBoxBlocks = (): Promise<BoxBlock[]> => boxBlocks().find({}, { projection: { _id: 0 } }).toArray();
export async function removeBoxBlock(deviceId: string): Promise<void> { await boxBlocks().deleteOne({ deviceId }); }
export async function addPairing(p: Pairing): Promise<void> { await pairings().insertOne({ ...p, used: false }); }
export async function takePairing(code: string): Promise<Pairing | null> {
  const r = await pairings().findOneAndUpdate({ code, used: false }, { $set: { used: true } }, { projection: { _id: 0, used: 0 } });
  return r ? { code: r.code, accountId: r.accountId, deviceId: r.deviceId, name: r.name } : null;
}
export async function ensureAccount(id: string, cap: number, name?: string, source?: string): Promise<void> {
  await accounts().updateOne({ id }, { $setOnInsert: { id, name: null, deviceCap: cap, passHash: null, admin: false, failedCount: 0, lockedUntil: null, totpSecret: null, totpEnabled: false, totpLastStep: null, googlePinHash: null, source: source ?? null, missingSince: null, createdAt: Date.now(), lastActiveAt: null } }, { upsert: true });
  // compte cree par cette source avant que l'origine soit notee : sans origine ni mot de passe, il la prend
  if (source) await accounts().updateOne({ id, source: null, passHash: null }, { $set: { source } });
  // nom connu (annuaire d'un site externe) : pose s'il manque, jamais par-dessus un nom choisi
  if (name) await accounts().updateOne({ id, name: null }, { $set: { name } });
}
export async function claimDevice(deviceId: string, accountId: string, name: string, firmware: string): Promise<boolean> {
  const existing = await devices().findOne({ deviceId });
  if (existing && existing.accountId !== accountId) return false;
  await devices().updateOne({ deviceId }, { $set: { deviceId, accountId, name, firmware }, $setOnInsert: { pairedAt: Date.now() } }, { upsert: true });
  return true;
}

// ---- Device authorization grant (RFC 8628) ----
const noId = { projection: { _id: 0 } } as const;
export async function startDeviceAuth(d: DeviceAuth): Promise<void> { await deviceAuth().insertOne({ ...d }); }
export const getDeviceAuthByUserCode = (userCode: string): Promise<DeviceAuth | null> => deviceAuth().findOne({ userCode }, noId);
export const pollDeviceAuth = (deviceCode: string): Promise<DeviceAuth | null> => deviceAuth().findOne({ deviceCode }, noId);
export async function approveDeviceAuth(userCode: string, accountId: string, name: string, now: number): Promise<DeviceAuth | null> {
  const current = await deviceAuth().findOne({ userCode });
  if (!current) return null;
  const finalName = name.trim().length ? name.trim() : current.deviceId;
  const r = await deviceAuth().findOneAndUpdate(
    { userCode, state: DEVICE_AUTH_STATE.pending, expiresAt: { $gt: now } },
    { $set: { state: DEVICE_AUTH_STATE.approved, accountId, name: finalName } },
    { returnDocument: "after", projection: { _id: 0 } });
  return r ?? null;
}
export async function purgeExpiredDeviceAuth(now: number): Promise<number> {
  return (await deviceAuth().deleteMany({ expiresAt: { $lt: now } })).deletedCount;
}
export async function consumeDeviceAuth(deviceCode: string, now: number): Promise<DeviceAuth | null> {
  const r = await deviceAuth().findOneAndUpdate(
    { deviceCode, state: DEVICE_AUTH_STATE.approved, expiresAt: { $gt: now } },
    { $set: { state: DEVICE_AUTH_STATE.consumed } },
    { returnDocument: "after", projection: { _id: 0 } });
  return r ?? null;
}

/** Rapproche les comptes d'une source de sa liste (voir store-sqlite.ts). */
export async function markMissingAccounts(source: string, present: readonly string[], now: number): Promise<number> {
  await accounts().updateMany({ source, id: { $in: [...present] }, missingSince: { $ne: null } }, { $set: { missingSince: null } });
  await accounts().updateMany({ source, id: { $nin: [...present] }, missingSince: null }, { $set: { missingSince: now } });
  return accounts().countDocuments({ source, id: { $nin: [...present] } });
}

// ── Donnees des modules (plugins), par compte (voir store-sqlite.ts) ──
export async function getPluginData(plugin: string, account: string, key: string): Promise<string | null> {
  return (await pluginData().findOne({ plugin, account, key }, { projection: { _id: 0 } }))?.value ?? null;
}
export async function setPluginData(plugin: string, account: string, key: string, value: string): Promise<void> {
  await pluginData().updateOne({ plugin, account, key }, { $set: { value } }, { upsert: true });
}
export async function removePluginData(plugin: string, account: string, key: string): Promise<void> { await pluginData().deleteOne({ plugin, account, key }); }
export async function listPluginDataKeys(plugin: string, account: string, prefix: string): Promise<string[]> {
  const rows = await pluginData().find({ plugin, account }, { projection: { _id: 0, key: 1 } }).toArray();
  return rows.map((r) => r.key).filter((k) => k.startsWith(prefix)).sort();
}
export async function findPluginData(plugin: string, key: string): Promise<{ account: string; value: string }[]> {
  const rows = await pluginData().find({ plugin, key }, { projection: { _id: 0 } }).toArray();
  return rows.map((r) => ({ account: r.account, value: r.value })).sort((a, b) => a.account.localeCompare(b.account));
}

// ── Abonnements aux notifications web ──
export async function savePushSubscription(p: PushSubscriptionRow): Promise<void> {
  await pushSubs().updateOne({ endpoint: p.endpoint }, { $set: { account: p.account, p256dh: p.p256dh, auth: p.auth, topics: [...p.topics] }, $setOnInsert: { createdAt: p.createdAt } }, { upsert: true });
}
export const listPushSubscriptions = (account: string): Promise<PushSubscriptionRow[]> => pushSubs().find({ account }, { projection: { _id: 0 } }).toArray();
export const getPushSubscription = (endpoint: string): Promise<PushSubscriptionRow | null> => pushSubs().findOne({ endpoint }, { projection: { _id: 0 } });
export async function removePushSubscription(endpoint: string): Promise<void> { await pushSubs().deleteOne({ endpoint }); }
