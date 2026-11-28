import { describe, it, expect } from 'vitest';
import { crossSiteForm } from './csrf.js';

const post = (path, headers) => [
	new Request(`https://plaza.test${path}`, { method: 'POST', headers, body: 'a=b' }),
	new URL(`https://plaza.test${path}`)
];
const form = { 'content-type': 'application/x-www-form-urlencoded' };

describe('cross-site form check', () => {
	it('lets a native client post to the token and revoke endpoints with no Origin', () => {
		expect(crossSiteForm(...post('/oauth/token', form))).toBe(false);
		expect(crossSiteForm(...post('/oauth/revoke', form))).toBe(false);
	});

	it('refuses a cross-site post to the sign-in form', () => {
		expect(crossSiteForm(...post('/oauth/authorize', { ...form, origin: 'https://evil.example' }))).toBe(true);
		expect(crossSiteForm(...post('/oauth/authorize', form))).toBe(true);
	});

	it('lets the sign-in form post from its own page', () => {
		expect(crossSiteForm(...post('/oauth/authorize', { ...form, origin: 'https://plaza.test' }))).toBe(false);
	});

	it('leaves JSON posts alone, as SvelteKit does', () => {
		expect(crossSiteForm(...post('/api/pin', { 'content-type': 'application/json' }))).toBe(false);
	});
});
