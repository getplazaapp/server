// Each phone's push tokens and its four notification choices.
import { db } from './db.js';

export const KINDS = ['goal', 'month', 'low', 'zero'];
const ALL_ON = Object.fromEntries(KINDS.map((k) => [k, true]));

export function getPush(grantId) {
	const row = db().prepare('select * from push where grant_id = ?').get(grantId);
	return {
		alert_token: row?.alert_token ?? null,
		widget_token: row?.widget_token ?? null,
		kinds: { ...ALL_ON, ...(row ? JSON.parse(row.kinds) : {}) }
	};
}

const hex = (t) => typeof t === 'string' && /^[0-9a-f]{32,200}$/i.test(t);

// Merges a partial update. A token of null removes it; an unknown kind is
// ignored. Returns the stored state, or null when the input is bad.
export function savePush(grantId, body) {
	const cur = getPush(grantId);
	const next = { ...cur, kinds: { ...cur.kinds } };
	for (const key of ['alert_token', 'widget_token']) {
		if (!(key in (body ?? {}))) continue;
		if (body[key] !== null && !hex(body[key])) return null;
		next[key] = body[key];
	}
	for (const k of KINDS) {
		if (typeof body?.kinds?.[k] === 'boolean') next.kinds[k] = body.kinds[k];
	}
	// A device token belongs to one sign-in. An old grant that a failed
	// sign-out left behind must not send this phone a second copy.
	const d = db();
	if (next.alert_token) {
		d.prepare('update push set alert_token = null where alert_token = ? and grant_id != ?').run(next.alert_token, grantId);
	}
	if (next.widget_token) {
		d.prepare('update push set widget_token = null where widget_token = ? and grant_id != ?').run(
			next.widget_token,
			grantId
		);
	}
	d
		.prepare(
			`insert into push (grant_id, alert_token, widget_token, kinds) values (?, ?, ?, ?)
			 on conflict(grant_id) do update set alert_token = excluded.alert_token,
			 widget_token = excluded.widget_token, kinds = excluded.kinds`
		)
		.run(grantId, next.alert_token, next.widget_token, JSON.stringify(next.kinds));
	return next;
}

// Every phone that can get pushes, with its grant.
export function allPush() {
	return db()
		.prepare("select p.* from push p join grants g on g.id = p.grant_id where g.scope = 'board'")
		.all()
		.map((r) => ({ ...r, kinds: { ...ALL_ON, ...JSON.parse(r.kinds) } }));
}

export function dropToken(token) {
	const d = db();
	d.prepare('update push set alert_token = null where alert_token = ?').run(token);
	d.prepare('update push set widget_token = null where widget_token = ?').run(token);
}
