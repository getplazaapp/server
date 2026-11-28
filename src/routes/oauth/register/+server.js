import { json } from '@sveltejs/kit';
import { registerClient } from '$lib/server/oauth.js';

// RFC 7591. Registration is open: a client gets nothing until someone
// who knows the PIN (or the admin passphrase) signs it in.
export async function POST({ request }) {
	const body = await request.json().catch(() => null);
	const out = registerClient(body);
	if (out.error) return json({ error: out.error }, { status: out.status ?? 400 });
	return json(out, { status: 201 });
}
