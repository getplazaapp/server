// The cross-site form check that SvelteKit would do, minus the OAuth
// endpoints that native and MCP clients call without an Origin header.
// Those two need no cookie and no session, so a cross-site post gains
// nothing there; every other form post must come from this site.
const OPEN = new Set(['/oauth/token', '/oauth/revoke']);
const FORM = /^(application\/x-www-form-urlencoded|multipart\/form-data|text\/plain)/i;

export function crossSiteForm(request, url) {
	if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) return false;
	if (OPEN.has(url.pathname)) return false;
	if (!FORM.test(request.headers.get('content-type') ?? '')) return false;
	return request.headers.get('origin') !== url.origin;
}
