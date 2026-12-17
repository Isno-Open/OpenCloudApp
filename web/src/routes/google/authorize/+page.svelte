<script lang="ts">
  // Ecran de consentement : « Autoriser Google Home a piloter vos volets/portails ? ». Textes bilingues
  // en local (page isolee, atteinte depuis l'app Google Home), gabarit sans barre comme la connexion.
  import BareLayout from '#lib/components/layout/BareLayout.svelte';
  import Brand from '#lib/components/layout/Brand.svelte';
  import { ROUTES, LANG, LOGIN_PARAM, type Lang } from '#lib/i18n.ts';
  import { LINK_DECISION } from '#lib/google-link.ts';
  import type { PageProps } from './$types';
  const { data }: PageProps = $props();
  const lang = $derived<Lang>(data.lang === LANG.en ? LANG.en : LANG.fr);

  // Textes imposes par Google (politique « Google Device Control Authorization Page ») : la liaison se
  // fait avec GOOGLE, jamais « Google Home » ni « Google Assistant », et la page porte la phrase
  // d'autorisation ci-dessous mot pour mot (exigee par la revue de certification du 15/12/2026). Revue du
  // 17/12/2026 : ni « Google Home » ni le mot « acces »/« access » nulle part sur la page (Google n'accede pas
  // aux donnees), dire « autorisation »/« permission ».
  const T = {
    fr: {
      title: 'Utiliser vos appareils avec Google',
      statement: 'En vous connectant, vous autorisez Google à piloter vos appareils.',
      account: (acc: string) => `Compte : ${acc}`,
      switchAccount: 'Changer de compte',
      shared: 'Google pourra voir vos volets et portails, leur état, et les commander. Vous pourrez retirer cette autorisation à tout moment depuis votre compte Google.',
      allow: 'Accepter et lier', deny: 'Annuler',
      needLogin: 'Connectez-vous à votre compte pour lier vos appareils à Google.',
      login: 'Se connecter',
      privacy: 'Règles de confidentialité de Google',
    },
    en: {
      title: 'Use your devices with Google',
      statement: 'By signing in, you are authorizing Google to control your devices.',
      account: (acc: string) => `Account: ${acc}`,
      switchAccount: 'Switch account',
      shared: 'Google will be able to see your shutters and gates, their state, and control them. You can remove this permission at any time from your Google account.',
      allow: 'Agree and link', deny: 'Cancel',
      needLogin: 'Sign in to your account to link your devices with Google.',
      login: 'Sign in',
      privacy: 'Google Privacy Policy',
    },
  };
  const GOOGLE_PRIVACY_URL = 'https://policies.google.com/privacy';
  const tt = $derived(lang === LANG.en ? T.en : T.fr);
  // connexion puis retour ici ; aucune langue imposee : le site de connexion prend celle du navigateur
  const loginHref = $derived(`${ROUTES.connexion[lang]}?${new URLSearchParams({ [LOGIN_PARAM.back]: data.back, [LOGIN_PARAM.anyLang]: '1' })}`);
</script>

<BareLayout title={tt.title} lang={data.lang} portalName={data.shell.portalName} theme={data.shell.theme} app={data.shell.app}>
  <section class="gh-consent">
    <!-- marque du service exigee par Google : le meme composant que la barre et la connexion -->
    <header class="brand"><Brand shell={data.shell} withWaves /></header>
    <h1>{tt.title}</h1>
    <p class="statement">{tt.statement}</p>
    {#if data.account}
      <p class="note">{tt.shared}</p>
      <div class="who">
        <span>{tt.account(data.account)}</span>
        {#if data.canSwitch}
        <form method="POST" action="/google/authorize/decide">
          <input type="hidden" name="redirect_uri" value={data.redirectUri} />
          <input type="hidden" name="state" value={data.state} />
          <input type="hidden" name="back" value={data.back} />
          <input type="hidden" name="decision" value={LINK_DECISION.switchAccount} />
          <button type="submit" class="link">{tt.switchAccount}</button>
        </form>
        {/if}
      </div>
      <div class="row">
        <form method="POST" action="/google/authorize/decide">
          <input type="hidden" name="redirect_uri" value={data.redirectUri} />
          <input type="hidden" name="state" value={data.state} />
          <input type="hidden" name="decision" value={LINK_DECISION.deny} />
          <button type="submit" class="ghost">{tt.deny}</button>
        </form>
        <form method="POST" action="/google/authorize/decide">
          <input type="hidden" name="redirect_uri" value={data.redirectUri} />
          <input type="hidden" name="state" value={data.state} />
          <input type="hidden" name="decision" value={LINK_DECISION.allow} />
          <button type="submit" class="primary">{tt.allow}</button>
        </form>
      </div>
    {:else}
      <p class="note">{tt.needLogin}</p>
      <div class="row">
        <form method="POST" action="/google/authorize/decide">
          <input type="hidden" name="redirect_uri" value={data.redirectUri} />
          <input type="hidden" name="state" value={data.state} />
          <input type="hidden" name="decision" value={LINK_DECISION.deny} />
          <button type="submit" class="ghost">{tt.deny}</button>
        </form>
        <a class="primary" href={loginHref}>{tt.login}</a>
      </div>
    {/if}
    <p class="legal"><a href={GOOGLE_PRIVACY_URL} target="_blank" rel="noopener">{tt.privacy}</a></p>
  </section>
</BareLayout>

<style>
  .gh-consent { max-width: 26rem; margin: 2rem auto; display: flex; flex-direction: column; gap: 1rem; }
  .gh-consent h1 { font-size: 1.3rem; margin: 0; }
  .brand { display: flex; align-items: center; gap: .6rem; font-weight: 600; }
  .statement { font-size: 1.05rem; line-height: 1.5; font-weight: 600; margin: 0; }
  .who { display: flex; align-items: center; justify-content: space-between; gap: .8rem; font-size: .9rem; }
  .who form { margin: 0; }
  .link { background: none; border: none; padding: 0; color: var(--accent); text-decoration: underline; }
  .legal { font-size: .8rem; margin: 0; }
  .legal a { color: var(--text-muted); }
  .note { font-size: .85rem; color: var(--text-muted); margin: 0; }
  .row { display: flex; gap: .8rem; justify-content: flex-end; }
  .row form { margin: 0; }
  button, a.primary { font: inherit; padding: .6rem 1.2rem; border-radius: 10px; cursor: pointer; border: 1px solid var(--border); text-decoration: none; display: inline-block; }
  .primary { background: var(--accent); color: #fff; border-color: var(--accent); }
  .ghost { background: transparent; color: var(--text); }
</style>
