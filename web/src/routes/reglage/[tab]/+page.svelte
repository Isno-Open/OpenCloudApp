<script lang="ts">
  import ModuleTabPage from '#lib/components/pages/ModuleTabPage.svelte';
  import type { PageProps } from './$types';
  const { data }: PageProps = $props();
</script>

<ModuleTabPage {data} />
