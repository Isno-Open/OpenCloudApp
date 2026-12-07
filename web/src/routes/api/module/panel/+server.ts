// Enregistrement d'un panneau de module (sous un appareil, ou sur un boitier). Le boitier doit etre au compte,
// le compte avoir droit a l'option du module, et chaque valeur tenir dans les champs declares ; ensuite
// seulement le module enregistre (lib/server/modules.ts savePanel).
import type { RequestHandler } from './$types';
import { resolveAccountId } from '#lib/server/auth.ts';
import { readBody, json } from '#lib/server/http.ts';
import { savePanel } from '#lib/server/modules.ts';
import { PANEL_SCOPE, type PanelScope } from '#lib/module-view.ts';
import { LANG } from '#lib/i18n.ts';

const isScope = (v: unknown): v is PanelScope => Object.values(PANEL_SCOPE).some((s) => s === v);

export const POST: RequestHandler = async ({ request }) => {
  const acc = await resolveAccountId(request);
  if (!acc) return json(401, { error: 'auth' });
  const b = await readBody(request);
  if (!isScope(b.scope)) return json(400, { error: 'portée inconnue' });
  // la langue de la page qui appelle : les textes rendus par le module y sont
  const lang = b.lang === LANG.en ? LANG.en : LANG.fr;
  const r = await savePanel(acc, lang, b.scope, String(b.plugin ?? ''), String(b.panel ?? ''), String(b.device_id ?? ''), String(b.slug ?? ''), b.values);
  return json(r.status, r.body);
};
