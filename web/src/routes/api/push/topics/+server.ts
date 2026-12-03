// Les sujets coches sur cet appareil pour ce compte (null : pas abonne). La page Compte les relit a l'ouverture.
import type { RequestHandler } from './$types';
import { subscriptionTopics } from '@opencloudapp/core/push.js';
import { resolveAccountId } from '#lib/server/auth.ts';
import { readBody, json } from '#lib/server/http.ts';

export const POST: RequestHandler = async ({ request }) => {
  const acc = await resolveAccountId(request);
  if (!acc) return json(401, { error: 'auth' });
  return json(200, { topics: await subscriptionTopics(acc, (await readBody(request)).endpoint) });
};
