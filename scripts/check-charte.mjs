// La charte du cloud (web/src/lib/styles/charte.css) est une COPIE de la charte commune des interfaces ISNO,
// dont le depot Isno-Open/isno-ui est proprietaire (src/styles/tokens.css). Ce controle lit le fichier du
// proprietaire a l'adresse figee sur le commit ecrit dans l'en-tete de la copie, et refuse toute divergence.
// Il refuse aussi un fichier du proprietaire absent ou vide : une copie reduite a son en-tete et un fichier vide
// sont egaux, et le controle passerait alors sans avoir rien compare. (Une copie vide face a un proprietaire
// non vide est deja refusee par la comparaison.) Appele par « npm run build » du web (donc par l'image
// docker) ; scripts/mutations.py verifie en CI que cet appel existe et que chaque refus sait echouer.
// Les couleurs de bande radio (--band-868, --band-433) ne sont pas dans la charte commune mais dans
// OpenProfalux (ui/src/styles/bands.css) ; le cloud n'en utilise pas, ce controle ne les lit donc pas.
//   node scripts/check-charte.mjs [chemin de la copie]
import { readFileSync } from "node:fs";

const OWNER_REPO = "Isno-Open/isno-ui";
const OWNER_PATH = "src/styles/tokens.css";
const HEADER_LINES = 4;   // l'en-tete de la copie (proprietaire, reference), absent chez le proprietaire
const REF_RE = /isno-ui@([0-9a-f]{40})\b/;

const fail = (msg) => { console.error(`charte : ${msg}`); process.exit(1); };

const copyPath = process.argv[2] ?? new URL("../web/src/lib/styles/charte.css", import.meta.url).pathname;
const copy = readFileSync(copyPath, "utf8");
const header = copy.split("\n").slice(0, HEADER_LINES).join("\n");
const ref = REF_RE.exec(header)?.[1];
if (!ref) fail(`reference du proprietaire (${OWNER_REPO}@<commit de 40 caracteres>) introuvable dans l'en-tete de ${copyPath}`);
const body = copy.split("\n").slice(HEADER_LINES).join("\n");

const url = `https://raw.githubusercontent.com/${OWNER_REPO}/${ref}/${OWNER_PATH}`;
const res = await fetch(url);
if (!res.ok) fail(`lecture du proprietaire impossible (${res.status}) : ${url}`);
const owner = await res.text();
if (owner.trim() === "") fail(`fichier du proprietaire vide : ${url}`);

if (body !== owner) {
  fail(`${copyPath} differe de ${OWNER_REPO}@${ref.slice(0, 7)}:${OWNER_PATH}. Recopier le fichier du proprietaire, ne pas le retoucher ici.`);
}
console.log(`charte : identique a ${OWNER_REPO}@${ref.slice(0, 7)}:${OWNER_PATH}`);
