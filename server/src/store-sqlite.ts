// Implémentation SQLite (défaut self-host : léger, embarqué, un seul conteneur). Vraie DB (ACID,
// transactions). API async pour partager l'interface avec Mongo (better-sqlite3 est synchrone).
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DEVICE_AUTH_STATE, type Account, type Device, type Pairing, type DeviceAuth, type PushSubscriptionRow, type BoxBlock } from "./types.js";

const DB_PATH = process.env.DB_PATH ?? "/data/isno-cloud.db";
mkdirSync(dirname(DB_PATH), { recursive: true });
const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.exec(`
  CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, device_cap INTEGER NOT NULL DEFAULT 5, pass_hash TEXT, admin INTEGER NOT NULL DEFAULT 0, name TEXT);
  CREATE TABLE IF NOT EXISTS devices (device_id TEXT PRIMARY KEY, account_id TEXT NOT NULL, name TEXT NOT NULL, firmware TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS box_blocks (device_id TEXT PRIMARY KEY, reason TEXT NOT NULL, until INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS google_device_pins (account_id TEXT NOT NULL, appliance_id TEXT NOT NULL, pin_hash TEXT NOT NULL, PRIMARY KEY (account_id, appliance_id));
  CREATE TABLE IF NOT EXISTS pairings (code TEXT PRIMARY KEY, account_id TEXT NOT NULL, device_id TEXT NOT NULL, name TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS plugin_data (plugin TEXT NOT NULL, account_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (plugin, account_id, key));
  CREATE TABLE IF NOT EXISTS push_subscriptions (endpoint TEXT PRIMARY KEY, account_id TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, topics TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS device_auth (
    device_code TEXT PRIMARY KEY, user_code TEXT UNIQUE NOT NULL, device_id TEXT NOT NULL, firmware TEXT NOT NULL,
    state TEXT NOT NULL, account_id TEXT, name TEXT, expires_at INTEGER NOT NULL
  );
`);
// Migrations : colonnes ajoutees apres coup (role operateur, nom). Plus de compte « admin » seme :
// le premier operateur est cree a l'installation, avec son e-mail, son nom et son mot de passe.
const accountCols = db.prepare("PRAGMA table_info(accounts)").all() as { name: string }[];
if (!accountCols.some((c) => c.name === "admin")) db.exec("ALTER TABLE accounts ADD COLUMN admin INTEGER NOT NULL DEFAULT 0");
for (const [col, def] of [["name", "TEXT"], ["failed_count", "INTEGER NOT NULL DEFAULT 0"], ["locked_until", "INTEGER"],
  ["totp_secret", "TEXT"], ["totp_enabled", "INTEGER NOT NULL DEFAULT 0"], ["totp_last_step", "INTEGER"], ["google_pin_hash", "TEXT"],
  ["source", "TEXT"], ["missing_since", "INTEGER"], ["created_at", "INTEGER"], ["last_active_at", "INTEGER"]] as const)
  if (!accountCols.some((c) => c.name === col)) db.exec(`ALTER TABLE accounts ADD COLUMN ${col} ${def}`);

// Derniere activite d'un boitier (relais), ajoutee apres coup.
const deviceCols = db.prepare("PRAGMA table_info(devices)").all() as { name: string }[];
if (!deviceCols.some((c) => c.name === "last_seen_at")) db.exec("ALTER TABLE devices ADD COLUMN last_seen_at INTEGER");
if (!deviceCols.some((c) => c.name === "paired_at")) db.exec("ALTER TABLE devices ADD COLUMN paired_at INTEGER");
const DEVICE_COLS = "device_id AS deviceId, account_id AS accountId, name, firmware, last_seen_at AS lastSeenAt, paired_at AS pairedAt";

type AccountRow = { id: string; name: string | null; deviceCap: number; passHash: string | null; admin: number;
  failedCount: number; lockedUntil: number | null; totpSecret: string | null; totpEnabled: number; totpLastStep: number | null; googlePinHash: string | null;
  source: string | null; missingSince: number | null; createdAt: number | null; lastActiveAt: number | null };
const ACCOUNT_COLS = "id, name, device_cap AS deviceCap, pass_hash AS passHash, admin, failed_count AS failedCount, locked_until AS lockedUntil, totp_secret AS totpSecret, totp_enabled AS totpEnabled, totp_last_step AS totpLastStep, google_pin_hash AS googlePinHash, source, missing_since AS missingSince, created_at AS createdAt, last_active_at AS lastActiveAt";
const rowToAccount = (r: AccountRow | undefined): Account | null =>
  r ? { id: r.id, name: r.name, deviceCap: r.deviceCap, passHash: r.passHash, admin: !!r.admin,
        failedCount: r.failedCount ?? 0, lockedUntil: r.lockedUntil, totpSecret: r.totpSecret, totpEnabled: !!r.totpEnabled, totpLastStep: r.totpLastStep, googlePinHash: r.googlePinHash ?? null,
        source: r.source ?? null, missingSince: r.missingSince ?? null, createdAt: r.createdAt ?? null, lastActiveAt: r.lastActiveAt ?? null } : null;

export function init(): Promise<void> { return Promise.resolve(); }
export function getAccount(id: string): Promise<Account | null> {
  const r = db.prepare(`SELECT ${ACCOUNT_COLS} FROM accounts WHERE id = ?`).get(id) as AccountRow | undefined;
  return Promise.resolve(rowToAccount(r));
}
export function createAccount(id: string, name: string, passHash: string | null, cap: number, admin: boolean): Promise<void> {
  db.prepare("INSERT INTO accounts (id, name, device_cap, pass_hash, admin, created_at) VALUES (?,?,?,?,?,?)").run(id, name, cap, passHash, admin ? 1 : 0, Date.now());
  return Promise.resolve();
}
/** Echec de connexion : incremente ; au seuil, bloque jusqu'a now + minutes. Rend la fin de blocage, ou null. */
export function recordLoginFailure(id: string, maxFailures: number, minutes: number, now: number): Promise<number | null> {
  const tx = db.transaction((): number | null => {
    const r = db.prepare("SELECT failed_count AS n FROM accounts WHERE id = ?").get(id) as { n: number } | undefined;
    if (!r) return null;
    const n = r.n + 1;
    const until = n >= maxFailures ? now + minutes * 60_000 : null;
    db.prepare("UPDATE accounts SET failed_count = ?, locked_until = ? WHERE id = ?").run(until ? 0 : n, until, id);
    return until;
  });
  return Promise.resolve(tx());
}
export function resetLoginFailures(id: string): Promise<void> {
  db.prepare("UPDATE accounts SET failed_count = 0, locked_until = NULL WHERE id = ?").run(id); return Promise.resolve();
}
export function setTotp(id: string, secret: string | null, enabled: boolean): Promise<void> {
  db.prepare("UPDATE accounts SET totp_secret = ?, totp_enabled = ?, totp_last_step = NULL WHERE id = ?").run(secret, enabled ? 1 : 0, id); return Promise.resolve();
}
export function setGooglePinHash(id: string, hash: string | null): Promise<void> {
  db.prepare("UPDATE accounts SET google_pin_hash = ? WHERE id = ?").run(hash, id); return Promise.resolve();
}
export function setGoogleDevicePin(accountId: string, applianceId: string, hash: string | null): Promise<void> {
  if (hash === null) db.prepare("DELETE FROM google_device_pins WHERE account_id = ? AND appliance_id = ?").run(accountId, applianceId);
  else db.prepare("INSERT INTO google_device_pins (account_id, appliance_id, pin_hash) VALUES (?,?,?) ON CONFLICT(account_id, appliance_id) DO UPDATE SET pin_hash = excluded.pin_hash").run(accountId, applianceId, hash);
  return Promise.resolve();
}
export function listGoogleDevicePins(accountId: string): Promise<Record<string, string>> {
  const rows = db.prepare("SELECT appliance_id AS applianceId, pin_hash AS pinHash FROM google_device_pins WHERE account_id = ?").all(accountId) as { applianceId: string; pinHash: string }[];
  return Promise.resolve(Object.fromEntries(rows.map((r) => [r.applianceId, r.pinHash])));
}
export function setTotpLastStep(id: string, step: number): Promise<void> {
  db.prepare("UPDATE accounts SET totp_last_step = ? WHERE id = ?").run(step, id); return Promise.resolve();
}
export function setAccountAdmin(id: string, admin: boolean): Promise<void> {
  db.prepare("UPDATE accounts SET admin = ? WHERE id = ?").run(admin ? 1 : 0, id); return Promise.resolve();
}
export function listAccounts(): Promise<Account[]> {
  const rows = db.prepare(`SELECT ${ACCOUNT_COLS} FROM accounts ORDER BY admin DESC, id`).all() as AccountRow[];
  return Promise.resolve(rows.map((r) => rowToAccount(r)!));
}
export function removeAccount(id: string): Promise<void> {
  const tx = db.transaction((a: string) => {
    db.prepare("DELETE FROM devices WHERE account_id = ?").run(a);
    db.prepare("DELETE FROM google_device_pins WHERE account_id = ?").run(a);
    // ce que les modules gardent au nom du compte, et ses abonnements aux notifications, partent avec lui
    db.prepare("DELETE FROM plugin_data WHERE account_id = ?").run(a);
    db.prepare("DELETE FROM push_subscriptions WHERE account_id = ?").run(a);
    db.prepare("DELETE FROM accounts WHERE id = ?").run(a);
  });
  tx(id);
  return Promise.resolve();
}
export function setAccountPass(id: string, passHash: string): Promise<void> {
  db.prepare("UPDATE accounts SET pass_hash = ? WHERE id = ?").run(passHash, id); return Promise.resolve();
}
export function countDevices(accountId: string): Promise<number> {
  return Promise.resolve((db.prepare("SELECT COUNT(*) AS n FROM devices WHERE account_id = ?").get(accountId) as { n: number }).n);
}
export function listDevices(accountId: string): Promise<Device[]> {
  return Promise.resolve(db.prepare(`SELECT ${DEVICE_COLS} FROM devices WHERE account_id = ?`).all(accountId) as Device[]);
}
export function findDevice(deviceId: string, accountId: string): Promise<Device | null> {
  const r = db.prepare(`SELECT ${DEVICE_COLS} FROM devices WHERE device_id = ? AND account_id = ?`).get(deviceId, accountId) as Device | undefined;
  return Promise.resolve(r ?? null);
}
export function deviceAccount(deviceId: string): Promise<string | null> {
  const r = db.prepare("SELECT account_id AS accountId FROM devices WHERE device_id = ?").get(deviceId);
  const a = r !== null && typeof r === "object" ? Object.getOwnPropertyDescriptor(r, "accountId")?.value : undefined;
  return Promise.resolve(typeof a === "string" ? a : null);
}
export function addDevice(d: Device): Promise<void> {
  db.prepare("INSERT INTO devices (device_id, account_id, name, firmware, paired_at) VALUES (?,?,?,?,?)").run(d.deviceId, d.accountId, d.name, d.firmware, Date.now()); return Promise.resolve();
}
/** Note la derniere activite d'un compte (l'appelant limite la frequence). */
export function touchAccount(accountId: string, at: number): Promise<void> {
  db.prepare("UPDATE accounts SET last_active_at = ? WHERE id = ?").run(at, accountId); return Promise.resolve();
}
/** Note la derniere activite d'un boitier (quel que soit son compte). */
export function touchDevice(deviceId: string, at: number): Promise<void> {
  db.prepare("UPDATE devices SET last_seen_at = ? WHERE device_id = ?").run(at, deviceId); return Promise.resolve();
}
// Enregistre (ou ré-enregistre) un appareil pour un compte. Idempotent : un ré-enrôlement du MÊME
// appareil par le MÊME compte met à jour ; un appareil déjà détenu par un AUTRE compte est refusé.
export function claimDevice(deviceId: string, accountId: string, name: string, firmware: string): Promise<boolean> {
  const tx = db.transaction((): boolean => {
    const r = db.prepare("SELECT account_id AS accountId FROM devices WHERE device_id = ?").get(deviceId) as { accountId: string } | undefined;
    if (!r) { db.prepare("INSERT INTO devices (device_id, account_id, name, firmware, paired_at) VALUES (?,?,?,?,?)").run(deviceId, accountId, name, firmware, Date.now()); return true; }
    if (r.accountId !== accountId) return false;
    db.prepare("UPDATE devices SET name = ?, firmware = ? WHERE device_id = ?").run(name, firmware, deviceId);
    return true;
  });
  return Promise.resolve(tx());
}
export function renameDevice(deviceId: string, accountId: string, name: string): Promise<void> {
  db.prepare("UPDATE devices SET name = ? WHERE device_id = ? AND account_id = ?").run(name, deviceId, accountId); return Promise.resolve();
}
export function removeDevice(deviceId: string, accountId: string): Promise<void> {
  db.prepare("DELETE FROM devices WHERE device_id = ? AND account_id = ?").run(deviceId, accountId); return Promise.resolve();
}
/** Retire un boitier QUEL QUE SOIT son compte : le boitier s'est oublie lui-meme (voir mqtt.ts). */
export function releaseDevice(deviceId: string): Promise<void> {
  db.prepare("DELETE FROM devices WHERE device_id = ?").run(deviceId); return Promise.resolve();
}
export function saveBoxBlock(b: BoxBlock): Promise<void> {
  db.prepare("INSERT OR REPLACE INTO box_blocks (device_id, reason, until) VALUES (?,?,?)").run(b.deviceId, b.reason, b.until); return Promise.resolve();
}
export function listBoxBlocks(): Promise<BoxBlock[]> {
  return Promise.resolve(db.prepare("SELECT device_id AS deviceId, reason, until FROM box_blocks").all() as BoxBlock[]);
}
export function removeBoxBlock(deviceId: string): Promise<void> {
  db.prepare("DELETE FROM box_blocks WHERE device_id = ?").run(deviceId); return Promise.resolve();
}
export function addPairing(p: Pairing): Promise<void> {
  db.prepare("INSERT INTO pairings (code, account_id, device_id, name, used) VALUES (?,?,?,?,0)").run(p.code, p.accountId, p.deviceId, p.name); return Promise.resolve();
}
export function takePairing(code: string): Promise<Pairing | null> {
  const tx = db.transaction((c: string): Pairing | null => {
    const r = db.prepare("SELECT code, account_id AS accountId, device_id AS deviceId, name FROM pairings WHERE code = ? AND used = 0").get(c) as Pairing | undefined;
    if (!r) return null;
    db.prepare("UPDATE pairings SET used = 1 WHERE code = ?").run(c);
    return r;
  });
  return Promise.resolve(tx(code));
}
export function ensureAccount(id: string, cap: number, name?: string, source?: string): Promise<void> {
  db.prepare("INSERT OR IGNORE INTO accounts (id, device_cap, source, created_at) VALUES (?, ?, ?, ?)").run(id, cap, source ?? null, Date.now());
  // compte cree par cette source avant que l'origine soit notee : sans origine ni mot de passe, il la prend
  if (source) db.prepare("UPDATE accounts SET source = ? WHERE id = ? AND source IS NULL AND pass_hash IS NULL").run(source, id);
  // nom connu (annuaire d'un site externe) : pose s'il manque, jamais par-dessus un nom choisi
  if (name) db.prepare("UPDATE accounts SET name = ? WHERE id = ? AND name IS NULL").run(name, id);
  return Promise.resolve();
}

/** Rapproche les comptes d'une source de sa liste : absents -> marques (date gardee si deja marques),
 *  presents -> demarques. Rend le nombre de comptes marques. */
export function markMissingAccounts(source: string, present: readonly string[], now: number): Promise<number> {
  const keep = new Set(present);
  const tx = db.transaction((): number => {
    const rows = db.prepare("SELECT id, missing_since AS m FROM accounts WHERE source = ?").all(source) as { id: string; m: number | null }[];
    let missing = 0;
    for (const r of rows) {
      if (keep.has(r.id)) { if (r.m !== null) db.prepare("UPDATE accounts SET missing_since = NULL WHERE id = ?").run(r.id); }
      else { missing++; if (r.m === null) db.prepare("UPDATE accounts SET missing_since = ? WHERE id = ?").run(now, r.id); }
    }
    return missing;
  });
  return Promise.resolve(tx());
}

// ---- Device authorization grant (RFC 8628) ----
const AUTH_COLS = "device_code AS deviceCode, user_code AS userCode, device_id AS deviceId, firmware, state, account_id AS accountId, name, expires_at AS expiresAt";
export function startDeviceAuth(d: DeviceAuth): Promise<void> {
  db.prepare("INSERT INTO device_auth (device_code, user_code, device_id, firmware, state, account_id, name, expires_at) VALUES (?,?,?,?,?,?,?,?)")
    .run(d.deviceCode, d.userCode, d.deviceId, d.firmware, d.state, d.accountId, d.name, d.expiresAt);
  return Promise.resolve();
}
export function getDeviceAuthByUserCode(userCode: string): Promise<DeviceAuth | null> {
  const r = db.prepare(`SELECT ${AUTH_COLS} FROM device_auth WHERE user_code = ?`).get(userCode) as DeviceAuth | undefined;
  return Promise.resolve(r ?? null);
}
export function pollDeviceAuth(deviceCode: string): Promise<DeviceAuth | null> {
  const r = db.prepare(`SELECT ${AUTH_COLS} FROM device_auth WHERE device_code = ?`).get(deviceCode) as DeviceAuth | undefined;
  return Promise.resolve(r ?? null);
}
// L'utilisateur connecté approuve : pending -> approved (rattache le compte et le nom). Transactionnel :
// n'approuve qu'une demande encore en attente et non expirée.
export function approveDeviceAuth(userCode: string, accountId: string, name: string, now: number): Promise<DeviceAuth | null> {
  const tx = db.transaction((): DeviceAuth | null => {
    const r = db.prepare(`SELECT ${AUTH_COLS} FROM device_auth WHERE user_code = ?`).get(userCode) as DeviceAuth | undefined;
    if (!r || r.state !== DEVICE_AUTH_STATE.pending || r.expiresAt < now) return null;
    const finalName = name.trim().length ? name.trim() : r.deviceId;
    db.prepare("UPDATE device_auth SET state = ?, account_id = ?, name = ? WHERE user_code = ?").run(DEVICE_AUTH_STATE.approved, accountId, finalName, userCode);
    return { ...r, state: DEVICE_AUTH_STATE.approved, accountId, name: finalName };
  });
  return Promise.resolve(tx());
}
// Purge des demandes expirées (la route de démarrage est publique : la table ne doit pas grossir).
export function purgeExpiredDeviceAuth(now: number): Promise<number> {
  return Promise.resolve(db.prepare("DELETE FROM device_auth WHERE expires_at < ?").run(now).changes);
}
// La box interroge et récupère son certificat : approved -> consumed, une seule fois.
export function consumeDeviceAuth(deviceCode: string, now: number): Promise<DeviceAuth | null> {
  const tx = db.transaction((): DeviceAuth | null => {
    const r = db.prepare(`SELECT ${AUTH_COLS} FROM device_auth WHERE device_code = ?`).get(deviceCode) as DeviceAuth | undefined;
    if (!r || r.state !== DEVICE_AUTH_STATE.approved || r.expiresAt < now) return null;
    db.prepare("UPDATE device_auth SET state = ? WHERE device_code = ?").run(DEVICE_AUTH_STATE.consumed, deviceCode);
    return { ...r, state: DEVICE_AUTH_STATE.consumed };
  });
  return Promise.resolve(tx());
}

// ── Donnees des modules (plugins), par compte ──
export function getPluginData(plugin: string, account: string, key: string): Promise<string | null> {
  const r = db.prepare("SELECT value FROM plugin_data WHERE plugin = ? AND account_id = ? AND key = ?").get(plugin, account, key) as { value: string } | undefined;
  return Promise.resolve(r?.value ?? null);
}
export function setPluginData(plugin: string, account: string, key: string, value: string): Promise<void> {
  db.prepare("INSERT INTO plugin_data (plugin, account_id, key, value) VALUES (?,?,?,?) ON CONFLICT(plugin, account_id, key) DO UPDATE SET value = excluded.value").run(plugin, account, key, value);
  return Promise.resolve();
}
export function removePluginData(plugin: string, account: string, key: string): Promise<void> {
  db.prepare("DELETE FROM plugin_data WHERE plugin = ? AND account_id = ? AND key = ?").run(plugin, account, key); return Promise.resolve();
}
/** Cles du compte qui commencent par `prefix` (compare a la lettre : pas de LIKE, dont _ et % sont des jokers). */
export function listPluginDataKeys(plugin: string, account: string, prefix: string): Promise<string[]> {
  const rows = db.prepare("SELECT key FROM plugin_data WHERE plugin = ? AND account_id = ? AND substr(key, 1, ?) = ? ORDER BY key").all(plugin, account, prefix.length, prefix) as { key: string }[];
  return Promise.resolve(rows.map((r) => r.key));
}
export function findPluginData(plugin: string, key: string): Promise<{ account: string; value: string }[]> {
  return Promise.resolve(db.prepare("SELECT account_id AS account, value FROM plugin_data WHERE plugin = ? AND key = ? ORDER BY account_id").all(plugin, key) as { account: string; value: string }[]);
}

// ── Abonnements aux notifications web ──
type PushRow = { endpoint: string; account: string; p256dh: string; auth: string; topics: string; createdAt: number };
const PUSH_COLS = "endpoint, account_id AS account, p256dh, auth, topics, created_at AS createdAt";
const readTopics = (raw: string): string[] => {
  try { const v: unknown = JSON.parse(raw); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
};
const rowToPush = (r: PushRow): PushSubscriptionRow => ({ ...r, topics: readTopics(r.topics) });
/** Enregistre un abonnement ; une adresse deja connue est reprise par ce compte, avec ces cles et ces sujets. */
export function savePushSubscription(p: PushSubscriptionRow): Promise<void> {
  db.prepare(`INSERT INTO push_subscriptions (endpoint, account_id, p256dh, auth, topics, created_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(endpoint) DO UPDATE SET account_id = excluded.account_id, p256dh = excluded.p256dh, auth = excluded.auth, topics = excluded.topics`)
    .run(p.endpoint, p.account, p.p256dh, p.auth, JSON.stringify(p.topics), p.createdAt);
  return Promise.resolve();
}
export function listPushSubscriptions(account: string): Promise<PushSubscriptionRow[]> {
  return Promise.resolve((db.prepare(`SELECT ${PUSH_COLS} FROM push_subscriptions WHERE account_id = ?`).all(account) as PushRow[]).map(rowToPush));
}
export function getPushSubscription(endpoint: string): Promise<PushSubscriptionRow | null> {
  const r = db.prepare(`SELECT ${PUSH_COLS} FROM push_subscriptions WHERE endpoint = ?`).get(endpoint) as PushRow | undefined;
  return Promise.resolve(r ? rowToPush(r) : null);
}
export function removePushSubscription(endpoint: string): Promise<void> {
  db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(endpoint); return Promise.resolve();
}
