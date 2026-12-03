// Desabonne cet appareil (s'il est a ce compte).
import type { RequestHandler } from './$types';
import { unsubscribe } from '@opencloudapp/core/push.js';
import { resolveAccountId } from '#lib/server/auth.ts';
import { readBody, json } from '#lib/server/http.ts';

export const POST: RequestHandler = async ({ request }) => {
  const acc = await resolveAccountId(request);
  if (!acc) return json(401, { error: 'auth' });
  await unsubscribe(acc, (await readBody(request)).endpoint);
  return json(200, { ok: true });
};
