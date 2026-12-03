// Commande d'un utilisateur vers un appareil de l'un de SES boitiers. Le chemin est celui de tout ordre d'un
// compte (account-actions.ts sendCommandFor) : propriete verifiee, famille qui traduit, coeur qui verifie et
// borne au boitier, puis le relais publie et les modules en sont prevenus.
import type { RequestHandler } from './$types';
import { sendCommandFor } from '@opencloudapp/core/account-actions.js';
import { COMMAND_ORIGIN, MODULE_COMMAND } from '@opencloudapp/core/module-contract.js';
import { resolveAccountId, plugins } from '#lib/server/auth.ts';
import { readBody, json } from '#lib/server/http.ts';

export const POST: RequestHandler = async ({ request }) => {
  const acc = await resolveAccountId(request);
  if (!acc) return json(401, { error: 'auth' });
  const b = await readBody(request);
  const deviceId = String(b.device_id ?? ''), slug = String(b.slug ?? ''), control = String(b.control ?? '');
  await plugins();
  const r = await sendCommandFor(acc, slug ? { box: deviceId, device: slug } : { box: deviceId }, control, b.value ?? null, COMMAND_ORIGIN.portal);
  switch (r.outcome) {
    case MODULE_COMMAND.sent: return json(200, { ok: true });
    case MODULE_COMMAND.notOwned: return json(403, { error: 'device non possédé' });
    case MODULE_COMMAND.invalid: return json(400, { error: r.error });
    case MODULE_COMMAND.relayDown: return json(503, { error: 'relais indisponible' });
  }
};
