import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resetCache } from './board.js';
import { requireConfig, trusted } from './auth.js';
import { fresh, signIn, submit, authorizeUrl, appClient, pkce, authed, ORIGIN } from '../../test/helpers.js';
import { GET as boardGET } from '../../routes/api/v1/board/+server.js';

const url = new URL(`${ORIGIN}/api/v1/board`);

describe('mock mode for App Review', () => {
	let fetch;
	beforeEach(() => {
		fresh({ PLAZA_DEMO: '1', PLAZA_PIN: '4321' });
		delete process.env.YNAB_TOKEN;
		delete process.env.YNAB_BUDGET_ID;
		resetCache();
		fetch = vi.fn();
		vi.stubGlobal('fetch', fetch);
	});
	afterEach(() => vi.unstubAllGlobals());

	it('serves sample data through the OAuth flow, with no YNAB call (R7.S4)', async () => {
		expect(() => requireConfig()).not.toThrow();
		const t = await signIn({ secret: '4321', name: 'App Review' });
		const r = await boardGET({ request: authed(url, t.access_token), url });
		const b = await r.json();
		expect(b.spend.map((s) => s.name)).toContain('Groceries');
		expect(b.goals.length).toBeGreaterThan(0);
		expect(fetch).not.toHaveBeenCalled();
	});

	it('still turns a wrong PIN away (R7.S5)', async () => {
		const res = await submit(authorizeUrl(appClient(), pkce().challenge), { name: 'x', secret: '0000' });
		expect(res.status).toBe(401);
	});

	it('keeps the web gate shut', () => {
		expect(trusted(undefined)).toBe(false);
	});

	it('stays open for local work when no PIN is set', () => {
		delete process.env.PLAZA_PIN;
		expect(trusted(undefined)).toBe(true);
	});
});
