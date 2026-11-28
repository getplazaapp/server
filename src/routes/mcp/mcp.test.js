import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resetCache } from '$lib/server/board.js';
import { mockYnab, FAMILY, FAMILY_ENV } from '../../test/ynab.js';
import { fresh, signIn, authed, ORIGIN, appClient } from '../../test/helpers.js';
import { load } from '../oauth/authorize/+page.server.js';
import { authorizeUrl, pkce } from '../../test/helpers.js';
import { POST } from './+server.js';
import { GET as boardGET } from '../api/v1/board/+server.js';

const url = new URL(`${ORIGIN}/mcp`);
const boardUrl = new URL(`${ORIGIN}/api/v1/board`);

async function call(token, method, params = {}) {
	const body = { jsonrpc: '2.0', id: 1, method, params };
	const req = authed(url, token, {
		method: 'POST',
		headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
		body: JSON.stringify(body)
	});
	return POST({ request: req, url });
}

const tool = async (token, name, args = {}) => {
	const r = await call(token, 'tools/call', { name, arguments: args });
	expect(r.status).toBe(200);
	return (await r.json()).result;
};

const board = (token) => boardGET({ request: authed(boardUrl, token), url: boardUrl });

describe('admin MCP', () => {
	let admin;
	beforeEach(async () => {
		fresh({ ...FAMILY_ENV, PLAZA_ADMIN_PASSPHRASE: 'correct horse battery' });
		resetCache();
		mockYnab(FAMILY());
		admin = await signIn({ scope: 'admin', secret: 'correct horse battery', client: appClient() });
	});
	afterEach(() => vi.unstubAllGlobals());

	it('lists signed-in phones with name, sign-in and last-seen dates (R2.S1, R2.S2)', async () => {
		await signIn({ name: "Sam's iPhone" });
		await signIn({ name: 'Kitchen iPhone' });
		const res = await tool(admin.access_token, 'list_phones');
		const phones = JSON.parse(res.content[0].text);
		expect(phones.map((p) => p.name)).toEqual(["Sam's iPhone", 'Kitchen iPhone']);
		for (const p of phones) {
			expect(p.signed_in).toMatch(/^\d{4}-\d\d-\d\d$/);
			expect(p.last_seen).toMatch(/^\d{4}-\d\d-\d\d$/);
		}
	});

	it('removes one phone and leaves the other (R2.S3)', async () => {
		const sam = await signIn({ name: "Sam's iPhone" });
		const kitchen = await signIn({ name: 'Kitchen iPhone' });
		const res = await tool(admin.access_token, 'remove_phone', { phone: 'Kitchen iPhone' });
		expect(res.content[0].text).toContain('Signed out');
		expect((await board(kitchen.access_token)).status).toBe(401);
		expect((await board(sam.access_token)).status).toBe(200);
	});

	it('refuses an ambiguous name', async () => {
		await signIn({ name: 'iPhone' });
		await signIn({ name: 'iPhone' });
		const res = await tool(admin.access_token, 'remove_phone', { phone: 'iPhone' });
		expect(res.isError).toBe(true);
	});

	it('does not count the admin client as a phone', async () => {
		const phones = JSON.parse((await tool(admin.access_token, 'list_phones')).content[0].text);
		expect(phones).toEqual([]);
	});

	it('refuses a family token (R2.S5)', async () => {
		const phone = await signIn();
		const r = await call(phone.access_token, 'tools/list');
		expect(r.status).toBe(401);
		expect(r.headers.get('www-authenticate')).toContain('oauth-protected-resource/mcp');
	});

	it('refuses everything without the passphrase env var (R2.S6)', async () => {
		const phone = await signIn();
		delete process.env.PLAZA_ADMIN_PASSPHRASE;
		expect((await call(admin.access_token, 'tools/list')).status).toBe(401);
		expect(load({ url: authorizeUrl(appClient(), pkce().challenge, 'admin') }).error).toMatch(/no admin/);
		expect((await board(phone.access_token)).status).toBe(200);
	});
});
