import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { afterSweep } from './notify.js';
import { setTransport } from './apns.js';
import { savePush } from './push.js';
import { db, openDb } from './db.js';
import { fresh, signIn, submit, authorizeUrl, appClient, pkce, refresh } from '../../test/helpers.js';

describe('the server log (R8.S6)', () => {
	let lines;
	beforeEach(() => {
		fresh({ PLAZA_ADMIN_PASSPHRASE: 'correct horse battery' });
		lines = [];
		for (const m of ['log', 'info', 'warn', 'error', 'debug']) {
			vi.spyOn(console, m).mockImplementation((...a) => lines.push(a.map(String).join(' ')));
		}
		setTransport(async () => ({ status: 500, reason: 'InternalServerError' }));
	});
	afterEach(() => {
		vi.restoreAllMocks();
		setTransport(null);
	});

	it('holds no PIN, passphrase, OAuth token or push token', async () => {
		const t = await signIn({ name: 'Log Test' });
		await submit(authorizeUrl(appClient(), pkce().challenge), { name: 'x', secret: '9876' });
		await submit(authorizeUrl(appClient(), pkce().challenge, 'admin'), { secret: 'wrong horse' });
		const admin = await signIn({ scope: 'admin', secret: 'correct horse battery' });
		const r = await refresh(t.client, t.refresh_token);
		const g = db().prepare("select id from grants where scope = 'board'").get();
		const push = 'ab'.repeat(32);
		savePush(g.id, { alert_token: push, widget_token: 'cd'.repeat(32) });
		const b = { month_label: 'December', spend: [], goals: [{ name: 'Disney', pct: 100 }] };
		await afterSweep(b, b, new Date(2026, 11, 10, 12));
		process.env.PLAZA_PIN = '5555';
		openDb(':memory:');

		const log = lines.join('\n');
		expect(lines.length).toBeGreaterThan(0); // the wrong guesses and the failed pushes log
		for (const secret of [
			'1234', '9876', '5555', 'correct horse battery', 'wrong horse',
			t.access_token, t.refresh_token, r.body.access_token, admin.access_token,
			push, 'cd'.repeat(32)
		]) {
			expect(log).not.toContain(secret);
		}
	}, 20000);
});
