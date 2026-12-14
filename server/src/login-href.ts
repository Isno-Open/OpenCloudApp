// Adresse de la page de connexion externe (SSO), completee de ce que le visiteur a decide sur le portail.
// Le site de connexion recoit des decisions (langue, retour), il ne re-deduit rien de l'adresse du portail.

export type LoginChoice = {
  /** langue choisie sur le portail ; null : aucune, le site de connexion prend celle du navigateur */
  lang: string | null;
  /** chemin du portail ou revenir une fois connecte (une liaison en cours), ou null */
  back: string | null;
  /** accueil du portail dans la langue choisie, quand il n'y a pas de retour */
  home: string;
  /** hote de la requete, pour reconnaitre un `next` qui pointe sur ce portail */
  host: string;
};

/**
 * `ext` est l'adresse reglee par l'operateur (ex. https://www.isno.fr/compte?next=https://app.isno.fr/).
 * - `lang` est pose quand le visiteur a choisi une langue ;
 * - `next`, s'il pointe sur ce portail, devient `back` ou l'accueil dans la langue choisie, resolus sur
 *   l'adresse PUBLIQUE de `next` (le serveur, derriere son proxy, se voit en http). Un `next` vers un
 *   autre site reste celui de l'operateur.
 */
export function externalLoginHref(ext: string, c: LoginChoice): string {
  const u = new URL(ext);
  if (c.lang !== null) u.searchParams.set("lang", c.lang);
  const next = u.searchParams.get("next");
  const portal = next && URL.canParse(next) ? new URL(next) : null;
  if (portal && portal.host === c.host) {
    // un retour sur CE portail seulement : l'adresse resolue doit garder son origine (« //autre.site »,
    // « /\autre.site » ou une tabulation glissee en sortiraient), sinon l'accueil
    const back = c.back === null ? null : new URL(c.back, portal.origin);
    const to = back && back.origin === portal.origin ? back : new URL(c.home, portal.origin);
    u.searchParams.set("next", to.toString());
  }
  return u.toString();
}
