import { json } from '@sveltejs/kit';
import { checkPin, issueDevice } from '$lib/server/auth.js';

export async function POST({ request, cookies }) {
	const { pin } = await request.json().catch(() => ({}));

	// Checked and counted in one synchronous step, so a burst of parallel
	// guesses can't slip past the budget before it's recorded.
	const verdict = checkPin(pin);
	if (verdict !== 'ok') {
		// The delay slows a guessing script down; it isn't what stops one.
		await new Promise((r) => setTimeout(r, 1000));
		return verdict === 'locked'
			? json({ error: 'locked' }, { status: 429 })
			: json({ error: 'wrong_pin' }, { status: 401 });
	}

	// SvelteKit defaults to secure + httpOnly (plain http only on localhost).
	cookies.set('plaza', issueDevice(), {
		path: '/',
		maxAge: 365 * 24 * 3600, // a kiosk logs in once
		sameSite: 'lax'
	});
	return new Response(null, { status: 204 });
}
