import { json, error } from '@sveltejs/kit';
import { resourceMetadata } from '$lib/server/oauth.js';

// RFC 9728: the root describes the board API; /mcp describes the admin MCP.
export function GET({ url, params }) {
	const path = params.path ? `/${params.path}` : '';
	if (path && path !== '/mcp') error(404);
	return json(resourceMetadata(url.origin, path));
}
