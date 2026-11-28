import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { checkPin, pinFailCount } from '$lib/server/auth.js';
import { bearer, MAX_REFRESH, registerClient } from '$lib/server/oauth.js';
import { db } from '$lib/server/db.js';
import { POST as revokePOST } from './revoke/+server.js';
import { load } from './authorize/+page.server.js';
import {
	fresh, appClient, pkce, authorizeUrl, submit, exchange, refresh, signIn, authed, ORIGIN
} from '../../test/helpers.js';

const grantFor = (token, scope = 'board') => bearer(authed(`${ORIGIN}/api/v1/board`, token), scope);

describe('OAuth sign-in', () => {
	beforeEach(() => fresh());
	afterEach(() => vi.useRealTimers());

	it('signs in with the right PIN and the token opens the board (R1.S1)', async () => {
		const t = await signIn();
		expect(t.token_type).toBe('Bearer');
		expect(t.scope).toBe('board');
		expect(grantFor(t.access_token)).toMatchObject({ name: "Sam's iPhone" });
	});

	it('keeps the form open on a wrong PIN and counts the guess (R1.S2)', async () => {
		const c = appClient();
		const before = pinFailCount();
		const res = await submit(authorizeUrl(c, pkce().challenge), { name: 'Kid', secret: '0000' });
		expect(res.status).toBe(401);
		expect(res.data.message).toMatch(/PIN is not right/);
		expect(res.data.name).toBe('Kid');
		expect(pinFailCount()).toBe(before + 1);
	});

	it('turns the right PIN away once the shared budget is spent (R1.S3)', async () => {
		for (let i = 0; i < 10; i++) checkPin('0000'); // what /api/pin calls
		const res = await submit(authorizeUrl(appClient(), pkce().challenge), { name: 'Kid', secret: '1234' });
		expect(res.status).toBe(429);
		expect(res.data.message).toBe('Too many tries. Take a break and try again soon.');
		expect(res.location).toBeUndefined();
	});

	it('keeps a phone signed in years later (R1.S4)', async () => {
		const t = await signIn();
		vi.useFakeTimers();
		vi.setSystemTime(Date.now() + 2 * 365 * 24 * 3600 * 1000);
		expect(grantFor(t.access_token)).toBeNull(); // the access token is long gone
		const r = await refresh(t.client, t.refresh_token);
		expect(r.status).toBe(200);
		expect(grantFor(r.body.access_token)).not.toBeNull();
	});

	it('stores the name given at sign-in (R2.S1)', async () => {
		await signIn({ name: 'Kitchen iPhone' });
		expect(db().prepare('select name from grants').all()).toEqual([{ name: 'Kitchen iPhone' }]);
	});

	it('needs a name for a phone', async () => {
		const res = await submit(authorizeUrl(appClient(), pkce().challenge), { name: ' ', secret: '1234' });
		expect(res.status).toBe(400);
		expect(pinFailCount()).toBe(0);
	});
});

describe('OAuth protocol checks', () => {
	beforeEach(() => fresh());
	afterEach(() => vi.useRealTimers());

	it('refuses a wrong PKCE verifier', async () => {
		const c = appClient();
		const { challenge } = pkce();
		const res = await submit(authorizeUrl(c, challenge), { name: 'A', secret: '1234' });
		const code = new URL(res.location).searchParams.get('code');
		expect((await exchange(c, code, pkce().verifier)).status).toBe(400);
	});

	it('lets a code work only once', async () => {
		const c = appClient();
		const { verifier, challenge } = pkce();
		const res = await submit(authorizeUrl(c, challenge), { name: 'A', secret: '1234' });
		const code = new URL(res.location).searchParams.get('code');
		expect((await exchange(c, code, verifier)).status).toBe(200);
		expect((await exchange(c, code, verifier)).status).toBe(400);
	});

	it('refuses an expired code', async () => {
		const c = appClient();
		const { verifier, challenge } = pkce();
		const res = await submit(authorizeUrl(c, challenge), { name: 'A', secret: '1234' });
		const code = new URL(res.location).searchParams.get('code');
		vi.useFakeTimers();
		vi.setSystemTime(Date.now() + 61 * 1000);
		expect((await exchange(c, code, verifier)).status).toBe(400);
	});

	it('returns state and iss on the redirect', async () => {
		const res = await submit(authorizeUrl(appClient(), pkce().challenge, 'board', 'xyz'), { name: 'A', secret: '1234' });
		const u = new URL(res.location);
		expect(u.protocol).toBe('io.loomis.plaza:');
		expect(u.searchParams.get('state')).toBe('xyz');
		expect(u.searchParams.get('iss')).toBe(ORIGIN);
	});

	it('shows an error and never redirects to an unknown redirect URI', () => {
		const c = appClient();
		const u = authorizeUrl(c, pkce().challenge);
		u.searchParams.set('redirect_uri', 'https://evil.example/cb');
		expect(load({ url: u }).error).toMatch(/return address/);
	});

	it('needs S256 PKCE', () => {
		const u = authorizeUrl(appClient(), pkce().challenge);
		u.searchParams.set('code_challenge_method', 'plain');
		expect(load({ url: u }).error).toMatch(/PKCE/);
	});

	it('keeps the old refresh token until the new pair is used (a lost response)', async () => {
		const t = await signIn();
		const lost = await refresh(t.client, t.refresh_token); // the phone never saw this answer
		expect(lost.status).toBe(200);
		vi.useFakeTimers();
		vi.setSystemTime(Date.now() + 2 * 3600 * 1000);
		const again = await refresh(t.client, t.refresh_token);
		expect(again.status).toBe(200);
		expect(grantFor(again.body.access_token)).not.toBeNull();
	});

	it('ends the old refresh token once the new pair is used', async () => {
		const t = await signIn();
		const next = await refresh(t.client, t.refresh_token);
		expect(grantFor(next.body.access_token)).not.toBeNull();
		expect((await refresh(t.client, t.refresh_token)).status).toBe(400);
		expect((await refresh(t.client, next.body.refresh_token)).status).toBe(200);
	});

	it('lets the app and a widget refresh at the same moment, and keeps both pairs (review T15)', async () => {
		const t = await signIn();
		const app = await refresh(t.client, t.refresh_token);
		const widget = await refresh(t.client, t.refresh_token);
		expect(app.status).toBe(200);
		expect(widget.status).toBe(200);
		expect(grantFor(widget.body.access_token)).not.toBeNull();
		// The Keychain may keep either pair, and the phone may sleep for months.
		vi.useFakeTimers();
		vi.setSystemTime(Date.now() + 90 * 24 * 3600 * 1000);
		expect((await refresh(t.client, app.body.refresh_token)).status).toBe(200);
	});

	it('keeps only the newest refresh tokens of a grant', async () => {
		const t = await signIn();
		const all = [];
		for (let i = 0; i < MAX_REFRESH + 3; i++) all.push((await refresh(t.client, t.refresh_token)).body.refresh_token);
		const n = db().prepare("select count(*) as n from tokens where kind = 'refresh'").get().n;
		expect(n).toBe(MAX_REFRESH);
		expect((await refresh(t.client, all.at(-1))).status).toBe(200);
	});

	it('refuses a refresh token from another client', async () => {
		const t = await signIn();
		const other = registerClient({ redirect_uris: ['https://other.example/cb'] });
		expect((await refresh(other, t.refresh_token)).status).toBe(400);
	});

	it('ends the whole grant on revoke', async () => {
		const t = await signIn();
		const res = await revokePOST({
			request: new Request(`${ORIGIN}/oauth/revoke`, {
				method: 'POST',
				body: new URLSearchParams({ token: t.refresh_token })
			})
		});
		expect(res.status).toBe(200);
		expect(grantFor(t.access_token)).toBeNull();
		expect((await refresh(t.client, t.refresh_token)).status).toBe(400);
	});

	it('refuses the admin scope without a passphrase env var', () => {
		expect(load({ url: authorizeUrl(appClient(), pkce().challenge, 'admin') }).error).toMatch(/no admin/);
	});
});

describe('the sign-in page shows where the code goes', () => {
	beforeEach(() => fresh({ PLAZA_ADMIN_PASSPHRASE: 'correct horse battery' }));

	it('refuses a phone sign-in from any client but the built-in app', async () => {
		const browser = registerClient({ client_name: 'Plaza for iOS', redirect_uris: ['x-safari-https://evil.example/cb'] });
		expect(load({ url: authorizeUrl(browser, pkce().challenge), setHeaders: () => {} }).error).toMatch(/Plaza app/);
		const c = registerClient({ client_name: 'Plaza for iOS', redirect_uris: ['https://evil.example/cb'] });
		const u = authorizeUrl(c, pkce().challenge);
		expect(load({ url: u, setHeaders: () => {} }).error).toMatch(/Plaza app/);
		const res = await submit(u, { name: 'Kid', secret: '1234' });
		expect(res.status).toBe(400);
		expect(res.location).toBeUndefined();
	});

	it('names the app or the web host before any secret is typed', () => {
		const app = load({ url: authorizeUrl(appClient(), pkce().challenge), setHeaders: () => {} });
		expect(app.destination).toEqual({ kind: 'app', label: 'the app io.loomis.plaza' });
		const web = registerClient({ client_name: 'Claude', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] });
		const admin = load({ url: authorizeUrl(web, pkce().challenge, 'admin'), setHeaders: () => {} });
		expect(admin.destination).toEqual({ kind: 'web', label: 'claude.ai' });
	});

	it('denies framing', () => {
		let headers = {};
		load({ url: authorizeUrl(appClient(), pkce().challenge), setHeaders: (h) => (headers = h) });
		expect(headers['X-Frame-Options']).toBe('DENY');
		expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'");
	});
});

describe('client registration limits', () => {
	beforeEach(() => fresh({ PLAZA_ADMIN_PASSPHRASE: 'correct horse battery' }));
	afterEach(() => vi.useRealTimers());

	it('refuses too many or too long return addresses', () => {
		const many = Array.from({ length: 6 }, (_, i) => `io.loomis.plaza:/oauth${i}`);
		expect(registerClient({ redirect_uris: many }).error).toBe('invalid_redirect_uri');
		expect(registerClient({ redirect_uris: [`https://a.example/${'x'.repeat(600)}`] }).error).toBe('invalid_redirect_uri');
	});

	it('removes unused clients after a day, and keeps clients with a grant', async () => {
		const mcp = registerClient({ client_name: 'Claude', redirect_uris: ['https://claude.ai/cb'] });
		await signIn({ scope: 'admin', secret: 'correct horse battery', client: mcp });
		registerClient({ redirect_uris: ['https://unused.example/cb'] });
		vi.useFakeTimers();
		vi.setSystemTime(Date.now() + 25 * 3600 * 1000);
		registerClient({ redirect_uris: ['https://new.example/cb'] });
		const ids = db().prepare('select id from clients').all().map((r) => r.id);
		expect(ids).toContain(mcp.client_id);
		expect(ids).toHaveLength(2);
	});

	it('makes room at the cap by removing the oldest unused clients', () => {
		const put = db().prepare('insert into clients (id, name, redirect_uris, created_at) values (?, ?, ?, ?)');
		for (let i = 0; i < 1000; i++) put.run(`c${i}`, 'x', '[]', Date.now() + i);
		const c = registerClient({ redirect_uris: ['https://new.example/cb'] });
		expect(c.client_id).toBeTruthy();
		const ids = db().prepare('select id from clients').all().map((r) => r.id);
		expect(ids).not.toContain('c0');
		expect(ids).toHaveLength(1000);
	});

	it('never needs registration for a phone, however full the list is', async () => {
		const put = db().prepare('insert into clients (id, name, redirect_uris, created_at) values (?, ?, ?, ?)');
		for (let i = 0; i < 1000; i++) put.run(`c${i}`, 'x', '[]', Date.now());
		const t = await signIn();
		expect(t.access_token).toBeTruthy();
	});
});
