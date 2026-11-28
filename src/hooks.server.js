import { requireConfig } from '$lib/server/auth.js';
import { startSweeper } from '$lib/server/board.js';
import { openDb } from '$lib/server/db.js';
import { afterSweep } from '$lib/server/notify.js';
import { crossSiteForm } from '$lib/server/csrf.js';

// Runs once when the server starts (not during `vite build`), so bad
// config stops the pod instead of serving an ungated board. Opening the
// database here also signs out every phone when the PIN or token changed.
export function init() {
	requireConfig();
	openDb();
	startSweeper((changed, board) => afterSweep(changed, board));
}

export async function handle({ event, resolve }) {
	if (crossSiteForm(event.request, event.url)) {
		return new Response('Cross-site form posts are not allowed.', { status: 403 });
	}
	return resolve(event);
}
