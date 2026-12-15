<script lang="ts">
  // Racine : styles communs. Chaque page choisit son gabarit (CloudLayout ou BareLayout).
  // Statistiques (plugin Matomo actif) : une navigation cote client est signalee au portail, qui la fait
  // suivre ; seulement le motif de la route, sans cookie. Un survol (preload) n'est pas une navigation.
  import '#lib/styles/charte.css';
  import '#lib/styles/tokens.css';
  import '#lib/styles/cloud.css';
  import type { Snippet } from 'svelte';
  import type { LayoutData } from './$types';
  import { afterNavigate } from '$app/navigation';
  import { AUDIENCE_PATH, AUDIENCE_ROUTE_FIELD, SERVER_COUNTED_NAVIGATION } from '#lib/audience.ts';
  const { children, data }: { children: Snippet; data: LayoutData } = $props();

  afterNavigate(({ type, to }) => {
    const route = to?.route.id;
    if (!data.audience || type === SERVER_COUNTED_NAVIGATION || !route) return;
    navigator.sendBeacon(AUDIENCE_PATH, JSON.stringify({ [AUDIENCE_ROUTE_FIELD]: route }));
  });
</script>

{@render children()}
