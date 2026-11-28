import { json } from '@sveltejs/kit';
import { metadata } from '$lib/server/oauth.js';

// RFC 8414: how the app and MCP clients find the OAuth endpoints.
export const GET = ({ url }) => json(metadata(url.origin));
