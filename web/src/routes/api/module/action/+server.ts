// Bouton d'une page de module (une alerte : renvoyer l'ordre, ignorer). Le compte et son droit a l'option du
// module sont verifies avant l'appel du module (lib/server/modules.ts pageAction).
import type { RequestHandler } from './$types';
import { resolveAccountId } from '#lib/server/auth.ts';
import { readBody, json } from '#lib/server/http.ts';
import { pageAction } from '#lib/server/modules.ts';
import { LANG } from '#lib/i18n.ts';

export const POST: RequestHandler = async ({ request }) => {
  const acc = await resolveAccountId(request);
  if (!acc) return json(401, { error: 'auth' });
  const b = await readBody(request);
  // la langue de la page qui appelle : les textes rendus par le module y sont
  const lang = b.lang === LANG.en ? LANG.en : LANG.fr;
  const r = await pageAction(acc, lang, String(b.plugin ?? ''), String(b.page ?? ''), String(b.action ?? ''));
  return json(r.status, r.body);
};
