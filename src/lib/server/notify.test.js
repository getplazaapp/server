import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { afterSweep, notices } from './notify.js';
import { setTransport } from './apns.js';
import { savePush } from './push.js';
import { db } from './db.js';
import { fresh, signIn } from '../../test/helpers.js';

// Local times in the process TZ, the same clock the notifier reads.
const at = (day, hour, min = 0) => new Date(2026, 11, day, hour, min);
const tok = (n) => n.toString(16).padStart(64, '0');

const board = (spend = [], goals = []) => ({ month_label: 'December', updated_at: null, spend, goals });
const groceries = (available, spent) => ({ id: 'g1', name: 'Groceries', available, spent });
const dining = (available, spent) => ({ id: 'd1', name: 'Dining Out', available, spent });
const disney = (pct) => ({ name: 'Disney', saved: 30 * pct, target: 3000, pct });

describe('notifier', () => {
	let sent;
	let phones;

	async function phone(n, kinds = {}) {
		const t = await signIn({ name: `Phone ${n}` });
		const g = db().prepare('select id from grants order by created_at desc, rowid desc limit 1').get();
		savePush(g.id, { alert_token: tok(n), widget_token: tok(100 + n), kinds });
		return t;
	}

	const alerts = () => sent.filter((m) => m.type === 'alert');
	const to = (n) => alerts().filter((m) => m.device === tok(n));

	beforeEach(async () => {
		fresh();
		sent = [];
		setTransport(async (m) => {
			sent.push(m);
			return { status: 200, reason: '' };
		});
		phones = [await phone(1)];
	});
	afterEach(() => setTransport(null));

	it('sends goal reached once while the goal stays reached (R6.S1)', async () => {
		await afterSweep(null, board([], [disney(100)]), at(10, 12));
		await afterSweep(null, board([], [disney(100)]), at(10, 12, 5));
		expect(alerts()).toHaveLength(1);
		expect(alerts()[0].payload.aps.alert.title).toBe('Disney reached its goal');
	});

	it('sends goal reached once for a goal whose name holds an @', async () => {
		const trip = { name: 'Trip @ Disney', saved: 3000, target: 3000, pct: 100 };
		await afterSweep(null, board([], [trip]), at(10, 12));
		await afterSweep(null, board([], [trip]), at(10, 12, 5));
		await afterSweep(null, board([], [trip]), at(10, 12, 10));
		expect(alerts()).toHaveLength(1);
	});

	it('sends goal reached again after the goal drops and comes back', async () => {
		await afterSweep(null, board([], [disney(100)]), at(10, 12));
		await afterSweep(null, board([], [disney(90)]), at(10, 13));
		await afterSweep(null, board([], [disney(100)]), at(10, 14));
		expect(alerts()).toHaveLength(2);
	});

	it('sends the new month once at 8 AM on the 1st (R6.S2)', async () => {
		await afterSweep(null, board(), at(1, 7, 55));
		expect(alerts()).toHaveLength(0);
		await afterSweep(null, board(), at(1, 8, 0));
		await afterSweep(null, board(), at(1, 8, 5));
		expect(alerts()).toHaveLength(1);
		expect(alerts()[0].payload.aps.alert.title).toBe('December is ready');
	});

	it('sends runs low once per category per month (R6.S3)', async () => {
		await afterSweep(null, board([groceries(100, 300)]), at(10, 12));
		expect(alerts()).toHaveLength(0); // exactly 25% is not under 25%
		await afterSweep(null, board([groceries(99, 301)]), at(10, 12, 5));
		await afterSweep(null, board([groceries(80, 320)]), at(10, 12, 10));
		expect(alerts()).toHaveLength(1);
		expect(alerts()[0].payload.aps.alert.title).toBe('Groceries has $99 left');
	});

	it('sends hits $0 once, with no negative or overspent amount (R6.S4)', async () => {
		await afterSweep(null, board([dining(0, 135)]), at(10, 12));
		await afterSweep(null, board([dining(0, 170)]), at(10, 12, 5));
		expect(alerts()).toHaveLength(1);
		const { title, body } = alerts()[0].payload.aps.alert;
		expect(title).toBe('Dining Out has nothing left');
		expect(`${title} ${body}`).not.toMatch(/-|\$\d/);
	});

	it('skips a phone that turned a kind off (R6.S5)', async () => {
		await phone(2, { low: false });
		await afterSweep(null, board([groceries(50, 350)]), at(10, 12));
		expect(to(1)).toHaveLength(1);
		expect(to(2)).toHaveLength(0);
	});

	it('only notifies for what is on the board (R6.S6)', () => {
		// Hidden categories never reach the board (board.test.js); the
		// notifier reads only the board, so it has nothing else to see.
		expect(notices(board(), at(10, 12))).toEqual([]);
	});

	it('holds notices in quiet hours and sends them at 8 AM (R6.S8)', async () => {
		await afterSweep(null, board([groceries(50, 350)]), at(10, 23));
		expect(alerts()).toHaveLength(0);
		expect(db().prepare('select count(*) as n from held').get().n).toBe(1);
		await afterSweep(null, board([groceries(50, 350)]), at(11, 8));
		expect(alerts()).toHaveLength(1);
	});

	it('drops a held notice that is no longer true (R6.S9)', async () => {
		await afterSweep(null, board([dining(0, 135)]), at(10, 23));
		await afterSweep(null, board([dining(50, 135)]), at(11, 8));
		expect(alerts()).toHaveLength(0);
		expect(db().prepare('select count(*) as n from held').get().n).toBe(0);
	});

	it('sends a widget push on a changed board, even at night (R4.S4)', async () => {
		await phone(2);
		const b = board([groceries(120, 280)]);
		await afterSweep(b, b, at(10, 23));
		const w = sent.filter((m) => m.type === 'widgets').map((m) => m.device).sort();
		expect(w).toEqual([tok(101), tok(102)]);
		expect(alerts()).toHaveLength(0);
	});

	it('sends widget pushes at most once every 4 minutes (demo mode sweeps every 15 seconds)', async () => {
		const b = board([groceries(120, 280)]);
		await afterSweep(b, b, at(10, 12, 0));
		await afterSweep(b, b, at(10, 12, 1));
		await afterSweep(b, b, at(10, 12, 4));
		await afterSweep(b, b, at(10, 12, 5));
		expect(sent.filter((m) => m.type === 'widgets')).toHaveLength(2);
	});

	it('sends one copy when a left-over grant holds the same token', async () => {
		await signIn({ name: 'Same phone, again' });
		const g = db().prepare('select id from grants order by created_at desc, rowid desc limit 1').get();
		savePush(g.id, { alert_token: tok(1) });
		await afterSweep(null, board([], [disney(100)]), at(10, 12));
		expect(to(1)).toHaveLength(1);
	});

	it('tries a failed send again on the next sweep, and never twice to one phone', async () => {
		await phone(2);
		let down = true;
		setTransport(async (m) => {
			sent.push(m);
			return m.device === tok(2) && down ? { status: 503, reason: 'ServiceUnavailable' } : { status: 200, reason: '' };
		});
		await afterSweep(null, board([], [disney(100)]), at(10, 12));
		down = false;
		await afterSweep(null, board([], [disney(100)]), at(10, 12, 5));
		await afterSweep(null, board([], [disney(100)]), at(10, 12, 10));
		expect(to(1)).toHaveLength(1);
		expect(to(2)).toHaveLength(2); // the failed try, then the one that arrived
	});

	it('drops a push token that Apple says is gone', async () => {
		setTransport(async () => ({ status: 410, reason: 'Unregistered' }));
		await afterSweep(null, board([], [disney(100)]), at(10, 12));
		expect(db().prepare('select alert_token from push').get().alert_token).toBeNull();
	});

	it('sends nothing to a removed phone', async () => {
		const g = db().prepare('select id from grants').get();
		db().prepare('delete from push where grant_id = ?').run(g.id);
		await afterSweep(null, board([], [disney(100)]), at(10, 12));
		expect(alerts()).toHaveLength(0);
		expect(phones).toHaveLength(1);
	});
});
