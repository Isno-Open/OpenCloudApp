// Notification d'essai vers CET appareil seulement (page Compte).
import type { RequestHandler } from './$types';
import { sendTest } from '@opencloudapp/core/push.js';
import { resolveAccountId } from '#lib/server/auth.ts';
import { readBody, json } from '#lib/server/http.ts';
import { MODULE_TEXT } from '#lib/module-text.ts';
import { LANG } from '#lib/i18n.ts';

export const POST: RequestHandler = async ({ request }) => {
  const acc = await resolveAccountId(request);
  if (!acc) return json(401, { error: 'auth' });
  const b = await readBody(request);
  const m = MODULE_TEXT[b.lang === LANG.en ? LANG.en : LANG.fr];
  const n = await sendTest(acc, b.endpoint, { title: m.notifTestTitle, body: m.notifTestBody });
  return n > 0 ? json(200, { sent: n }) : json(502, { error: m.notifTestFailed });
};
