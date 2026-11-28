import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { getBoard, resetCache } from './board.js';
import { mockYnab, FAMILY, FAMILY_ENV } from '../../test/ynab.js';
import { fresh } from '../../test/helpers.js';

const ALLOWED = new Set(['id', 'name', 'available', 'spent', 'saved', 'target', 'pct', 'month_label', 'updated_at', 'spend', 'goals']);

function walk(v, visit) {
	if (Array.isArray(v)) return v.forEach((x) => walk(x, visit));
	if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) (visit(k, x), walk(x, visit));
}

describe('the distilled board', () => {
	beforeEach(() => {
		fresh(FAMILY_ENV);
		resetCache();
		mockYnab(FAMILY());
	});
	afterEach(() => vi.unstubAllGlobals());

	it('floors an overspent category at $0 (R3.S4)', async () => {
		const b = await getBoard();
		expect(b.spend.find((s) => s.name === 'Dining Out').available).toBe(0);
	});

	it('carries only the allowed keys and no negative number (R3.S5)', async () => {
		const b = await getBoard();
		walk(b, (k, v) => {
			expect(ALLOWED.has(k), `unexpected key ${k}`).toBe(true);
			if (typeof v === 'number') expect(v).toBeGreaterThanOrEqual(0);
		});
		expect(JSON.stringify(b)).not.toMatch(/Mortgage|Secret Gift/);
	});

	it('gives each spend tile a stable id', async () => {
		const b = await getBoard();
		expect(b.spend.map((s) => s.id)).toEqual(['g1', 'd1', 'a1']);
	});

	it('keeps hidden categories off the board (R6.S6)', async () => {
		const b = await getBoard();
		expect(b.goals.map((g) => g.name)).toEqual(['Disney']);
	});
});
