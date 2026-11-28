<script>
	import { Tween } from 'svelte/motion';
	import { cubicOut } from 'svelte/easing';

	let { value, zero = false } = $props();

	const still =
		typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

	// From zero on first paint, from the previous value on refreshes — a
	// mid-month top-up visibly climbs.
	const t = new Tween(0, { duration: still ? 0 : 1200, easing: cubicOut });
	$effect(() => {
		t.target = value;
	});

	const usd = (n) =>
		n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
</script>

<span class:zero>{usd(t.current)}</span>
