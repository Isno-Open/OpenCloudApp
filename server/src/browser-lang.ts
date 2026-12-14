// Langue preferee d'un navigateur (en-tete Accept-Language), parmi celles que le portail parle.
// Sert aux pages atteintes de l'exterieur sans langue dans leur chemin (consentement Google Home).

/** La premiere langue de `langs` que le navigateur demande, dans l'ordre de ses `q`, sinon null. */
export function preferredLang<L extends string>(header: string | null, langs: readonly L[]): L | null {
  const ranked = (header ?? "").split(",")
    .map((part) => {
      const [tag = "", ...params] = part.trim().split(";");
      const q = params.map((x) => /^\s*q=([\d.]+)\s*$/.exec(x)?.[1]).find((v) => v !== undefined);
      return { tag: tag.trim().toLowerCase().split("-")[0] ?? "", q: q === undefined ? 1 : Number(q) };
    })
    .filter((x) => x.q > 0)
    .sort((a, b) => b.q - a.q);
  const hit = ranked.find((x) => langs.some((l) => l === x.tag));
  return langs.find((l) => l === hit?.tag) ?? null;
}
