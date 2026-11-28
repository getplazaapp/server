import { json } from '@sveltejs/kit';
import { bearer, unauthorized } from '$lib/server/oauth.js';
import { getPush, savePush } from '$lib/server/push.js';

// The phone's notification choices. Push tokens go in, never come out.
const view = (p) => ({ kinds: p.kinds, alerts: Boolean(p.alert_token), widgets: Boolean(p.widget_token) });

export function GET({ request, url }) {
	const g = bearer(request);
	if (!g) return unauthorized(url.origin);
	return json(view(getPush(g.id)));
}

export async function PUT({ request, url }) {
	const g = bearer(request);
	if (!g) return unauthorized(url.origin);
	const saved = savePush(g.id, await request.json().catch(() => null));
	if (!saved) return json({ error: 'bad_token' }, { status: 400 });
	return json(view(saved));
}
