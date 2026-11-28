import { fail, redirect } from '@sveltejs/kit';
import { checkPin, checkAdmin } from '$lib/server/auth.js';
import { checkAuthorize, issueCode, redirectWith } from '$lib/server/oauth.js';

// The sign-in page is a plain HTML form: no client-side JavaScript, so
// nothing re-renders the fields while someone types the PIN.
export const csr = false;

// The sign-in page must never show inside another site's frame.
const NO_FRAMES = { 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'" };

export function load({ url, setHeaders }) {
	setHeaders?.(NO_FRAMES);
	const req = checkAuthorize(url.searchParams);
	if (req.error) return { error: req.error };
	return { scope: req.scope, client: req.client.name, destination: req.destination };
}

export const actions = {
	default: async ({ request, url }) => {
		const req = checkAuthorize(url.searchParams);
		if (req.error) return fail(400, { error: req.error });

		const form = await request.formData();
		const name = String(form.get('name') ?? '').trim().slice(0, 60);
		const secret = String(form.get('secret') ?? '');

		if (req.scope === 'board' && !name) return fail(400, { message: 'Say who this phone is for.', name });

		// Checked and counted in one step, the same as /api/pin.
		const verdict = req.scope === 'admin' ? checkAdmin(secret) : checkPin(secret);
		if (verdict !== 'ok') {
			await new Promise((r) => setTimeout(r, 1000));
			return verdict === 'locked'
				? fail(429, { message: 'Too many tries. Take a break and try again soon.', name, locked: true })
				: fail(401, {
						message: req.scope === 'admin' ? 'That passphrase is not right.' : 'That PIN is not right.',
						name
					});
		}

		const code = issueCode({ ...req, name: req.scope === 'admin' ? `Admin: ${req.client.name}` : name });
		redirect(303, redirectWith(req.redirect_uri, { code, state: req.state, iss: url.origin }));
	}
};
