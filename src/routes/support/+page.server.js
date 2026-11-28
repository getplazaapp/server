import { fail } from '@sveltejs/kit';
import { LIMITS, sendContact } from '$lib/server/contact.js';

const field = (form, key) => String(form.get(key) ?? '').trim();

export const actions = {
	default: async ({ request }) => {
		const form = await request.formData();
		// The honeypot: hidden from people, filled in by bots. Answer as if
		// the message went out, so a bot learns nothing.
		if (field(form, 'website')) return { sent: true };

		const values = { name: field(form, 'name'), reply: field(form, 'reply'), message: field(form, 'message') };
		if (!values.message) return fail(400, { error: 'empty', values });
		if (Object.entries(LIMITS).some(([k, max]) => values[k].length > max)) {
			return fail(400, { error: 'long', values });
		}

		const result = await sendContact(values);
		if (result === 'sent') return { sent: true };
		return fail(result === 'busy' ? 429 : 503, { error: result === 'busy' ? 'busy' : 'down', values });
	}
};
