// Émission d'un certificat device signé par la CA de l'instance (voir pki.ts : créée au premier
// démarrage, la clé ne quitte jamais le dossier privé du serveur). Le serveur génère la clé ET le cert (modèle "serveur-généré +
// auto-import" côté firmware) : le boîtier reçoit le bundle au pairing, rien à coller.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PKI_FILES, RELAY_CN } from "./pki.js";

/** Nom qu'un certificat de boîtier peut porter : un segment simple. Un « / » ou un « = » ajouterait un champ au sujet
 *  (openssl -subj) et changerait le CN, un « + » ou un « # » deviendrait un joker de topic. */
const DEVICE_CN_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** Émet {ca, cert, key} pour un device. Le CN = deviceId = segment d'isolation de l'ACL du broker. */
export function issueDeviceCert(deviceId: string): { ca: string; cert: string; key: string } {
  if (!DEVICE_CN_RE.test(deviceId) || deviceId.toLowerCase() === RELAY_CN) throw new Error("identifiant de boîtier refusé");
  const wd = mkdtempSync(join(tmpdir(), "ael-"));
  try {
    const key = join(wd, "d.key"), csr = join(wd, "d.csr"), crt = join(wd, "d.crt");
    execFileSync("openssl", ["genrsa", "-out", key, "2048"], { stdio: "ignore" });
    execFileSync("openssl", ["req", "-new", "-key", key, "-subj", `/O=ISNO Cloud/CN=${deviceId}`, "-out", csr], { stdio: "ignore" });
    execFileSync("openssl", ["x509", "-req", "-in", csr, "-CA", PKI_FILES.caCrt,
      "-CAkey", PKI_FILES.caKey, "-CAcreateserial", "-sha256", "-days", "1825", "-out", crt], { stdio: "ignore" });
    return {
      ca: readFileSync(PKI_FILES.caCrt, "utf8"),
      cert: readFileSync(crt, "utf8"),
      key: readFileSync(key, "utf8"),
    };
  } finally {
    rmSync(wd, { recursive: true, force: true });
  }
}
