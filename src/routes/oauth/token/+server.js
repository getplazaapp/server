import { json } from '@sveltejs/kit';
import { token } from '$lib/server/oauth.js';

const headers = { 'Cache-Control': 'no-store' };

export async function POST({ request }) {
	const form = await request.formData().catch(() => new FormData());
	const out = token(form);
	if (out.error) return json({ error: out.error }, { status: out.status, headers });
	return json(out, { headers });
}
