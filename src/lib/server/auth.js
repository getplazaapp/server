import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from '$env/dynamic/private';

const demo = () => env.PLAZA_DEMO === '1';

// Demo mode serves sample data. Without a PIN it is open, for local work.
// With a PIN it is mock mode, the App Review server: every gate stays shut.
const open = () => demo() && !env.PLAZA_PIN;

// A board without a PIN is a board without a gate. Refuse to start rather
// than serve the family's numbers to anyone who finds the URL.
export function requireConfig() {
	if (open()) return;
	if (demo()) {
		if (!/^\d{4}$/.test(env.PLAZA_PIN)) throw new Error('plaza: PLAZA_PIN must be 4 digits');
		return;
	}
	const missing = ['YNAB_TOKEN', 'YNAB_BUDGET_ID'].filter((k) => !env[k]);
	if (missing.length) throw new Error(`plaza: missing ${missing.join(', ')}`);
	if (!/^\d{4}$/.test(env.PLAZA_PIN ?? '')) throw new Error('plaza: PLAZA_PIN must be 4 digits');
}

// Device cookies are `<random id>.<signature>`. The signing key is derived
// from the YNAB token (a secret the browser never sees) and the PIN, so a
// cookie reveals nothing about the PIN, and changing either one signs out
// every device at once.
const key = () => createHmac('sha256', env.YNAB_TOKEN || 'plaza-demo').update(`plaza-device:${env.PLAZA_PIN}`).digest();
const sign = (id) => createHmac('sha256', key()).update(id).digest('base64url');

const same = (a, b) => {
	const x = Buffer.from(String(a));
	const y = Buffer.from(String(b));
	return x.length === y.length && timingSafeEqual(x, y);
};

export function issueDevice() {
	const id = randomBytes(18).toString('base64url');
	return `${id}.${sign(id)}`;
}

export function trusted(cookieValue) {
	if (open()) return true;
	const [id, sig] = String(cookieValue ?? '').split('.');
	return Boolean(id && sig) && same(sig, sign(id));
}

// Guess budget: a 4-digit PIN falls to 10,000 tries, and per-IP limits mean
// little behind traefik, so wrong guesses draw from one shared hourly
// allowance. When it's spent the gate refuses everyone, right PIN included,
// until the oldest wrong guess ages out -- otherwise a lockout would leak
// which guess was right. At 10 an hour, the average brute force takes weeks.
const WINDOW = 60 * 60 * 1000;
const FAILS_PER_WINDOW = 10;
let fails = [];

export function checkPin(pin) {
	const now = Date.now();
	fails = fails.filter((t) => now - t < WINDOW);
	if (fails.length >= FAILS_PER_WINDOW) return 'locked';
	if (env.PLAZA_PIN && typeof pin === 'string' && same(pin, env.PLAZA_PIN)) return 'ok';
	fails.push(now);
	console.warn(`plaza: wrong PIN (${fails.length}/${FAILS_PER_WINDOW} this hour)`);
	return 'wrong';
}

// The admin passphrase opens the admin MCP endpoint. It draws from its own
// hourly budget, so a family member's typos never lock the admin out, and
// an attack on the admin gate never locks the family out.
let adminFails = [];

export const adminEnabled = () => Boolean(env.PLAZA_ADMIN_PASSPHRASE);

export function checkAdmin(passphrase) {
	if (!adminEnabled()) return 'wrong';
	const now = Date.now();
	adminFails = adminFails.filter((t) => now - t < WINDOW);
	if (adminFails.length >= FAILS_PER_WINDOW) return 'locked';
	if (typeof passphrase === 'string' && same(passphrase, env.PLAZA_ADMIN_PASSPHRASE)) return 'ok';
	adminFails.push(now);
	console.warn(`plaza: wrong admin passphrase (${adminFails.length}/${FAILS_PER_WINDOW} this hour)`);
	return 'wrong';
}

// For tests: forget every wrong guess.
export function resetGuesses() {
	fails = [];
	adminFails = [];
}

// How many wrong PIN guesses the shared budget holds now.
export const pinFailCount = () => fails.filter((t) => Date.now() - t < WINDOW).length;
