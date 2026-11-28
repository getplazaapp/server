// One SQLite file holds everything Plaza must remember across a restart:
// OAuth clients and grants (a signed-in phone, or an admin MCP client),
// token hashes, push tokens and notification state. The board itself is
// never stored: it comes from YNAB on every sweep.
import { createHmac } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { env } from '$env/dynamic/private';

let sqlite;
try {
	sqlite = await import('node:sqlite');
} catch {
	sqlite = null;
}

const SCHEMA = `
create table if not exists meta (key text primary key, value text not null);
create table if not exists clients (
	id text primary key,
	name text not null,
	redirect_uris text not null,
	created_at integer not null
);
create table if not exists codes (
	hash text primary key,
	client_id text not null,
	scope text not null,
	name text not null,
	challenge text not null,
	redirect_uri text not null,
	expires_at integer not null
);
create table if not exists grants (
	id text primary key,
	scope text not null,
	name text not null,
	client_id text not null,
	created_at integer not null,
	last_seen integer not null
);
create table if not exists tokens (
	hash text primary key,
	grant_id text not null references grants(id) on delete cascade,
	kind text not null,
	expires_at integer,
	parent text,
	pair text
);
create table if not exists push (
	grant_id text primary key references grants(id) on delete cascade,
	alert_token text,
	widget_token text,
	kinds text not null
);
create table if not exists sent (key text primary key, at integer not null);
create table if not exists held (
	key text primary key,
	kind text not null,
	subject text not null,
	payload text not null,
	created_at integer not null
);
`;

let handle = null;

const defaultPath = () =>
	env.PLAZA_DB || (process.env.NODE_ENV === 'production' ? '/data/plaza.db' : '.plaza/plaza.db');

// The fingerprint of the two secrets that define "the family's gate".
// When either one changes, every grant is void: the same promise the web
// cookie makes ("changing either one signs out every device").
export const fingerprint = () =>
	createHmac('sha256', env.YNAB_TOKEN || 'plaza-demo')
		.update(`plaza-gate:${env.PLAZA_PIN ?? ''}`)
		.digest('base64url');

// The admin passphrase has its own fingerprint. A new passphrase (or none)
// ends every admin MCP grant, and leaves the family's phones signed in.
export const adminFingerprint = () =>
	createHmac('sha256', env.YNAB_TOKEN || 'plaza-demo')
		.update(`plaza-admin:${env.PLAZA_ADMIN_PASSPHRASE ?? ''}`)
		.digest('base64url');

function checkFingerprint(d, key, value, wipe, message) {
	const row = d.prepare('select value from meta where key = ?').get(key);
	if (row && row.value !== value) {
		wipe();
		console.warn(message);
	}
	d.prepare('insert into meta (key, value) values (?, ?) on conflict(key) do update set value = excluded.value').run(
		key,
		value
	);
}

export function openDb(path = defaultPath()) {
	if (!sqlite) {
		throw new Error('plaza: node:sqlite is missing; run Node 22.13 or later');
	}
	if (handle) handle.close();
	if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
	handle = new sqlite.DatabaseSync(path);
	handle.exec('pragma journal_mode = wal; pragma foreign_keys = on;');
	handle.exec(SCHEMA);

	const d = handle;
	checkFingerprint(
		d,
		'fingerprint',
		fingerprint(),
		() => d.exec('delete from codes; delete from tokens; delete from push; delete from grants;'),
		'plaza: the PIN or the YNAB token changed; every phone is signed out'
	);
	checkFingerprint(
		d,
		'admin_fingerprint',
		adminFingerprint(),
		() => {
			d.exec("delete from tokens where grant_id in (select id from grants where scope = 'admin');");
			d.exec("delete from grants where scope = 'admin';");
			d.exec("delete from codes where scope = 'admin';");
		},
		'plaza: the admin passphrase changed; every admin client is signed out'
	);
	return handle;
}

export function db() {
	return handle ?? openDb();
}

export function closeDb() {
	handle?.close();
	handle = null;
}
