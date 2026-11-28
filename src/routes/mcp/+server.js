import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { bearer, unauthorized } from '$lib/server/oauth.js';
import { listPhones, removePhone } from '$lib/server/phones.js';

// The admin MCP endpoint. Only a token with the `admin` scope gets in;
// a phone's `board` token never does. Stateless: one server per request.
function server() {
	const s = new McpServer({ name: 'plaza-admin', version: '1.0.0' });
	s.registerTool(
		'list_phones',
		{ description: 'List the phones signed in to Plaza, with name, sign-in date and last-seen date.' },
		async () => ({ content: [{ type: 'text', text: JSON.stringify(listPhones(), null, 2) }] })
	);
	s.registerTool(
		'remove_phone',
		{
			description: 'Sign out one phone. Give its short id or its exact name from list_phones.',
			inputSchema: { phone: z.string().min(1) }
		},
		async ({ phone }) => {
			const r = removePhone(phone);
			const text = r.removed
				? `Signed out "${r.removed}".`
				: r.matches
					? `${r.matches} phones match "${phone}". Use the short id.`
					: `No phone matches "${phone}".`;
			return { content: [{ type: 'text', text }], isError: !r.removed };
		}
	);
	return s;
}

async function handle({ request, url }) {
	if (!bearer(request, 'admin')) return unauthorized(url.origin, '/mcp');
	const transport = new WebStandardStreamableHTTPServerTransport({
		sessionIdGenerator: undefined,
		enableJsonResponse: true
	});
	await server().connect(transport);
	return transport.handleRequest(request);
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
