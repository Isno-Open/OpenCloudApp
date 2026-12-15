// Decision de consentement (Autoriser / Refuser) de l'account linking Google Home. Endpoint SEPARE de la
// page : la reponse redirige vers l'adresse de redirection de Google, qui est EXTERNE, ce que le helper
// redirect() de SvelteKit refuse depuis une page/action (redirect_external_not_allowed). Un endpoint, lui,
// rend une Response libre, donc une redirection externe. Chaque decision menee a bien est signalee aux
// statistiques (plugin Matomo, s'il est actif) : evenement « Liaison Google », sans compte ni code.
import type { RequestHandler } from './$types';
import { error } from '@sveltejs/kit';
import { resolveAccountId, plugins } from '#lib/server/auth.ts';
import { googleHomeReady, validRedirect, makeAuthCode } from '#lib/server/google-oauth.ts';
import { readBody } from '#lib/server/http.ts';
import { LINK_DECISION, isLinkPageReturn } from '#lib/google-link.ts';
import { logoutCookies, externalLogoutUrl } from '@opencloudapp/core/auth-provider.js';
import { trackedDecision } from '#lib/server/audience.ts';

/** Redirige (303) vers Google avec un parametre (code ou error), en conservant l'etat. */
function toGoogle(redirectUri: string, params: Record<string, string>): Response {
  const dest = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v) dest.searchParams.set(k, v);
  return new Response(null, { status: 303, headers: { location: dest.toString() } });
}

export const POST: RequestHandler = async (event) => {
  const { request } = event;
  if (!(await googleHomeReady())) throw error(404);
  const b = await readBody(request);
  const redirectUri = String(b.redirect_uri ?? ''), state = String(b.state ?? ''), decision = String(b.decision ?? '');
  if (!validRedirect(redirectUri)) throw error(400, 'Redirection invalide.');
  if (decision === LINK_DECISION.deny) return trackedDecision(event, LINK_DECISION.deny, toGoogle(redirectUri, { error: 'access_denied', state }));
  if (decision === LINK_DECISION.switchAccount) {
    // changer de compte : on ferme la session de TOUS les providers (comme /api/logout), puis on rouvre la
    // page de liaison, qui propose alors de se connecter. Retour limite a cette page (pas de redirection ouverte).
    const back = String(b.back ?? '');
    if (!isLinkPageReturn(back)) throw error(400, 'Retour invalide.');
    await plugins();
    if (externalLogoutUrl() !== null) throw error(400, 'Changement de compte indisponible : déconnexion par le site externe.');
    const headers = new Headers({ location: back });
    for (const c of logoutCookies()) headers.append('Set-Cookie', c);
    return trackedDecision(event, LINK_DECISION.switchAccount, new Response(null, { status: 303, headers }));
  }
  if (decision !== LINK_DECISION.allow) throw error(400, 'Décision inconnue.');
  const account = await resolveAccountId(request);   // cookie de session (first-party)
  if (!account) throw error(401, 'Non connecté.');
  const code = makeAuthCode(account);
  if (!code) throw error(500, 'Signature indisponible.');
  return trackedDecision(event, LINK_DECISION.allow, toGoogle(redirectUri, { code, state }));
};
