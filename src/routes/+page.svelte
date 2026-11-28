<script>
	import { invalidateAll } from '$app/navigation';
	import Roll from '$lib/Roll.svelte';
	import Bar from '$lib/Bar.svelte';

	let { data } = $props();

	// The board is derived, never synced: server data until SSE pushes a
	// fresher one, so it exists the instant the gate opens. (A synced
	// $state crashed here once -- effects run after render.)
	let pushed = $state(null);
	const board = $derived(pushed ?? data.board);

	// --- PIN pad ---
	let entry = $state('');
	let shake = $state(false);
	let locked = $state(false); // the server's guess budget is spent

	// A kitchen iPad taps; a desktop types. Listen for both.
	function keys(e) {
		if (data.locked && /^[0-9]$/.test(e.key)) press(e.key);
		if (data.locked && e.key === 'Backspace') entry = entry.slice(0, -1);
	}
	async function press(d) {
		entry += d;
		if (entry.length < 4) return;
		const pin = entry;
		entry = '';
		const r = await fetch('/api/pin', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ pin })
		});
		locked = r.status === 429;
		if (r.ok) invalidateAll();
		else {
			shake = true;
			setTimeout(() => (shake = false), 450);
		}
	}

	// Live updates arrive over SSE (EventSource reconnects on its own);
	// a full reload nightly for hygiene.
	$effect(() => {
		if (data.locked) return;
		const es = new EventSource('/api/events');
		es.onmessage = (e) => (pushed = JSON.parse(e.data));
		const nightly = setTimeout(() => location.reload(), 24 * 3600 * 1000);
		return () => {
			es.close();
			clearTimeout(nightly);
		};
	});

	const usd = (n) =>
		n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
	const stamp = (iso) =>
		new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
	// Share of the month's money already gone: the bar fills as we spend.
	const share = (s) => {
		const total = s.spent + s.available;
		return total > 0 ? Math.round((s.spent / total) * 100) : 0;
	};
</script>

<svelte:head><title>Plaza</title></svelte:head>
<svelte:window onkeydown={keys} />

{#if data.locked}
	<div class="gate" class:shake>
		<h1>Plaza <span class="flame">&#9679;</span></h1>
		<div class="dots">
			{#each Array(4) as _, i}<i class:on={i < entry.length}></i>{/each}
		</div>
		{#if locked}<p class="hint">Too many tries. Take a break and try again soon.</p>{/if}
		<div class="pad">
			{#each [1, 2, 3, 4, 5, 6, 7, 8, 9, null, 0] as d}
				{#if d === null}<span></span>{:else}
					<button onclick={() => press(String(d))}>{d}</button>
				{/if}
			{/each}
		</div>
	</div>
{:else}
	<header>
		<h1>Plaza <span class="flame">&#9679;</span></h1>
		<div class="month">{board.month_label}</div>
	</header>
	<section>
		<h2>You can spend</h2>
		<div class="spend">
			{#each board.spend as s (s.name)}
				<div class="tile">
					<div class="amt"><Roll value={s.available} zero={s.available === 0} /></div>
					<div class="spent">{usd(s.spent)} spent of {usd(s.spent + s.available)}</div>
					<Bar pct={share(s)} thin />
					<div class="name">{s.name}</div>
				</div>
			{/each}
		</div>
	</section>
	<section>
		<h2>We're saving for</h2>
		<div class="goals">
			{#each board.goals as g (g.name)}
				<div class="goal">
					<div class="name">{g.name}</div>
					<div class="figs">
						<b><Roll value={g.saved} /></b> of {usd(g.target)} &middot; {g.pct}%
					</div>
					<Bar pct={g.pct} />
				</div>
			{/each}
		</div>
	</section>
	<footer>updated {stamp(board.updated_at)}</footer>
{/if}

<style>
	:global(:root) {
		--ground: #150f2e;
		--card: #1f1745;
		--ink: #f4ecff;
		--dim: #8d82b8;
		--pink: #ff5ec4;
		--cyan: #35e6e0;
		--sun: #ffb45e;
		--pad: clamp(20px, 4vw, 56px);
	}
	:global(*) { box-sizing: border-box; margin: 0; }
	:global(html), :global(body) { height: 100%; }
	:global(body) {
		/* var(--ground) is a solid color, so it fills the whole canvas (including
		   past the end of the content) with no tiling concerns of its own.
		   The two gradient layers need explicit, different repeat behavior:
		   - the pink glow is a one-off top-of-page wash. Sized to one full tile
		     and set to no-repeat, it paints once and never re-tiles down the
		     page (the default `repeat` was re-painting it at full alpha at
		     every multiple of the viewport height, which read as a hard line).
		   - the scanline texture is meant to tile forever, so give it an
		     explicit one-period tile (47px, its own repeat length) instead of
		     letting it default to a viewport-height tile -- that only lined up
		     seamlessly when the viewport happened to be a multiple of 47px. */
		background-color: var(--ground);
		background-image:
			linear-gradient(180deg, rgba(255, 94, 196, 0.1), transparent 34%),
			repeating-linear-gradient(180deg, transparent 0 46px, rgba(53, 230, 224, 0.05) 46px 47px);
		background-repeat: no-repeat, repeat;
		background-size: 100% 100%, 100% 47px;
		color: var(--ink);
		font-family: Outfit, system-ui, sans-serif;
		padding: var(--pad);
		display: flex;
		flex-direction: column;
		gap: clamp(20px, 3vh, 40px);
	}
	header { display: flex; align-items: baseline; justify-content: space-between; }
	h1 {
		font-family: Righteous, Outfit, sans-serif;
		font-weight: 400;
		font-size: clamp(26px, 3.4vw, 44px);
		letter-spacing: 0.05em;
		background: linear-gradient(90deg, var(--pink), var(--sun) 55%, var(--cyan));
		-webkit-background-clip: text;
		background-clip: text;
		color: transparent;
	}
	h1 .flame {
		background: linear-gradient(180deg, var(--sun), var(--pink));
		-webkit-background-clip: text;
		background-clip: text;
	}
	.month {
		color: var(--cyan);
		font-size: clamp(15px, 1.6vw, 20px);
		font-weight: 700;
		letter-spacing: 0.12em;
		text-transform: uppercase;
	}
	section h2 {
		font-size: clamp(13px, 1.4vw, 17px);
		font-weight: 700;
		color: var(--pink);
		text-transform: uppercase;
		letter-spacing: 0.3em;
		margin-bottom: clamp(10px, 1.6vh, 18px);
		text-shadow: 0 0 18px rgba(255, 94, 196, 0.45);
	}
	.spend {
		display: grid;
		gap: clamp(10px, 1.6vw, 20px);
		grid-template-columns: repeat(auto-fill, minmax(clamp(150px, 22vw, 260px), 1fr));
	}
	.tile {
		background: linear-gradient(160deg, var(--card), #251b52);
		border: 1px solid rgba(53, 230, 224, 0.22);
		border-radius: 14px;
		padding: clamp(14px, 2vw, 26px);
		display: flex;
		flex-direction: column;
		gap: 6px;
		box-shadow: 0 0 24px rgba(255, 94, 196, 0.07) inset;
	}
	.tile .amt {
		font-weight: 700;
		font-size: clamp(30px, 4.4vw, 58px);
		font-variant-numeric: tabular-nums;
		color: var(--cyan);
		text-shadow: 0 0 22px rgba(53, 230, 224, 0.45);
	}
	.tile .amt :global(.zero) { color: var(--dim); text-shadow: none; }
	.tile .spent {
		color: var(--dim);
		font-weight: 600;
		font-size: clamp(12px, 1.3vw, 16px);
		font-variant-numeric: tabular-nums;
		opacity: 0.85;
		letter-spacing: 0.02em;
	}
	.tile .name {
		color: var(--dim);
		font-weight: 600;
		font-size: clamp(13px, 1.5vw, 18px);
		letter-spacing: 0.06em;
	}
	.goals { display: flex; flex-direction: column; gap: clamp(12px, 2vh, 22px); }
	.goal { display: grid; grid-template-columns: 1fr auto; gap: 4px 16px; align-items: baseline; }
	.goal .name { font-weight: 700; font-size: clamp(16px, 2vw, 24px); letter-spacing: 0.03em; }
	.goal .figs {
		color: var(--dim);
		font-weight: 600;
		font-size: clamp(13px, 1.6vw, 19px);
		font-variant-numeric: tabular-nums;
	}
	.goal .figs b {
		color: var(--pink);
		font-weight: 700;
		text-shadow: 0 0 14px rgba(255, 94, 196, 0.5);
	}
	footer {
		position: relative;
		z-index: 0;
		overflow: hidden;
		margin: auto calc(-1 * var(--pad)) calc(-1 * var(--pad));
		--horizon: clamp(72px, 13vh, 112px);
		min-height: clamp(170px, 27vh, 260px);
		display: flex;
		align-items: flex-end;
		justify-content: center;
		padding-bottom: calc(var(--pad) + clamp(12px, 2vh, 18px));
		color: var(--dim);
		font-size: 13px;
		opacity: 0.8;
		text-shadow:
			0 0 5px var(--ground),
			0 0 12px var(--ground),
			0 2px 6px var(--ground);
		/* the sky: light in the air above the horizon. An exponential-feeling
		   falloff, not a linear ramp -- the eye can pick out where a straight
		   ramp "starts", so alpha barely moves for the top two-thirds, then
		   eases up quickly only in the band right above the line. Peak alpha is
		   kept soft (0.18) and spread wide so the whole thing reads as slow. */
		background: linear-gradient(
			180deg,
			transparent 0%,
			rgba(53, 230, 224, 0.008) 10%,
			rgba(53, 230, 224, 0.016) 18%,
			rgba(255, 94, 196, 0.03) 25%,
			rgba(255, 94, 196, 0.055) 31%,
			rgba(255, 180, 94, 0.09) 36%,
			rgba(255, 180, 94, 0.14) 40%,
			rgba(255, 180, 94, 0.18) 43%,
			rgba(255, 180, 94, 0.13) 47%,
			rgba(255, 94, 196, 0.06) 52%,
			rgba(53, 230, 224, 0.025) 58%,
			transparent 66%
		);
	}
	/* the glowing horizon: pink to sun to cyan, blooming, fading at both ends.
	   The box-shadow bloom here is deliberately small -- it is a tight highlight
	   right on the line, not the source of the sky glow above it (that is the
	   footer's own background, which fades to transparent well inside the box). */
	footer::before {
		content: '';
		position: absolute;
		z-index: -1;
		left: 0;
		right: 0;
		top: var(--horizon);
		height: 2px;
		background: linear-gradient(
			90deg,
			transparent,
			var(--pink) 22%,
			var(--sun) 50%,
			var(--cyan) 78%,
			transparent
		);
		box-shadow:
			0 0 4px 1px rgba(255, 94, 196, 0.45),
			0 0 9px 2px rgba(255, 180, 94, 0.25),
			0 0 14px 3px rgba(53, 230, 224, 0.18);
	}
	/* the receding ground: a two-axis grid tilted into a true vanishing point.
	   The plane is pinned at its TOP (the horizon) and falls away toward the
	   viewer, so far rows compress into the horizon with no dead gap and near
	   rows spread out as they approach the text. */
	footer::after {
		content: '';
		position: absolute;
		z-index: -2;
		left: -70%;
		right: -70%;
		top: var(--horizon);
		height: clamp(260px, 46vh, 380px);
		background-image:
			repeating-linear-gradient(90deg, rgba(53, 230, 224, 0.3) 0 1.5px, transparent 1.5px 42px),
			repeating-linear-gradient(180deg, rgba(255, 94, 196, 0.26) 0 1.5px, transparent 1.5px 16px);
		transform: perspective(260px) rotateX(80deg);
		transform-origin: top center;
		mask-image: linear-gradient(180deg, transparent 0%, black 8%, black 32%, transparent 58%);
		-webkit-mask-image: linear-gradient(
			180deg,
			transparent 0%,
			black 8%,
			black 32%,
			transparent 58%
		);
	}
	/* PIN gate */
	.gate {
		position: fixed;
		inset: 0;
		background: var(--ground);
		display: flex;
		flex-direction: column;
		gap: 28px;
		align-items: center;
		justify-content: center;
	}
	.gate h1 { font-size: 40px; }
	.dots { display: flex; gap: 14px; height: 16px; }
	.dots i { width: 14px; height: 14px; border-radius: 50%; background: var(--card); }
	.dots i.on { background: var(--pink); box-shadow: 0 0 12px var(--pink); }
	.hint { color: var(--dim); font-weight: 600; font-size: 15px; letter-spacing: 0.03em; }
	.pad { display: grid; grid-template-columns: repeat(3, 76px); gap: 14px; }
	.pad button {
		height: 76px;
		border-radius: 50%;
		cursor: pointer;
		border: 1px solid rgba(53, 230, 224, 0.35);
		background: var(--card);
		color: var(--ink);
		font: 700 26px Outfit, system-ui;
	}
	.pad button:active { background: var(--pink); }
	.gate.shake .dots { animation: shake 0.4s; }
	@keyframes shake {
		25% { transform: translateX(-10px); }
		75% { transform: translateX(10px); }
	}
</style>
