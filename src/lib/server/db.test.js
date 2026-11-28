import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, closeDb } from './db.js';

const grant = (d, id, scope = 'board') =>
	d
		.prepare('insert into grants (id, scope, name, client_id, created_at, last_seen) values (?, ?, ?, ?, ?, ?)')
		.run(id, scope, id, 'c', 1, 1);
const count = (d, scope = 'board') => d.prepare('select count(*) as n from grants where scope = ?').get(scope).n;

describe('db', () => {
	let file;
	beforeEach(() => {
		file = join(mkdtempSync(join(tmpdir(), 'plaza-db-')), 'plaza.db');
		process.env.YNAB_TOKEN = 'tok-a';
		process.env.PLAZA_PIN = '1234';
		process.env.PLAZA_ADMIN_PASSPHRASE = 'old passphrase';
	});
	afterEach(() => closeDb());

	it('keeps grants across a restart with the same secrets (R2.S4)', () => {
		grant(openDb(file), 'one');
		grant(openDb(file), 'two');
		expect(count(openDb(file))).toBe(2);
	});

	it('signs out every phone when the PIN changes (R1.S5)', () => {
		grant(openDb(file), 'one');
		process.env.PLAZA_PIN = '9999';
		expect(count(openDb(file))).toBe(0);
	});

	it('signs out every phone when the YNAB token changes (R1.S5)', () => {
		grant(openDb(file), 'one');
		process.env.YNAB_TOKEN = 'tok-b';
		expect(count(openDb(file))).toBe(0);
	});

	it('signs out admin clients, and only them, when the passphrase changes', () => {
		const d = openDb(file);
		grant(d, 'phone');
		grant(d, 'admin', 'admin');
		process.env.PLAZA_ADMIN_PASSPHRASE = 'new passphrase';
		const after = openDb(file);
		expect(count(after, 'admin')).toBe(0);
		expect(count(after, 'board')).toBe(1);
	});

	it('signs out admin clients when the passphrase is removed and added back', () => {
		grant(openDb(file), 'admin', 'admin');
		delete process.env.PLAZA_ADMIN_PASSPHRASE;
		openDb(file);
		process.env.PLAZA_ADMIN_PASSPHRASE = 'old passphrase';
		expect(count(openDb(file), 'admin')).toBe(0);
	});
});
