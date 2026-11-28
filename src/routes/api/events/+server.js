import { trusted } from '$lib/server/auth.js';
import { boardStream } from '$lib/server/sse.js';

// The web board's live stream, behind the device cookie.
export function GET({ cookies }) {
	if (!trusted(cookies.get('plaza'))) return new Response(null, { status: 401 });
	return boardStream();
}
