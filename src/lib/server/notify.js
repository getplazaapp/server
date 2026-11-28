// The notifier runs after every sweep. It decides which notices are due,
// holds them through quiet hours, and sends them to each phone that wants
// that kind. Each notice goes out once: the `sent` table remembers it.
import { db } from './db.js';
import { allPush } from './push.js';
import * as apns from './apns.js';

export const QUIET_FROM = 21; // 9 PM
export const QUIET_UNTIL = 8; // 8 AM
export const LOW_SHARE = 0.25;
// Apple budgets widget pushes. A real sweep runs every 5 minutes; demo mode
// sweeps every 15 seconds, so widget pushes wait at least this long (a bit
// under 5 minutes, so timer drift never skips a real sweep).
export const WIDGET_EVERY = 4 * 60 * 1000;

// The family's local clock: the container's TZ, the same one the board's
// month uses.
export function local(now) {
	const p = Object.fromEntries(
		new Intl.DateTimeFormat('en-US', {
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			hourCycle: 'h23'
		})
			.formatToParts(now)
			.map((x) => [x.type, x.value])
	);
	return { month: `${p.year}-${p.month}`, day: Number(p.day), hour: Number(p.hour) };
}

export const quiet = (now) => {
	const { hour } = local(now);
	return hour >= QUIET_FROM || hour < QUIET_UNTIL;
};

const dollars = (n) => `$${Math.round(n).toLocaleString('en-US')}`;

// Every notice that is true for this board at this moment. Pure: the same
// board and clock always give the same list.
export function notices(board, now) {
	const { month, day, hour } = local(now);
	const out = [];

	if (day === 1 && hour >= QUIET_UNTIL && hour < QUIET_FROM) {
		out.push({
			key: `month:${month}`,
			kind: 'month',
			title: `${board.month_label} is ready`,
			body: "The new month's amounts are in."
		});
	}

	for (const g of board.goals ?? []) {
		if (g.pct >= 100) {
			out.push({ key: `goal:${g.name}`, kind: 'goal', title: `${g.name} reached its goal`, body: 'All saved up.' });
		}
	}

	for (const s of board.spend ?? []) {
		const start = s.available + s.spent; // what it started the month with
		if (start <= 0) continue;
		const id = s.id ?? s.name;
		if (s.available === 0) {
			out.push({
				key: `zero:${id}:${month}`,
				kind: 'zero',
				title: `${s.name} has nothing left`,
				body: 'That one is done for the month.'
			});
		} else if (s.available < LOW_SHARE * start) {
			out.push({
				key: `low:${id}:${month}`,
				kind: 'low',
				title: `${s.name} has ${dollars(s.available)} left`,
				body: `Of ${dollars(start)} this month.`
			});
		}
	}
	return out;
}

// A phone's own record of a notice: the notice key, then a separator that no
// category or goal name can hold, then the grant.
const SEP = '\u001f';
const forPhone = (key, grant) => `${key}${SEP}${grant}`;
const noticeOf = (key) => key.split(SEP)[0];

// Sends one notice. Each phone that gets it is remembered (forPhone),
// and the notice counts as sent only when no phone is left to try. A
// failed send is tried again on the next sweep, never twice to one phone.
async function deliver(n) {
	const d = db();
	const got = (grant) => Boolean(d.prepare('select 1 from sent where key = ?').get(forPhone(n.key, grant)));
	const phones = allPush().filter((p) => p.alert_token && p.kinds[n.kind] && !got(p.grant_id));
	const results = await Promise.all(phones.map((p) => apns.alert(p.alert_token, n.title, n.body)));
	const mark = d.prepare('insert or ignore into sent (key, at) values (?, ?)');
	phones.forEach((p, i) => {
		if (results[i] !== 'failed') mark.run(forPhone(n.key, p.grant_id), Date.now());
	});
	if (!results.includes('failed')) mark.run(n.key, Date.now());
}

// One notifier pass. `changed` is the board when the sweep changed it, or
// null; `board` is the current board.
export async function afterSweep(changed, board, now = new Date()) {
	const d = db();
	if (changed) {
		// Widget pushes are silent, so they go out at any hour.
		const last = Number(d.prepare("select value from meta where key = 'widget_push'").get()?.value ?? 0);
		if (now.getTime() - last >= WIDGET_EVERY) {
			d.prepare(
				"insert into meta (key, value) values ('widget_push', ?) on conflict(key) do update set value = excluded.value"
			).run(String(now.getTime()));
			const phones = allPush().filter((p) => p.widget_token);
			await Promise.all(phones.map((p) => apns.widgets(p.widget_token)));
		}
	}
	if (!board) return;

	const due = notices(board, now);
	const dueKeys = new Set(due.map((n) => n.key));
	const isSent = (k) => Boolean(d.prepare('select 1 from sent where key = ?').get(k));

	// A goal that drops below its target may notify again when it gets back.
	const forget = d.prepare('delete from sent where key = ?');
	for (const { key } of d.prepare("select key from sent where key like 'goal:%'").all()) {
		if (!dueKeys.has(noticeOf(key))) forget.run(key);
	}

	if (quiet(now)) {
		const hold = d.prepare(
			'insert or ignore into held (key, kind, subject, payload, created_at) values (?, ?, ?, ?, ?)'
		);
		for (const n of due) if (!isSent(n.key)) hold.run(n.key, n.kind, n.title, JSON.stringify(n), now.getTime());
		return;
	}

	// Morning: a held notice goes out only if it is still true, and a
	// notice that is still true is in `due`. So clear the hold list, then
	// send what is due and not yet sent.
	d.prepare('delete from held').run();
	for (const n of due) if (!isSent(n.key)) await deliver(n);
}
