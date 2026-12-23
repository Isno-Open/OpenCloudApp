// Configuration du broker (mosquitto.conf + acl), ecrite par le serveur dans le volume que le broker
// monte en lecture seule. mosquitto.conf vient du dossier config/ du depot (un seul exemplaire), copie
// dans l'image du serveur. L'ACL, elle, se DEDUIT des familles de boitiers installees : une racine de
// topics par famille (docs/FAMILLES.md), le relais y a acces complet, chaque boitier seulement a la
// sienne (`<racine>/<son CN>/#`).
import { mkdirSync, copyFileSync, chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TOPIC_ROOT_RE, BOX_ID_RE } from "./device-families.js";

export const BROKER_CONFIG_DIR = process.env.BROKER_CONFIG_DIR ?? "/broker-config";
const TEMPLATE_DIR = process.env.BROKER_CONFIG_TEMPLATE ?? "/app/broker-config-template";

/** Nom du relais (CN de son certificat, pki.ts). */
const RELAY_USER = "relay";

/** L'ACL du broker pour ces racines de familles. Fonction pure (testable). Une racine invalide est
 *  refusee : elle finirait telle quelle dans un fichier que le broker interprete. */
export function brokerAcl(roots: readonly string[], blocked: readonly string[] = []): string {
  const sorted = [...new Set(roots)].sort();
  for (const r of sorted) if (!TOPIC_ROOT_RE.test(r)) throw new Error(`racine de topics invalide « ${r} »`);
  return [
    "# Engendre par le portail depuis les familles de boitiers installees (broker-config.ts) : ne pas editer.",
    "# Relais backend : acces complet (propriete boitier<->compte verifiee cote app).",
    `user ${RELAY_USER}`,
    ...sorted.map((r) => `topic readwrite ${r}/#`),
    "",
    "# Chaque boitier : sa racine seulement, sous son propre nom (CN de son certificat).",
    ...sorted.map((r) => `pattern readwrite ${r}/%u/#`),
    "",
    // boitiers ecartes (box-guard.ts) : un `deny` a leur nom l'emporte sur le motif commun
    ...[...new Set(blocked)].sort().flatMap((b) => {
      if (!BOX_ID_RE.test(b) || b === RELAY_USER) throw new Error(`boitier ecarte invalide « ${b} »`);
      return [`user ${b}`, ...sorted.map((r) => `topic deny ${r}/${b}/#`), ""];
    }),
  ].join("\n");
}

const readOr = (path: string): string | null => { try { return readFileSync(path, "utf8"); } catch { return null; } };
/** Ecrit la configuration. Rend true si elle a change, ACL ou mosquitto.conf (le broker ne la relit qu'en
 *  redemarrant). */
export function writeBrokerConfig(roots: readonly string[], blocked: readonly string[] = []): boolean {
  mkdirSync(BROKER_CONFIG_DIR, { recursive: true });
  const conf = join(BROKER_CONFIG_DIR, "mosquitto.conf");
  const template = join(TEMPLATE_DIR, "mosquitto.conf");
  const confChanged = readOr(conf) !== readFileSync(template, "utf8");
  copyFileSync(template, conf);
  chmodSync(conf, 0o644);
  const aclPath = join(BROKER_CONFIG_DIR, "acl");
  const acl = brokerAcl(roots, blocked);
  if (readOr(aclPath) === acl) return confChanged;
  writeFileSync(aclPath, acl, { mode: 0o644 });
  chmodSync(aclPath, 0o644);
  return true;
}
