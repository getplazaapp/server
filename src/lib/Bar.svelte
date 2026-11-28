<script>
	import { Tween } from 'svelte/motion';
	import { cubicOut } from 'svelte/easing';

	let { pct, thin = false } = $props();

	const still =
		typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

	const t = new Tween(0, { duration: still ? 0 : 1200, easing: cubicOut });
	$effect(() => {
		t.target = pct;
	});
</script>

<div class="bar" class:thin><i style="width:{t.current}%"></i></div>

<style>
	.bar {
		grid-column: 1 / -1;
		height: clamp(10px, 1.4vh, 16px);
		background: var(--card);
		border: 1px solid rgba(141, 130, 184, 0.25);
		border-radius: 99px;
		overflow: hidden;
	}
	.bar.thin { height: clamp(6px, 0.8vh, 9px); grid-column: auto; }
	.bar i {
		display: block;
		height: 100%;
		border-radius: 99px;
		background: linear-gradient(90deg, var(--pink), var(--sun) 60%, var(--cyan));
		box-shadow: 0 0 16px rgba(255, 94, 196, 0.55);
	}
</style>
