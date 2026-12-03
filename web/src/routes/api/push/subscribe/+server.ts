// Abonne CET appareil du compte aux notifications web, avec les sujets coches (seulement ceux auxquels le compte
// a droit : push.ts subscribe). Appele a chaque changement d'une case de la page Compte.
import type { RequestHandler } from './$types';
import { subscribe } from '@opencloudapp/core/push.js';
import { resolveAccountId } from '#lib/server/auth.ts';
import { readBody, json } from '#lib/server/http.ts';

export const POST: RequestHandler = async ({ request }) => {
  const acc = await resolveAccountId(request);
  if (!acc) return json(401, { error: 'auth' });
  const b = await readBody(request);
  const topics = await subscribe(acc, b.subscription, b.topics);
  return topics === null ? json(400, { error: 'abonnement invalide' }) : json(200, { topics });
};
