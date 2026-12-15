// Mesure d'audience cote serveur (plugin integre « Statistiques Matomo », server/src/plugins/matomo.ts) :
// ce fichier ne fait que traduire une requete SvelteKit en ce que le plugin accepte d'envoyer. La regle
// de ce qui part (et de ce qui ne part jamais) est dans le plugin, pas ici.
import type { RequestEvent } from '@sveltejs/kit';
import { clientIp, trackEvent, trackNavigation, trackPageView, MATOMO_EVENT_ACTION, MATOMO_EVENT_CATEGORY, type MatomoEventAction, type MatomoHit } from '@opencloudapp/core/plugins/matomo.js';
import { LINK_DECISION, type LinkDecision } from '#lib/google-link.ts';

/** Ce que le plugin recoit d'une requete : motif de sa route (jamais le chemin reel), referent,
 *  navigateur, langue, adresse IP. `route` : celui de la requete, ou celui qu'annonce le navigateur. */
function hitOf(event: RequestEvent, route: string | null = event.route.id): MatomoHit {
  const h = event.request.headers;
  let fallback = '';
  try { fallback = event.getClientAddress(); } catch { /* pas d'adresse de connexion (prerendu) */ }
  return {
    origin: event.url.origin,
    route,
    referer: h.get('referer'),
    ua: h.get('user-agent') ?? '',
    lang: h.get('accept-language') ?? '',
    ip: clientIp(h.get('x-forwarded-for'), fallback),
  };
}

/** Une page vue, si la reponse en est une. Non bloquant : jamais attendu, ne leve jamais. */
export function trackPage(event: RequestEvent, response: Response): void {
  void trackPageView(hitOf(event), event.url.pathname, { method: event.request.method, status: response.status, contentType: response.headers.get('content-type') });
}

/** Une page vue par navigation cote client : le navigateur ne donne que le motif de route, que le plugin
 *  verifie. Non bloquant. */
export function trackClientNavigation(event: RequestEvent, route: string): void {
  void trackNavigation(hitOf(event, route));
}

/** L'evenement Matomo de chaque decision de la page de liaison Google. */
const LINK_DECISION_EVENT = {
  [LINK_DECISION.allow]: MATOMO_EVENT_ACTION.linkAllowed,
  [LINK_DECISION.deny]: MATOMO_EVENT_ACTION.linkDenied,
  [LINK_DECISION.switchAccount]: MATOMO_EVENT_ACTION.linkSwitchAccount,
} as const satisfies Record<LinkDecision, MatomoEventAction>;

/** Signale une decision de liaison Google, puis rend la reponse telle quelle. Non bloquant. */
export function trackedDecision(event: RequestEvent, decision: LinkDecision, response: Response): Response {
  void trackEvent(hitOf(event), { category: MATOMO_EVENT_CATEGORY.googleLink, action: LINK_DECISION_EVENT[decision] });
  return response;
}
