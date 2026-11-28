import { bearer, unauthorized } from '$lib/server/oauth.js';
import { boardStream } from '$lib/server/sse.js';

// The token is checked again before every board and heartbeat, so a
// removed or signed-out phone loses the stream within one heartbeat.
export function GET({ request, url }) {
	if (!bearer(request)) return unauthorized(url.origin);
	return boardStream({ first: true, alive: () => Boolean(bearer(request)) });
}
