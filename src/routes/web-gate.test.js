import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { issueDevice } from '$lib/server/auth.js';
import { resetCache } from '$lib/server/board.js';
import { mockYnab, FAMILY, FAMILY_ENV } from '../test/ynab.js';
import { fresh } from '../test/helpers.js';
import { load } from './+page.server.js';
import { POST as pinPOST } from './api/pin/+server.js';

const cookies = (value) => {
	const jar = { plaza: value };
	return { get: (k) => jar[k], set: (k, v) => (jar[k] = v), jar };
};
const pin = (p, c = cookies()) =>
	pinPOST({ request: new Request('https://plaza.test/api/pin', { method: 'POST', body: JSON.stringify({ pin: p }) }), cookies: c });

describe('the web board does not change (R8.S5)', () => {
	beforeEach(() => {
		fresh(FAMILY_ENV);
		resetCache();
		mockYnab(FAMILY());
	});
	afterEach(() => vi.unstubAllGlobals());

	it('loads the board for an existing device cookie', async () => {
		const data = await load({ cookies: cookies(issueDevice()) });
		expect(data.board.spend.length).toBe(3);
	});

	it('locks a browser with no cookie', async () => {
		expect(await load({ cookies: cookies() })).toEqual({ locked: true });
	});

	it('keeps the 204, 401 and 429 answers of /api/pin', async () => {
		const c = cookies();
		expect((await pin('1234', c)).status).toBe(204);
		expect(c.jar.plaza).toMatch(/\./);
		expect((await pin('0000')).status).toBe(401);
		for (let i = 0; i < 9; i++) await pin('0000');
		expect((await pin('1234')).status).toBe(429);
	}, 20000);
});
