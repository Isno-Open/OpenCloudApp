// Relecture en direct d'une page qui montre l'etat des appareils (position d'un volet, en ligne...),
// au rythme de l'interface du boitier OpenProfalux : toutes les 3 s tant que l'onglet est visible, et
// aussitot qu'il le redevient. Sans elle, la jauge d'un volet restait figee sur la position du chargement
// de la page, pendant la course comme apres une commande a la telecommande (constate le 2026-12-14).
import { invalidateAll } from '$app/navigation';

export const LIVE_REFRESH_MS = 3000;

/**
 * Arme la relecture ; rend de quoi l'arreter (retour d'un `$effect`). `paused` : un geste en cours que
 * la relecture derangerait (glisser une carte).
 */
export function liveRefresh(paused: () => boolean = () => false): () => void {
  const reload = (): void => { if (!document.hidden && !paused()) void invalidateAll(); };
  const timer = setInterval(reload, LIVE_REFRESH_MS);
  document.addEventListener('visibilitychange', reload);
  return () => { clearInterval(timer); document.removeEventListener('visibilitychange', reload); };
}
