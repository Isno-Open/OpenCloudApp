// Signal d'une navigation cote client (gabarit racine, navigator.sendBeacon), fait suivre au plugin
// « Statistiques Matomo ». Le corps ne porte que le MOTIF de la route ; le plugin le verifie, et n'envoie
// rien s'il est inactif. Toujours 204 : le navigateur n'attend rien, et une saisie refusee ne se signale pas.
import type { RequestHandler } from './$types';
import { AUDIENCE_ROUTE_FIELD } from '#lib/audience.ts';
import { trackClientNavigation } from '#lib/server/audience.ts';

/** Un motif de route tient en quelques centaines d'octets : au-dela, le corps n'est pas lu. */
const BODY_MAX = 1024;
const noContent = (): Response => new Response(null, { status: 204 });

/** Le motif de route annonce par le corps, ou null. */
function routeOf(text: string): string | null {
  try {
    const b: unknown = JSON.parse(text);
    const v: unknown = b !== null && typeof b === 'object' ? Object.getOwnPropertyDescriptor(b, AUDIENCE_ROUTE_FIELD)?.value : undefined;
    return typeof v === 'string' ? v : null;
  } catch { return null; }
}

export const POST: RequestHandler = async (event) => {
  const text = await event.request.text().catch(() => '');
  const route = text.length > BODY_MAX ? null : routeOf(text);
  if (route !== null) trackClientNavigation(event, route);
  return noContent();
};
