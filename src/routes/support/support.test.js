import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fresh } from '../../test/helpers.js';
import { resetContact, escapeSlack } from '$lib/server/contact.js';
import { actions } from './+page.server.js';

const HOOK = 'https://hooks.slack.test/services/T/B/x';
const submit = (fields) => {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	return actions.default({ request: new Request('https://plaza.test/support', { method: 'POST', body }) });
};
const slack = (impl = async () => new Response('ok')) => {
	const spy = vi.fn(impl);
	vi.stubGlobal('fetch', spy);
	return spy;
};

describe('the support contact form posts to Slack', () => {
	beforeEach(() => {
		fresh({ PLAZA_SLACK_WEBHOOK: HOOK });
		resetContact();
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		delete process.env.PLAZA_SLACK_WEBHOOK;
	});

	it('posts the message to the webhook', async () => {
		const spy = slack();
		expect(await submit({ name: 'Sam', reply: 'sam@example.com', message: 'The widget is blank.' })).toEqual({ sent: true });
		expect(spy).toHaveBeenCalledOnce();
		const [url, init] = spy.mock.calls[0];
		expect(url).toBe(HOOK);
		const { text } = JSON.parse(init.body);
		expect(text).toContain('Sam · sam@example.com');
		expect(text).toContain('The widget is blank.');
	});

	it('escapes Slack markup, so a message cannot ping a channel or make a link', async () => {
		const spy = slack();
		await submit({ message: '<!channel> & <https://x.test|click>' });
		const { text } = JSON.parse(spy.mock.calls[0][1].body);
		expect(text).not.toMatch(/<!channel>|<https/);
		expect(text).toContain(escapeSlack('<!channel> & <https://x.test|click>'));
	});

	it('drops a bot that fills the honeypot, and still answers sent', async () => {
		const spy = slack();
		expect(await submit({ message: 'buy now', website: 'spam.test' })).toEqual({ sent: true });
		expect(spy).not.toHaveBeenCalled();
	});

	it('refuses an empty or too-long message and keeps what was typed', async () => {
		const spy = slack();
		const empty = await submit({ name: 'Sam', message: '   ' });
		expect(empty.status).toBe(400);
		expect(empty.data).toMatchObject({ error: 'empty', values: { name: 'Sam' } });
		const long = await submit({ message: 'x'.repeat(2001) });
		expect(long.data.error).toBe('long');
		expect(spy).not.toHaveBeenCalled();
	});

	it('allows 20 messages an hour across everyone', async () => {
		const spy = slack();
		for (let i = 0; i < 20; i++) expect(await submit({ message: `m${i}` })).toEqual({ sent: true });
		const over = await submit({ message: 'one more' });
		expect(over.status).toBe(429);
		expect(over.data).toMatchObject({ error: 'busy', values: { message: 'one more' } });
		expect(spy).toHaveBeenCalledTimes(20);
	});

	it('says it cannot send when Slack fails or answers an error', async () => {
		slack(async () => new Response('no', { status: 500 }));
		expect((await submit({ message: 'hi' })).data.error).toBe('down');
		slack(async () => {
			throw new TypeError('fetch failed');
		});
		const r = await submit({ message: 'hi again' });
		expect(r.status).toBe(503);
		expect(r.data.values.message).toBe('hi again');
	});

	it('says it cannot send when no webhook is set', async () => {
		delete process.env.PLAZA_SLACK_WEBHOOK;
		const spy = slack();
		expect((await submit({ message: 'hi' })).data.error).toBe('down');
		expect(spy).not.toHaveBeenCalled();
	});
});
