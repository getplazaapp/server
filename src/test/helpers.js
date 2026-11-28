// Shared test helpers: a fresh in-memory database, a registered client,
// and the full OAuth code + PKCE flow driven through the real routes.
import { createHash, randomBytes } from 'node:crypto';
import { openDb } from '$lib/server/db.js';
import { resetGuesses } from '$lib/server/auth.js';
import { APP_CLIENT } from '$lib/server/oauth.js';
import { actions } from '../routes/oauth/authorize/+page.server.js';
import { POST as tokenPOST } from '../routes/oauth/token/+server.js';

export const ORIGIN = 'https://plaza.test';
export const APP_REDIRECT = 'io.loomis.plaza:/oauth';

export function fresh(extra = {}) {
	for (const k of ['PLAZA_DEMO', 'PLAZA_ADMIN_PASSPHRASE', 'APNS_KEY']) delete process.env[k];
	Object.assign(process.env, { YNAB_TOKEN: 'tok', YNAB_BUDGET_ID: 'b', PLAZA_PIN: '1234', ...extra });
	resetGuesses();
	return openDb(':memory:');
}

export const pkce = () => {
	const verifier = randomBytes(32).toString('base64url');
	const challenge = createHash('sha256').update(verifier).digest('base64url');
	return { verifier, challenge };
};

// The built-in iPhone app client, in the shape registration returns.
export const appClient = () => ({ client_id: APP_CLIENT.id, redirect_uris: [...APP_CLIENT.redirect_uris] });

export function authorizeUrl(client, challenge, scope = 'board', state = 'st') {
	const u = new URL(`${ORIGIN}/oauth/authorize`);
	const p = {
		response_type: 'code',
		client_id: client.client_id,
		redirect_uri: client.redirect_uris[0],
		code_challenge: challenge,
		code_challenge_method: 'S256',
		scope,
		state
	};
	for (const [k, v] of Object.entries(p)) u.searchParams.set(k, v);
	return u;
}

const formReq = (url, fields) =>
	new Request(url, { method: 'POST', body: new URLSearchParams(fields) });

// Submits the authorize form. Returns { location } on success or the
// ActionFailure ({ status, data }) when the form refuses.
export async function submit(url, fields) {
	try {
		return await actions.default({ request: formReq(url, fields), url });
	} catch (e) {
		if (e?.location) return { location: e.location };
		throw e;
	}
}

export async function exchange(client, code, verifier) {
	const r = await tokenPOST({
		request: formReq(`${ORIGIN}/oauth/token`, {
			grant_type: 'authorization_code',
			code,
			code_verifier: verifier,
			client_id: client.client_id,
			redirect_uri: client.redirect_uris[0]
		})
	});
	return { status: r.status, body: await r.json() };
}

export async function refresh(client, refresh_token) {
	const r = await tokenPOST({
		request: formReq(`${ORIGIN}/oauth/token`, {
			grant_type: 'refresh_token',
			refresh_token,
			client_id: client.client_id
		})
	});
	return { status: r.status, body: await r.json() };
}

// The whole sign-in: register, authorize with the PIN, swap the code.
export async function signIn({ name = "Sam's iPhone", secret = '1234', scope = 'board', client } = {}) {
	const c = client ?? appClient();
	const { verifier, challenge } = pkce();
	const res = await submit(authorizeUrl(c, challenge, scope), { name, secret });
	if (!res.location) throw new Error(`sign-in refused: ${res.status}`);
	const code = new URL(res.location).searchParams.get('code');
	const { body } = await exchange(c, code, verifier);
	return { client: c, ...body };
}

export const authed = (url, token, init = {}) =>
	new Request(url, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${token}` } });
