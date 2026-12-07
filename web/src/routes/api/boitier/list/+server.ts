// Liste d'un boitier (ex. ses programmes horaires), envoyee ENTIERE par l'editeur de la page du boitier.
// La propriete est verifiee ici, comme pour toute commande d'un boitier ; la liste est verifiee contre
// le schema de sa famille, traduite, publiee, puis la reponse du boitier est attendue
// (device-families.ts sendBoxList, seul chemin vers la famille), par le chemin de toute liste d'un compte, celui
// que prennent aussi les modules (account-actions.ts sendListFor). La route ne fait que rendre l'issue.
import type { RequestHandler } from './$types';
import { LIST_SEND } from '@opencloudapp/core/device-families.js';
import { sendListFor } from '@opencloudapp/core/account-actions.js';
import { MODULE_LIST_NOT_OWNED } from '@opencloudapp/core/module-contract.js';
import { resolveAccountId, plugins } from '#lib/server/auth.ts';
import { readBody, json } from '#lib/server/http.ts';

export const POST: RequestHandler = async ({ request }) => {
  const acc = await resolveAccountId(request);
  if (!acc) return json(401, { error: 'auth' });
  const b = await readBody(request);
  const deviceId = String(b.device_id ?? ''), list = String(b.list ?? '');
  await plugins();
  const r = await sendListFor(acc, deviceId, list, b.items);
  // l'issue part telle quelle (outcome) : le navigateur l'affiche sans la rededuire du statut ou du texte
  switch (r.outcome) {
    case MODULE_LIST_NOT_OWNED: return json(403, { error: 'device non possédé' });
    case LIST_SEND.saved: return json(200, { outcome: r.outcome });
    case LIST_SEND.refused: return json(409, { outcome: r.outcome, error: 'refusée par la carte', reason: r.reason });
    case LIST_SEND.invalid: return json(400, { outcome: r.outcome, error: r.error });
    case LIST_SEND.offline: return json(409, { outcome: r.outcome, error: 'carte hors ligne' });
    case LIST_SEND.noAnswer: return json(504, { outcome: r.outcome, error: 'la carte n’a pas répondu' });
    case LIST_SEND.relayDown: return json(503, { outcome: r.outcome, error: 'relais indisponible' });
    case LIST_SEND.busy: return json(409, { outcome: r.outcome, error: 'un autre envoi attend la réponse de la carte' });
  }
};
