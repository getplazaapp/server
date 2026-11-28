// The list of signed-in phones that the admin MCP shows and edits.
import { db } from './db.js';
import { endGrant } from './oauth.js';

const day = (ms) => new Date(ms).toISOString().slice(0, 10);

export function listPhones() {
	return db()
		.prepare("select id, name, created_at, last_seen from grants where scope = 'board' order by created_at")
		.all()
		.map((g) => ({ id: g.id.slice(0, 8), name: g.name, signed_in: day(g.created_at), last_seen: day(g.last_seen) }));
}

// Removes the phone whose short id or exact name matches. Refuses an
// ambiguous name, so two phones called "iPhone" are never both removed.
export function removePhone(which) {
	const all = db().prepare("select id, name from grants where scope = 'board'").all();
	const hits = all.filter((g) => g.id.slice(0, 8) === which || g.name === which);
	if (hits.length !== 1) return { removed: null, matches: hits.length };
	endGrant(hits[0].id);
	return { removed: hits[0].name, matches: 1 };
}
