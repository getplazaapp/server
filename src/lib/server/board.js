// The board is the only shape the browser ever sees. Debt, income, account
// balances and individual transactions are not merely hidden by the UI —
// they are never put on the wire. A per-category monthly spend total is
// the one exception. This module reads YNAB's full category list and
// forwards only what a family member can act on cheerfully.
import { env } from '$env/dynamic/private';

let cache = { at: 0, board: null };
const TTL = 10 * 60 * 1000; // fallback when the sweeper isn't running
const SWEEP = 5 * 60 * 1000; // YNAB allows 200 req/hour; twelve is polite

// SSE subscribers: the sweeper pushes a changed board to every open kiosk.
const subscribers = new Set();
export function subscribe(fn) {
	subscribers.add(fn);
	return () => subscribers.delete(fn);
}

const shape = (b) => JSON.stringify({ ...b, updated_at: null });

async function ynab(path) {
	const resp = await fetch(`https://api.ynab.com/v1/budgets/${env.YNAB_BUDGET_ID}${path}`, {
		headers: { Authorization: `Bearer ${env.YNAB_TOKEN}` }
	});
	if (!resp.ok) throw new Error(`ynab ${path}: ${resp.status}`);
	return (await resp.json()).data;
}

// The family's month, as 'YYYY-MM-01' in the server's TZ (the Dockerfile
// pins America/New_York). YNAB's "current month" is UTC, which would roll
// the board over at 8pm on the last evening of every month.
function localMonth() {
	const p = Object.fromEntries(
		new Intl.DateTimeFormat('en-US', { year: 'numeric', month: '2-digit' })
			.formatToParts(new Date())
			.map((x) => [x.type, x.value])
	);
	return `${p.year}-${p.month}-01`;
}

const monthLabel = (month) =>
	new Date(`${month}T00:00:00Z`).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });

async function refresh() {
	// Group structure (names, hidden groups) comes from /categories; the
	// amounts come from the explicitly named local month. Two requests a
	// sweep is 24 an hour, well inside YNAB's 200.
	const month = localMonth();
	const [structure, detail] = await Promise.all([ynab('/categories'), ynab(`/months/${month}`)]);
	const board = distill(structure.category_groups, detail.month.categories, month);
	const changed = !cache.board || shape(board) !== shape(cache.board);
	cache = { at: Date.now(), board };
	return changed;
}

export async function getBoard() {
	if (env.PLAZA_DEMO === '1') return cache.board ?? demoBoard();

	if (!cache.board || Date.now() - cache.at >= TTL) {
		try {
			await refresh();
		} catch (e) {
			console.error('ynab refresh:', e.message);
			if (!cache.board) throw e; // nothing to fall back to
			// otherwise: keep serving the last good board
		}
	}

	return cache.board;
}

// The sweeper is the push half of the kiosk: poll YNAB (it has no
// webhooks), and when the distilled board actually changes, broadcast it
// so open kiosks roll to the new numbers while people watch.
// `after(changed, board)` runs after each sweep: the notifier hangs here.
export function startSweeper(after = async () => {}) {
	if (globalThis.__plazaSweeper) return; // survive dev-server module reloads
	globalThis.__plazaSweeper = setInterval(
		async () => {
			const changed = await sweepOnce();
			try {
				await after(changed, cache.board);
			} catch (e) {
				console.error('after sweep:', e.message);
			}
		},
		env.PLAZA_DEMO === '1' ? 15 * 1000 : SWEEP
	);
}

// One sweep: refresh the board and broadcast it when it changed. Returns
// the board it broadcast, or null.
export async function sweepOnce() {
	try {
		if (env.PLAZA_DEMO === '1') {
			// Demo mode sweeps a random walk so the roll is showable.
			const b = demoBoard();
			b.spend = b.spend.map((s) => {
				const delta = Math.round(Math.random() * 30 - 15);
				return {
					...s,
					available: Math.max(s.available + delta, 0),
					spent: Math.max(s.spent - delta, 0)
				};
			});
			cache = { at: Date.now(), board: b };
			subscribers.forEach((fn) => fn(b));
			return b;
		}
		if (await refresh()) {
			subscribers.forEach((fn) => fn(cache.board));
			return cache.board;
		}
	} catch (e) {
		console.error('sweep:', e.message);
	}
	return null;
}

// For tests: forget the cached board.
export function resetCache() {
	cache = { at: 0, board: null };
}

const csvSet = (s) =>
	new Set(
		(s ?? '')
			.split(',')
			.map((x) => x.trim().toLowerCase())
			.filter(Boolean)
	);

function distill(groups, monthCategories, month) {
	const amounts = new Map(monthCategories.map((c) => [c.id, c]));
	const spendGroups = csvSet(env.PLAZA_SPEND_GROUPS);
	const hideGroups = csvSet(env.PLAZA_HIDE_GROUPS);
	const hideCats = csvSet(env.PLAZA_HIDE_CATEGORIES);
	// When set, only these groups feed the goals section — curation then
	// lives entirely in YNAB: drag a category in, give it a target.
	const goalGroups = csvSet(env.PLAZA_GOAL_GROUPS);

	const board = {
		updated_at: new Date().toISOString(),
		month_label: monthLabel(month),
		spend: [],
		goals: []
	};

	for (const g of groups) {
		if (g.hidden || g.deleted || hideGroups.has(g.name.toLowerCase())) continue;
		const inSpend = spendGroups.has(g.name.toLowerCase());

		for (const listed of g.categories) {
			if (listed.hidden || listed.deleted || hideCats.has(listed.name.toLowerCase())) continue;
			const c = amounts.get(listed.id);
			if (!c) continue; // created after the month began; it has no numbers yet

			if (inSpend) {
				// Milliunits to dollars, floored at zero: the board never scolds.
				// c.activity is negative for outflows this month, so flip and floor it.
				// Rounded to whole dollars before flooring, so spent + available
				// always sums to the displayed total.
				board.spend.push({
					id: c.id, // stable across renames: a Lock Screen widget follows it
					name: c.name,
					available: Math.max(Math.round(c.balance / 1000), 0),
					spent: Math.max(Math.round(-c.activity / 1000), 0)
				});
				continue;
			}

			if (goalGroups.size && !goalGroups.has(g.name.toLowerCase())) continue;

			// Any target counts. YNAB's API can only create NEED goals, so
			// filtering by type silently hid categories made outside the app.
			if (c.goal_target > 0) {
				board.goals.push({
					name: c.name,
					saved: Math.max(c.balance / 1000, 0),
					target: c.goal_target / 1000,
					pct: Math.min(c.goal_percentage_complete ?? 0, 100)
				});
			}
		}
	}

	board.goals.sort((a, b) => b.pct - a.pct);
	return board;
}

// demoBoard lets the kiosk be seen before any YNAB token exists.
const demoBoard = () => ({
	updated_at: new Date().toISOString(),
	month_label: monthLabel(localMonth()),
	spend: [
		{ id: 'demo-dining', name: 'Dining Out', available: 142, spent: 158 },
		{ id: 'demo-groceries', name: 'Groceries', available: 388, spent: 412 },
		{ id: 'demo-fun', name: 'Fun Money', available: 75, spent: 25 },
		{ id: 'demo-gas', name: 'Gas', available: 96, spent: 64 },
		{ id: 'demo-kids', name: "Kids' Stuff", available: 54, spent: 46 },
		{ id: 'demo-coffee', name: 'Coffee', available: 22, spent: 38 }
	],
	goals: [
		{ name: 'Disney Trip', saved: 1870, target: 3000, pct: 62 },
		{ name: 'New Couch', saved: 640, target: 1200, pct: 53 },
		{ name: 'Christmas', saved: 410, target: 1500, pct: 27 },
		{ name: 'Rainy Day', saved: 2300, target: 10000, pct: 23 }
	]
});
