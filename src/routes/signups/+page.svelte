<script lang="ts">
  import { enhance } from "$app/forms";
  let { data, form } = $props();

  const when = (d: Date) =>
    d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
</script>

<svelte:head><title>Sign-ups | VRF Hat</title></svelte:head>

<div class="page">
  <header class="page-head">
    <h1>Sign-ups</h1>
    <p class="meta">New accounts can't host or enter raffles until you approve them. Denying deletes the account.</p>
  </header>

  {#if form?.error}<p class="notice" data-tone="fail" role="alert">{form.error}</p>{/if}
  {#if form?.notice}<p class="notice" data-tone="ok" role="status">{form.notice}</p>{/if}

  {#if data.pending.length}
    <table class="table rows">
      <tbody>
        {#each data.pending as u (u.id)}
          <tr>
            <th scope="row">
              {u.name || u.email}
              <span class="meta email">{u.email}</span>
            </th>
            <td class="w-min meta">{u.via || "email"}</td>
            <td class="w-min meta nowrap">{when(u.createdAt)}</td>
            <td class="w-min">
              <form method="POST" use:enhance class="actions">
                <input type="hidden" name="id" value={u.id} />
                <button class="btn primary small" formaction="?/approve">Approve</button>
                <button class="btn ghost small" formaction="?/deny">Deny</button>
              </form>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {:else}
    <p class="meta">No one is waiting.</p>
  {/if}
</div>

<style>
  .notice {
    margin-bottom: var(--lh);
  }
  .email {
    display: block;
    font-weight: normal;
    overflow-wrap: anywhere;
  }
  .nowrap {
    white-space: nowrap;
  }
  .actions {
    display: flex;
    gap: 1ch;
  }
</style>
