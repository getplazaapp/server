import adapter from '@sveltejs/adapter-node';

export default {
	kit: {
		adapter: adapter(),
		// SvelteKit's own origin check refuses every form POST without a
		// matching Origin header. Native apps and MCP clients send none to
		// the OAuth token and revoke endpoints, so hooks.server.js does the
		// same check with those two endpoints left out.
		csrf: { checkOrigin: false }
	}
};
