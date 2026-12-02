<script lang="ts">
  import { enhance } from "$app/forms";
  import { refreshAll } from "$app/navigation";
  import Ticket from "#lib/components/Ticket.svelte";

  let { data, form } = $props();
  let drawing = $state(false);

  const eliminate = $derived(data.raffle.mode === "eliminate");
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  // While the simulation contract waits on Chainlink, reload until the word lands.
  $effect(() => {
    if (data.sim.status !== "requested") return;
    const timer = setInterval(() => refreshAll(), 3000);
    return () => clearInterval(timer);
  });
</script>

<svelte:head>
  <title>Simulation · {data.raffle.title} | VRF Hat</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<article class="page">
  <header class="page-head">
    <p class="meta"><a href="/r/{data.raffle.slug}">← {data.raffle.title}</a></p>
    <h1>Simulation</h1>
  </header>

  <p class="notice" data-tone="run">
    A practice run, branched {data.sim.roundsBefore ? `after round ${data.sim.roundsBefore}` : "before the first draw"} on
    {data.sim.when}. Its rounds use Chainlink VRF on a separate contract and change nothing in the real raffle, which
    carries on without it.
  </p>

  <div class="summary block">
    <p class="cluster">
      <span class="status" data-tone={data.sim.status === "drawn" ? "ok" : data.sim.status === "requested" ? "run" : "idle"}>
        {#if data.sim.status === "requested"}<span class="live" aria-hidden="true"></span>{/if}
        {data.sim.status === "drawn" ? "finished" : data.sim.status === "requested" ? "drawing" : "simulating"}
      </span>
      <span class="meta">{plural(data.hat.tickets, "ticket")}, {plural(data.hat.names, "name")} in the simulated hat</span>
    </p>
  </div>

  {#if form?.error}<p class="notice block" data-tone="fail" role="alert">{form.error}</p>{/if}

  <div class="block btn-row">
    {#if data.sim.status === "open"}
      <form
        method="POST"
        action="?/draw"
        use:enhance={() => {
          drawing = true;
          return async ({ update }) => {
            await update();
            drawing = false;
          };
        }}
      >
        <button class="btn primary" disabled={drawing || data.nextPicks === 0}>
          {drawing ? "Sealing the list…" : `Draw simulated round ${data.rounds.length + 1}`}
        </button>
      </form>
      <span class="hint">
        {data.nextPicks === 0 ? "Nothing left to draw." : `Pulls ${plural(data.nextPicks, "ticket")}.`}
      </span>
    {:else if data.sim.status === "requested"}
      <span class="hint">Waiting for Chainlink's number. This page updates when it arrives.</span>
    {/if}
    <form
      method="POST"
      action="?/delete"
      use:enhance
      onsubmit={(e) => {
        if (!confirm("Delete this simulation?")) e.preventDefault();
      }}
    >
      <button class="btn ghost">Delete simulation</button>
    </form>
  </div>

  {#if data.rounds.length}
    <section class="block">
      <h2 class="h3 label">Simulated rounds</h2>
      <ol class="rounds">
        {#each data.rounds.toReversed() as r (r.round)}
          <li>
            <div class="round-head">
              <span class="round-n">Round {r.realRound} <small class="meta">(simulated {r.round})</small></span>
              {#if r.done}
                <span class="meta">{r.when} · {plural(r.tickets, "ticket")} in the hat</span>
              {:else}
                <span class="status" data-tone="run"><span class="live" aria-hidden="true"></span>drawing</span>
              {/if}
              {#if r.tx}
                <a class="small" href={r.tx} target="_blank" rel="noreferrer">Request on-chain</a>
              {:else if r.requestTx}
                <code class="small">{r.requestTx.slice(0, 10)}…</code>
              {/if}
            </div>
            {#if r.pulled.length}
              <ul class="tickets" aria-label={eliminate ? "Eliminated" : "Winners"}>
                {#each r.pulled as w (w.number)}
                  <li><Ticket size="sm" tone={eliminate ? "plain" : "ticket"} number={w.number} label={w.label} /></li>
                {/each}
              </ul>
            {/if}
          </li>
        {/each}
      </ol>
    </section>
  {/if}

  <div class="table-wrap block">
    <table class="table">
      <caption class="sr-only">Simulated hat</caption>
      <tbody>
        {#each data.entries as e (e.position)}
          <tr class:gone={eliminate && e.left === 0}>
            <th scope="row">{e.label}</th>
            <td class="w-min num meta">{e.left} of {e.count} left</td>
            <td class="w-min">
              {#if eliminate && e.left === 0}
                <span class="status" data-tone="fail">out</span>
              {:else if e.pickedHere > 0}
                <span class="status" data-tone="ticket">
                  {eliminate ? "hit" : "winner"}{e.pickedHere > 1 ? ` ×${e.pickedHere}` : ""}
                </span>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</article>

<style>
  .block {
    margin-top: calc(var(--lh) * 1.5);
  }
  .label {
    margin-bottom: var(--s-2);
  }
  .summary {
    padding-bottom: var(--s-2);
    border-bottom: var(--rule-w) solid var(--rule);
  }
  .rounds {
    list-style: none;
    padding: 0;
    display: grid;
    gap: var(--lh);
  }
  .round-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--s-1) 1.5ch;
    margin-bottom: var(--s-2);
  }
  .tickets {
    list-style: none;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: var(--s-2);
  }
  .gone th {
    text-decoration: line-through;
    opacity: 0.6;
  }
</style>
