// Donnees qu'un module garde par compte (api.data, module-contract.ts ModuleData). Rangees dans la base du
// portail au nom du plugin : un plugin ne lit et n'ecrit que les siennes (le coeur fixe son identifiant, le
// plugin ne le donne jamais). Effacees avec le compte (store-*.ts removeAccount).
import { DATA_KEY_RE, DATA_VALUE_MAX, type ModuleData } from "./module-contract.js";
import * as store from "./store.js";

/** Ce que le magasin fournit (le vrai, ou un faux dans les essais). */
export type PluginDataStore = Pick<typeof store, "getPluginData" | "setPluginData" | "removePluginData" | "listPluginDataKeys" | "findPluginData">;

/** Un identifiant de compte : celui du magasin, jamais vide. */
const checkAccount = (account: unknown): string => {
  if (typeof account !== "string" || account === "" || account.length > 320) throw new Error("donnees d'un module : compte invalide");
  return account;
};
const checkKey = (key: unknown): string => {
  if (typeof key !== "string" || !DATA_KEY_RE.test(key)) throw new Error(`donnees d'un module : cle invalide (${String(key)})`);
  return key;
};
/** Le JSON d'une valeur, borne ; une valeur qui ne s'ecrit pas en JSON (fonction, undefined) est refusee. */
export function encodeValue(value: unknown): string {
  let raw: string | undefined;
  try { raw = JSON.stringify(value); } catch { raw = undefined; }
  if (raw === undefined) throw new Error("donnees d'un module : valeur non JSON");
  if (Buffer.byteLength(raw, "utf8") > DATA_VALUE_MAX) throw new Error(`donnees d'un module : valeur de plus de ${DATA_VALUE_MAX} octets`);
  return raw;
}
const decode = (raw: string | null): unknown => {
  if (raw === null) return null;
  try { return JSON.parse(raw); } catch { return null; }
};

/** Les donnees du plugin `plugin`, verifiees a chaque appel. */
export function pluginData(plugin: string, io: PluginDataStore = store): ModuleData {
  return {
    get: async (account, key) => decode(await io.getPluginData(plugin, checkAccount(account), checkKey(key))),
    // async : une saisie refusee rend une promesse rejetee, comme une erreur du magasin
    set: async (account, key, value) => io.setPluginData(plugin, checkAccount(account), checkKey(key), encodeValue(value)),
    remove: async (account, key) => io.removePluginData(plugin, checkAccount(account), checkKey(key)),
    keys: async (account, prefix) => {
      if (typeof prefix !== "string" || prefix.length > 128) throw new Error("donnees d'un module : prefixe invalide");
      return io.listPluginDataKeys(plugin, checkAccount(account), prefix);
    },
    find: async (key) => (await io.findPluginData(plugin, checkKey(key))).map((r) => ({ account: r.account, value: decode(r.value) })),
  };
}
