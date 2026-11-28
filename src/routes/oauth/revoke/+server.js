import { revoke } from '$lib/server/oauth.js';

// RFC 7009: always 200, whether or not the token existed.
export async function POST({ request }) {
	revoke(await request.formData().catch(() => new FormData()));
	return new Response(null, { status: 200 });
}
