// A fake YNAB API for tests. `categories` is a list of
// { id, name, group, balance, activity, goal_target, goal_percentage_complete,
//   hidden } in dollars; it is turned into the two YNAB responses Plaza reads.
import { vi } from 'vitest';

export function mockYnab(categories) {
	const state = { categories, calls: 0 };
	const fetch = vi.fn(async (url) => {
		state.calls++;
		const groups = new Map();
		for (const c of state.categories) {
			if (!groups.has(c.group)) groups.set(c.group, { name: c.group, hidden: false, deleted: false, categories: [] });
			groups.get(c.group).categories.push({ id: c.id, name: c.name, hidden: !!c.hidden, deleted: false });
		}
		const month = state.categories.map((c) => ({
			id: c.id,
			name: c.name,
			balance: Math.round((c.balance ?? 0) * 1000),
			activity: Math.round((c.activity ?? 0) * 1000),
			goal_target: Math.round((c.goal_target ?? 0) * 1000),
			goal_percentage_complete: c.goal_percentage_complete ?? null
		}));
		const data = String(url).endsWith('/categories')
			? { category_groups: [...groups.values()] }
			: { month: { categories: month } };
		return new Response(JSON.stringify({ data }), { status: 200 });
	});
	vi.stubGlobal('fetch', fetch);
	return state;
}

export const FAMILY = () => [
	{ id: 'g1', name: 'Groceries', group: 'Everyday', balance: 142, activity: -258 },
	{ id: 'd1', name: 'Dining Out', group: 'Everyday', balance: -35, activity: -135 },
	{ id: 'a1', name: 'Gas', group: 'Everyday', balance: 60, activity: -40 },
	{ id: 'm1', name: 'Mortgage', group: 'Bills', balance: 2100, activity: -2100 },
	{ id: 's1', name: 'Disney', group: 'Saving', balance: 1870, goal_target: 3000, goal_percentage_complete: 62 },
	{ id: 'x1', name: 'Secret Gift', group: 'Saving', balance: 200, goal_target: 400, goal_percentage_complete: 50 }
];

export const FAMILY_ENV = {
	PLAZA_SPEND_GROUPS: 'Everyday',
	PLAZA_HIDE_GROUPS: 'Bills',
	PLAZA_HIDE_CATEGORIES: 'Secret Gift'
};
