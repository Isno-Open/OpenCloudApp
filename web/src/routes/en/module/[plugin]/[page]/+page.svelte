<script lang="ts">
  import ModulePage from '#lib/components/pages/ModulePage.svelte';
  import type { PageProps } from './$types';
  const { data }: PageProps = $props();
</script>

<ModulePage {data} />
