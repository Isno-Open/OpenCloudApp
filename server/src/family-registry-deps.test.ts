// Le registre des familles (device-families.ts) est ce contre quoi un plugin de famille s'eprouve, dans SON depot
// (OpenProfalux cloud-plugin, sous-module), avec ses seules dependances. S'il atteint le magasin, la compilation
// du plugin tire mongodb et better-sqlite3, qu'il n'a pas : constate le 2026-12-07 apres l'arrivee des evenements
// des modules (box-events.ts importait store.ts). Tout import compte, meme de type : le compilateur suit les deux.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(process.cwd(), "src");
/** Ce qu'un plugin de famille n'a pas : la base de donnees, et ce qui la choisit. */
const FORBIDDEN = ["store.ts", "store-sqlite.ts", "store-mongo.ts"] as const;
/** Imports relatifs d'un fichier source (statiques, de type, dynamiques). */
const IMPORT_RE = /(?:from\s+|import\s*\(\s*|import\s+)"\.\/([^"]+)\.js"/g;

/** Les fichiers du coeur qu'atteint `entry`, de proche en proche. */
function reachable(entry: string, read: (file: string) => string): Set<string> {
  const seen = new Set<string>();
  const todo = [entry];
  while (todo.length) {
    const f = todo.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    for (const m of read(f).matchAll(IMPORT_RE)) todo.push(`${m[1]}.ts`);
  }
  return seen;
}

test("le registre des familles n'atteint pas le magasin (un plugin de famille s'eprouve sans base de donnees)", () => {
  const read = (f: string): string => readFileSync(join(SRC, f), "utf8");
  const deps = reachable("device-families.ts", read);
  for (const f of FORBIDDEN) assert.equal(deps.has(f), false, `device-families.ts atteint ${f} : ${[...deps].join(", ")}`);
  // la garde sait echouer : un import du magasin, meme de type, se voit
  const fake = (f: string): string => (f === "device-families.ts" ? 'import type { Device } from "./store.js";' : read(f));
  assert.equal(reachable("device-families.ts", fake).has("store-sqlite.ts"), true);
});
