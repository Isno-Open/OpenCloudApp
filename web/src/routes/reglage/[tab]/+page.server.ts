import type { PageServerLoad } from './$types';
import { moduleTabScreen } from '#lib/server/screens.ts';
import { LANG } from '#lib/i18n.ts';

export const load: PageServerLoad = ({ request, params }) => moduleTabScreen(LANG.fr, request, params.tab);
