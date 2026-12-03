<script lang="ts">
  // Page Compte, « Notifications sur ce telephone » : recevoir ou non les alertes des modules sur CET appareil,
  // et lesquelles. Chaque case s'enregistre aussitot (pas de bouton) : cocher la premiere demande l'accord du
  // navigateur, puis abonne l'appareil ; la decocher le desabonne. Aucune boite de dialogue du portail : seul
  // le navigateur demande son accord, comme il le doit.
  import Panel from '#lib/components/ui/Panel.svelte';
  import { onMount } from 'svelte';
  import { postJson, field, ignoreBody } from '#lib/api.ts';
  import { MODULE_TEXT } from '#lib/module-text.ts';
  import type { Lang } from '#lib/i18n.ts';
  import type { AccountModules } from '#lib/module-view.ts';

  interface Props { topics: AccountModules['topics']; push: AccountModules['push']; lang: Lang; }
  const { topics, push, lang }: Props = $props();
  const m = $derived(MODULE_TEXT[lang]);

  /** Ce que cet appareil permet. */
  const DEVICE = { checking: 'checking', unsupported: 'unsupported', blocked: 'blocked', ready: 'ready' } as const;
  type DeviceState = (typeof DEVICE)[keyof typeof DEVICE];
  let device = $state<DeviceState>(DEVICE.checking);
  let receive = $state(false);
  let chosen = $state<string[]>([]);
  let busy = $state(false);
  let message = $state('');

  /** Cle publique VAPID (base64url) en octets, comme l'attend pushManager.subscribe. */
  const keyBytes = (b64: string): Uint8Array<ArrayBuffer> => {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(new ArrayBuffer(raw.length));
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  };
  /** Attente au plus du service worker : le gabarit l'enregistre au chargement de la page, en parallele de ce
   *  panneau (premiere visite) ; au-dela, il n'y en a pas (application installable inactive). */
  const SW_WAIT_MS = 10_000;
  const registration = async (): Promise<ServiceWorkerRegistration | null> => {
    const now = await navigator.serviceWorker.getRegistration();
    if (now) return now;
    const late = new Promise<null>((done) => setTimeout(() => done(null), SW_WAIT_MS));
    return Promise.race([navigator.serviceWorker.ready, late]);
  };
  const topicsOf = (b: unknown): string[] | null => {
    const v = field(b, 'topics');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null;
  };

  onMount(() => {
    void (async () => {
      if (!push || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) { device = DEVICE.unsupported; return; }
      if (Notification.permission === 'denied') { device = DEVICE.blocked; return; }
      const reg = await registration();
      if (!reg) { device = DEVICE.unsupported; return; }
      device = DEVICE.ready;
      const sub = await reg.pushManager.getSubscription();
      if (!sub) { chosen = topics.map((t) => t.id); return; }
      const r = await postJson('/api/push/topics', { endpoint: sub.endpoint }, m.notifError, (b) => ({ topics: topicsOf(b) }));
      const mine = r.ok ? r.data.topics : null;
      receive = mine !== null;
      chosen = mine ?? topics.map((t) => t.id);
    })();
  });

  /** Abonne (ou reabonne avec les sujets coches) cet appareil. */
  async function save(): Promise<void> {
    if (!push) return;
    busy = true; message = '';
    try {
      const reg = await registration();
      if (!reg) { device = DEVICE.unsupported; return; }
      if (!receive) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await postJson('/api/push/unsubscribe', { endpoint: sub.endpoint }, m.notifError, ignoreBody);
          await sub.unsubscribe();
        }
        message = m.notifSaved;
        return;
      }
      if ((await Notification.requestPermission()) !== 'granted') { receive = false; device = DEVICE.blocked; return; }
      const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(push.publicKey) });
      const r = await postJson('/api/push/subscribe', { subscription: sub.toJSON(), topics: chosen }, m.notifError, (b) => topicsOf(b));
      if (r.ok) { chosen = r.data; message = m.notifSaved; } else message = r.error;
    } catch { message = m.notifError; }
    finally { busy = false; }
  }
  function toggleTopic(id: string, on: boolean): void {
    chosen = on ? [...new Set([...chosen, id])] : chosen.filter((x) => x !== id);
    void save();
  }
  async function test(): Promise<void> {
    const sub = await (await registration())?.pushManager.getSubscription();
    if (!sub) return;
    const r = await postJson('/api/push/test', { endpoint: sub.endpoint, lang }, m.notifTestFailed, ignoreBody);
    message = r.ok ? m.notifTestSent : r.error;
  }
</script>

{#if topics.length}
  <Panel title={m.notifTitle} spaced>
    {#if !push}
      <p class="note">{m.notifUnavailable}</p>
    {:else if device === DEVICE.unsupported}
      <p class="note">{m.notifUnsupported}</p>
      <p class="note">{m.notifIos}</p>
    {:else if device === DEVICE.blocked}
      <p class="note">{m.notifBlocked}</p>
    {:else}
      <div class="notif">
        <label class="check"><input type="checkbox" data-push-receive bind:checked={receive} disabled={busy || device !== DEVICE.ready} onchange={save} /> {m.notifReceive}</label>
        <div class="sub-checks">
          {#each topics as t (t.id)}
            <label class="check"><input type="checkbox" data-push-topic={t.id} checked={chosen.includes(t.id)} disabled={busy || !receive}
              onchange={(e) => toggleTopic(t.id, e.currentTarget.checked)} /> {t.label}</label>
          {/each}
        </div>
      </div>
      <div class="panel-actions">
        <button type="button" class="btn" disabled={busy || !receive} onclick={test}>{m.notifTest}</button>
        <span class="note">{m.notifIos}</span>
      </div>
    {/if}
    {#if message}<p class="note" role="status">{message}</p>{/if}
  </Panel>
{/if}

<style>
  .notif { display: grid; gap: .5rem; margin: .3rem 0 0; }
  .notif .check { color: var(--text); }
  .sub-checks { display: grid; gap: .45rem; padding: .6rem .7rem; margin-left: 1.6rem; border-left: 2px solid var(--border); }
</style>
