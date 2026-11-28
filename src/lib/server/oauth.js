// A small OAuth 2.1 authorization server: authorization code with PKCE
// (S256 only), refresh tokens, dynamic client registration and revocation.
// It does only what Plaza needs. The family PIN (scope `board`) or the
// admin passphrase (scope `admin`) is the one credential; a grant is one
// signed-in phone or one admin MCP client.
//
// Tokens are random strings. The database keeps only their SHA-256 hashes,
// so a copy of the database signs nobody in. Nothing here logs a token.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { db } from './db.js';
import { adminEnabled } from './auth.js';

export const ACCESS_TTL = 60 * 60 * 1000; // one hour
export const CODE_TTL = 60 * 1000; // a code is good for one minute, once
export const MAX_REFRESH = 5; // refresh tokens a grant keeps: the newest ones
const SEEN_EVERY = 60 * 1000;

const random = () => randomBytes(32).toString('base64url');
const hash = (s) => createHash('sha256').update(String(s)).digest('base64url');
const now = () => Date.now();

export const scopes = () => (adminEnabled() ? ['board', 'admin'] : ['board']);

// --- clients (RFC 7591) ---

// A redirect URI must be https, a loopback http address (desktop MCP
// clients), or a private-use scheme with a dot or no slashes (the app).
export function validRedirect(uri) {
	let u;
	try {
		u = new URL(uri);
	} catch {
		return false;
	}
	if (u.hash) return false;
	if (u.protocol === 'https:') return true;
	if (u.protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
	return /^[a-z][a-z0-9+.-]*:$/.test(u.protocol) && !['javascript:', 'data:', 'file:'].includes(u.protocol);
}

// Registration needs no sign-in, so it has limits: a few short return
// addresses per client, unused clients go after a day, and a hard cap.
export const MAX_URIS = 5;
export const MAX_URI_LENGTH = 512;
export const MAX_CLIENTS = 1000;
export const UNUSED_CLIENT_TTL = 24 * 60 * 60 * 1000;

// The Plaza iPhone app is built in: it never registers, so a flood of
// registrations can never stop a phone from signing in. It is the only
// client that may ask for the family's `board` scope.
export const APP_CLIENT = Object.freeze({
	id: 'plaza-ios',
	name: 'Plaza for iPhone',
	redirect_uris: ['io.loomis.plaza:/oauth']
});

const UNUSED = 'id not in (select client_id from grants) and id not in (select client_id from codes)';

// Unused clients go after a day. At the cap, the oldest unused ones make room.
function pruneClients() {
	const d = db();
	d.prepare(`delete from clients where created_at < ? and ${UNUSED}`).run(now() - UNUSED_CLIENT_TTL);
	const over = d.prepare('select count(*) as n from clients').get().n - (MAX_CLIENTS - 1);
	if (over > 0) {
		d.prepare(`delete from clients where id in (select id from clients where ${UNUSED} order by created_at limit ?)`).run(
			over
		);
	}
}

export function registerClient(body) {
	const uris = Array.isArray(body?.redirect_uris) ? body.redirect_uris : [];
	const ok = (u) => typeof u === 'string' && u.length <= MAX_URI_LENGTH && validRedirect(u);
	if (!uris.length || uris.length > MAX_URIS || !uris.every(ok)) {
		return { error: 'invalid_redirect_uri' };
	}
	pruneClients();
	if (db().prepare('select count(*) as n from clients').get().n >= MAX_CLIENTS) {
		return { error: 'too_many_clients', status: 429 };
	}
	const name = String(body?.client_name ?? 'Plaza client').slice(0, 80);
	const id = random();
	db()
		.prepare('insert into clients (id, name, redirect_uris, created_at) values (?, ?, ?, ?)')
		.run(id, name, JSON.stringify(uris), now());
	return {
		client_id: id,
		client_name: name,
		redirect_uris: uris,
		token_endpoint_auth_method: 'none',
		grant_types: ['authorization_code', 'refresh_token'],
		response_types: ['code']
	};
}

const client = (id) => {
	if (id === APP_CLIENT.id) return { ...APP_CLIENT, redirect_uris: [...APP_CLIENT.redirect_uris] };
	const row = db().prepare('select * from clients where id = ?').get(String(id ?? ''));
	return row ? { ...row, redirect_uris: JSON.parse(row.redirect_uris) } : null;
};

// --- authorize ---

// Checks an authorization request. Errors that make the redirect URI
// untrustworthy are shown on the page; the caller must never redirect them.
export function checkAuthorize(params) {
	const get = (k) => params.get(k) ?? '';
	const c = client(get('client_id'));
	if (!c) return { error: 'This app is not registered with Plaza.' };
	const redirect_uri = get('redirect_uri');
	if (!c.redirect_uris.includes(redirect_uri)) return { error: 'This app sent a return address Plaza does not know.' };
	if (get('response_type') !== 'code') return { error: 'Plaza only supports the code flow.' };
	if (get('code_challenge_method') !== 'S256' || get('code_challenge').length < 43) {
		return { error: 'Plaza needs a PKCE S256 code challenge.' };
	}
	const scope = get('scope').split(' ').filter(Boolean);
	const wanted = scope.includes('admin') ? 'admin' : 'board';
	if (!scopes().includes(wanted)) return { error: 'This Plaza server has no admin access.' };
	// A phone signs in through the Plaza app. Any other client could send the
	// code anywhere (a web page, a browser's own URL scheme), so the family
	// PIN only ever signs in the built-in app client.
	if (wanted === 'board' && c.id !== APP_CLIENT.id) {
		return { error: 'Phones sign in to Plaza from the Plaza app.' };
	}
	return {
		client: c,
		scope: wanted,
		redirect_uri,
		destination: destination(redirect_uri),
		state: get('state'),
		challenge: get('code_challenge')
	};
}

// Where a code goes, in words the sign-in page shows before any secret is typed.
export function destination(uri) {
	const u = new URL(uri);
	if (u.protocol === 'https:') return { kind: 'web', label: u.host };
	if (u.protocol === 'http:') return { kind: 'local', label: `an app on this computer (${u.host})` };
	return { kind: 'app', label: `the app ${u.protocol.slice(0, -1)}` };
}

export function issueCode({ client, scope, name, challenge, redirect_uri }) {
	const code = random();
	db()
		.prepare(
			'insert into codes (hash, client_id, scope, name, challenge, redirect_uri, expires_at) values (?, ?, ?, ?, ?, ?, ?)'
		)
		.run(hash(code), client.id, scope, name, challenge, redirect_uri, now() + CODE_TTL);
	return code;
}

export function redirectWith(uri, params) {
	const u = new URL(uri);
	for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
	return u.toString();
}

// --- tokens ---

// Each issue makes a pair (an access and a refresh token). A pair made by
// a refresh remembers its parent: the refresh token it replaces.
function issueTokens(grant, parent = null) {
	const access = random();
	const refresh = random();
	const pair = random();
	const put = db().prepare(
		'insert into tokens (hash, grant_id, kind, expires_at, parent, pair) values (?, ?, ?, ?, ?, ?)'
	);
	put.run(hash(access), grant.id, 'access', now() + ACCESS_TTL, parent, pair);
	put.run(hash(refresh), grant.id, 'refresh', null, parent, pair);
	return {
		access_token: access,
		token_type: 'Bearer',
		expires_in: ACCESS_TTL / 1000,
		refresh_token: refresh,
		scope: grant.scope
	};
}

const sameStr = (a, b) => {
	const x = Buffer.from(a);
	const y = Buffer.from(b);
	return x.length === y.length && timingSafeEqual(x, y);
};

const bad = (error, status = 400) => ({ error, status });

export function token(form) {
	const get = (k) => String(form.get(k) ?? '');
	const d = db();
	const type = get('grant_type');

	if (type === 'authorization_code') {
		const row = d.prepare('select * from codes where hash = ?').get(hash(get('code')));
		if (row) d.prepare('delete from codes where hash = ?').run(row.hash); // a code works once
		if (!row || row.expires_at < now()) return bad('invalid_grant');
		if (row.client_id !== get('client_id') || row.redirect_uri !== get('redirect_uri')) return bad('invalid_grant');
		const verifier = get('code_verifier');
		if (verifier.length < 43 || !sameStr(createHash('sha256').update(verifier).digest('base64url'), row.challenge)) {
			return bad('invalid_grant');
		}
		const grant = {
			id: random(),
			scope: row.scope,
			name: row.name,
			client_id: row.client_id,
			created_at: now(),
			last_seen: now()
		};
		d.prepare(
			'insert into grants (id, scope, name, client_id, created_at, last_seen) values (?, ?, ?, ?, ?, ?)'
		).run(grant.id, grant.scope, grant.name, grant.client_id, grant.created_at, grant.last_seen);
		return issueTokens(grant);
	}

	if (type === 'refresh_token') {
		const row = d.prepare("select * from tokens where hash = ? and kind = 'refresh'").get(hash(get('refresh_token')));
		if (!row || (row.expires_at !== null && row.expires_at < now())) return bad('invalid_grant');
		const grant = d.prepare('select * from grants where id = ?').get(row.grant_id);
		if (!grant || grant.client_id !== get('client_id')) return bad('invalid_grant');
		// Rotate, but keep the old refresh token until the phone uses the new
		// pair. A response lost on a bad network, or two refreshes at once from
		// the app and a widget, never signs a phone out.
		promote(row);
		d.prepare('delete from tokens where grant_id = ? and expires_at < ?').run(grant.id, now());
		d.prepare('update grants set last_seen = ? where id = ?').run(now(), grant.id);
		const out = issueTokens(grant, row.hash);
		capRefresh(grant.id, row.hash);
		return out;
	}

	return bad('unsupported_grant_type');
}

// The first use of a pair proves the phone has it, so its parent refresh
// token can go. Other pairs made from the same parent (a lost response, or
// the app and a widget refreshing at once) stay valid: the phone may keep
// either one in its Keychain, and no timer ends it. A grant keeps only its
// newest MAX_REFRESH refresh tokens, so they cannot pile up.
function promote(row) {
	if (!row.parent) return;
	const d = db();
	d.prepare('delete from tokens where hash = ?').run(row.parent);
	d.prepare('update tokens set parent = null where parent = ?').run(row.parent);
}

// Keeps `keep` (the token the phone just used) and the newest others.
function capRefresh(grantId, keep) {
	db()
		.prepare(
			`delete from tokens where grant_id = ? and kind = 'refresh' and hash != ? and rowid not in
			 (select rowid from tokens where grant_id = ? and kind = 'refresh' and hash != ?
			  order by rowid desc limit ?)`
		)
		.run(grantId, keep, grantId, keep, MAX_REFRESH - 1);
}

// Revoking any token of a grant ends the grant: that is "Sign out".
export function revoke(form) {
	const row = db().prepare('select grant_id from tokens where hash = ?').get(hash(String(form.get('token') ?? '')));
	if (row) endGrant(row.grant_id);
}

export function endGrant(id) {
	const d = db();
	d.prepare('delete from push where grant_id = ?').run(id);
	d.prepare('delete from tokens where grant_id = ?').run(id);
	d.prepare('delete from grants where id = ?').run(id);
}

// --- the resource side ---

// The grant behind a request's bearer token, or null. A grant must hold
// the scope it asks for: a phone's `board` token never opens `admin`.
export function bearer(request, scope = 'board') {
	const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '');
	if (!m) return null;
	const d = db();
	const row = d.prepare("select * from tokens where hash = ? and kind = 'access'").get(hash(m[1]));
	if (!row || row.expires_at < now()) return null;
	const grant = d.prepare('select * from grants where id = ?').get(row.grant_id);
	if (!grant || grant.scope !== scope) return null;
	if (scope === 'admin' && !adminEnabled()) return null;
	promote(row);
	if (now() - grant.last_seen > SEEN_EVERY) {
		d.prepare('update grants set last_seen = ? where id = ?').run(now(), grant.id);
	}
	return grant;
}

export function metadata(origin) {
	return {
		issuer: origin,
		authorization_endpoint: `${origin}/oauth/authorize`,
		token_endpoint: `${origin}/oauth/token`,
		registration_endpoint: `${origin}/oauth/register`,
		revocation_endpoint: `${origin}/oauth/revoke`,
		response_types_supported: ['code'],
		grant_types_supported: ['authorization_code', 'refresh_token'],
		code_challenge_methods_supported: ['S256'],
		token_endpoint_auth_methods_supported: ['none'],
		revocation_endpoint_auth_methods_supported: ['none'],
		scopes_supported: scopes()
	};
}

export function resourceMetadata(origin, path = '') {
	return {
		resource: `${origin}${path}`,
		authorization_servers: [origin],
		scopes_supported: path === '/mcp' ? ['admin'] : ['board'],
		bearer_methods_supported: ['header']
	};
}

// A 401 that tells OAuth clients where to start (RFC 9728, section 5.1).
export function unauthorized(origin, path = '') {
	return new Response(JSON.stringify({ error: 'unauthorized' }), {
		status: 401,
		headers: {
			'Content-Type': 'application/json',
			'WWW-Authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource${path}"`
		}
	});
}
