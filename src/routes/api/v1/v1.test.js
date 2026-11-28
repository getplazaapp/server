import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { getBoard, resetCache, sweepOnce } from '$lib/server/board.js';
import { mockYnab, FAMILY, FAMILY_ENV } from '../../../test/ynab.js';
import { fresh, signIn, authed, ORIGIN } from '../../../test/helpers.js';
import { endGrant } from '$lib/server/oauth.js';
import { db } from '$lib/server/db.js';
import { GET as boardGET } from './board/+server.js';
import { GET as eventsGET } from './events/+server.js';
import { GET as helloGET } from './hello/+server.js';
import { GET as pushGET, PUT as pushPUT } from './push/+server.js';

const url = new URL(`${ORIGIN}/api/v1/board`);

async function readEvent(reader) {
	const dec = new TextDecoder();
	let buf = '';
	for (;;) {
		const { value } = await reader.read();
		buf += dec.decode(value);
		const m = /data: (.*)\n\n/.exec(buf);
		if (m) return JSON.parse(m[1]);
	}
}

describe('mobile API', () => {
	let ynab;
	beforeEach(() => {
		fresh(FAMILY_ENV);
		resetCache();
		ynab = mockYnab(FAMILY());
	});
	afterEach(() => vi.unstubAllGlobals());

	it('serves the same board as the web page (R3.S1)', async () => {
		const t = await signIn();
		const r = await boardGET({ request: authed(url, t.access_token), url });
		expect(r.status).toBe(200);
		expect(await r.json()).toEqual(await getBoard());
	});

	it('answers 401 with resource metadata without a token', async () => {
		const r = await boardGET({ request: new Request(url), url });
		expect(r.status).toBe(401);
		expect(r.headers.get('www-authenticate')).toContain('/.well-known/oauth-protected-resource');
	});

	it('streams a changed board live (R3.S2)', async () => {
		const t = await signIn();
		const r = eventsGET({ request: authed(url, t.access_token), url });
		const reader = r.body.getReader();
		const first = await readEvent(reader);
		expect(first.spend.find((s) => s.name === 'Groceries').available).toBe(142);

		ynab.categories[0] = { ...ynab.categories[0], balance: 122, activity: -278 };
		await sweepOnce();
		const next = await readEvent(reader);
		expect(next.spend.find((s) => s.name === 'Groceries').available).toBe(122);
		await reader.cancel();
	});

	it('closes the live stream once the phone is removed (R2.S3)', async () => {
		const t = await signIn();
		const r = eventsGET({ request: authed(url, t.access_token), url });
		const reader = r.body.getReader();
		await readEvent(reader);
		endGrant(db().prepare('select id from grants').get().id);
		ynab.categories[0] = { ...ynab.categories[0], balance: 100, activity: -300 };
		await sweepOnce();
		const { done } = await reader.read();
		expect(done).toBe(true);
	});

	it('says it is a Plaza server (R7.S1)', async () => {
		expect(await helloGET().json()).toEqual({ plaza: true, api: 1 });
	});

	it('stores push tokens and choices, with all kinds on at first', async () => {
		const t = await signIn();
		const first = await (await pushGET({ request: authed(url, t.access_token), url })).json();
		expect(first.kinds).toEqual({ goal: true, month: true, low: true, zero: true });
		const r = await pushPUT({
			request: authed(url, t.access_token, {
				method: 'PUT',
				body: JSON.stringify({ alert_token: 'ab'.repeat(32), kinds: { low: false } })
			}),
			url
		});
		const body = await r.json();
		expect(body).toEqual({ kinds: { goal: true, month: true, low: false, zero: true }, alerts: true, widgets: false });
		expect(JSON.stringify(body)).not.toContain('abab');
	});

	it('refuses a push token that is not hex', async () => {
		const t = await signIn();
		const r = await pushPUT({
			request: authed(url, t.access_token, { method: 'PUT', body: JSON.stringify({ alert_token: '<script>' }) }),
			url
		});
		expect(r.status).toBe(400);
	});
});
