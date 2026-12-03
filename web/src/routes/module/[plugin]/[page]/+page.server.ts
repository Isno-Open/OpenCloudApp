import type { PageServerLoad } from './$types';
import { moduleScreen } from '#lib/server/screens.ts';
import { LANG } from '#lib/i18n.ts';

export const load: PageServerLoad = ({ request, params, url }) => moduleScreen(LANG.fr, request, params.plugin, params.page, url);
