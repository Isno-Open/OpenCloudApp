// Signal des navigations cote client pour les statistiques (plugin « Statistiques Matomo ») : le routeur de
// SvelteKit change de page sans redemander de HTML, le serveur ne la voit donc pas. Le gabarit previent le
// portail, qui fait suivre a Matomo. Vocabulaire partage entre le gabarit (navigateur) et l'endpoint.
import type { afterNavigate } from '$app/navigation';

/** Nature d'une navigation, telle que la donne afterNavigate (le type n'est pas exporte par le cadre). */
type NavigationType = Parameters<Parameters<typeof afterNavigate>[0]>[0]['type'];

/** Endpoint qui recoit le signal (sous /api : jamais compte lui-meme comme page vue). */
export const AUDIENCE_PATH = '/api/audience';
/** Champ du corps : le MOTIF de la route (`/boitier/[id]`), jamais l'adresse reelle. */
export const AUDIENCE_ROUTE_FIELD = 'route';
/** Le chargement d'un document : deja compte par le serveur (hooks.server.ts), pas de signal. */
export const SERVER_COUNTED_NAVIGATION: NavigationType = 'enter';
