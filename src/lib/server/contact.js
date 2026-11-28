import { env } from '$env/dynamic/private';

// The support page's contact form posts to Slack, through the incoming
// webhook in PLAZA_SLACK_WEBHOOK. No address appears on the public page.
//
// Per-IP limits mean little behind traefik (see the PIN budget in auth.js),
// so every message draws from one shared hourly allowance. A slot is taken
// before the post goes out, in one synchronous step, so a burst can't pass
// the limit while posts are in flight.
const WINDOW = 60 * 60 * 1000;
const PER_WINDOW = 20;
let sent = [];

export const LIMITS = { name: 100, reply: 200, message: 2000 };

// Slack reads <...> as links and mentions (<!channel>, <@U123>) and &
// as an entity: escape all three, so a message is only ever text.
export const escapeSlack = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function slackText({ name, reply, message }) {
	const who = [name, reply].filter(Boolean).map(escapeSlack).join(' · ') || 'no name given';
	return `*Plaza support message* from ${who}\n>>> ${escapeSlack(message)}`;
}

/** @returns {Promise<'sent' | 'busy' | 'off' | 'failed'>} */
export async function sendContact(fields, fetchImpl = fetch) {
	const url = env.PLAZA_SLACK_WEBHOOK;
	if (!url) return 'off';
	const now = Date.now();
	sent = sent.filter((t) => now - t < WINDOW);
	if (sent.length >= PER_WINDOW) return 'busy';
	sent.push(now);
	try {
		const res = await fetchImpl(url, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ text: slackText(fields) }),
			signal: AbortSignal.timeout(5000)
		});
		if (res.ok) return 'sent';
		console.warn(`plaza: the support message did not reach Slack (HTTP ${res.status})`);
	} catch (e) {
		console.warn(`plaza: the support message did not reach Slack (${e.name})`);
	}
	return 'failed';
}

// For tests: forget every message sent this hour.
export function resetContact() {
	sent = [];
}
