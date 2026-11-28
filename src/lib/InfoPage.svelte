<script>
	// A plain public page (privacy, support) in the board's colors. These
	// routes sit outside the PIN gate on purpose: App Store Connect and
	// anyone thinking about the app must be able to read them.
	let { title, children } = $props();
</script>

<svelte:head><title>{title} · Plaza</title></svelte:head>

<main>
	<p class="brand">Plaza <span class="dot"></span></p>
	<h1>{title}</h1>
	{@render children()}
</main>

<style>
	:global(body) {
		margin: 0;
		background: #150f2e;
		color: #f4ecff;
		font-family: Outfit, system-ui, sans-serif;
	}
	main {
		max-width: 40rem;
		margin: 0 auto;
		padding: 3rem 1.25rem 4rem;
		line-height: 1.6;
	}
	.brand {
		font-family: Righteous, Outfit, sans-serif;
		font-size: 1.5rem;
		margin: 0;
		background: linear-gradient(90deg, #ff5ec4, #ffb45e 55%, #35e6e0);
		-webkit-background-clip: text;
		background-clip: text;
		color: transparent;
	}
	.dot {
		display: inline-block;
		width: 0.45em;
		height: 0.45em;
		border-radius: 50%;
		background: linear-gradient(180deg, #ffb45e, #ff5ec4);
	}
	h1 {
		font-size: 2rem;
		margin: 0.5rem 0 1.5rem;
	}
	main :global(h2) {
		font-size: 1.1rem;
		color: #35e6e0;
		margin: 2rem 0 0.5rem;
	}
	main :global(p),
	main :global(li) {
		color: #d9cff5;
	}
	main :global(a) {
		color: #ff5ec4;
	}
</style>
