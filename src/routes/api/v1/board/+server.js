import { json } from '@sveltejs/kit';
import { getBoard } from '$lib/server/board.js';
import { bearer, unauthorized } from '$lib/server/oauth.js';

// The same board the web page gets, and nothing more.
export async function GET({ request, url }) {
	if (!bearer(request)) return unauthorized(url.origin);
	return json(await getBoard(), { headers: { 'Cache-Control': 'no-store' } });
}
