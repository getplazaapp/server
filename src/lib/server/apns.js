// Apple Push Notification service over HTTP/2, with a .p8 key and an ES256
// JWT. No dependency: Node's http2 and crypto do the work. Nothing here logs
// a device token or the key.
import { connect } from 'node:http2';
import { createPrivateKey, sign } from 'node:crypto';
import { env } from '$env/dynamic/private';
import { dropToken } from './push.js';

export const enabled = () => Boolean(env.APNS_KEY && env.APNS_KEY_ID && env.APNS_TEAM_ID && env.APNS_TOPIC);

let jwt = { at: 0, value: '' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

function token() {
	const now = Date.now();
	if (jwt.value && now - jwt.at < 50 * 60 * 1000) return jwt.value; // Apple wants 20-60 min
	const head = b64({ alg: 'ES256', kid: env.APNS_KEY_ID });
	const claims = b64({ iss: env.APNS_TEAM_ID, iat: Math.floor(now / 1000) });
	const key = createPrivateKey(env.APNS_KEY.replace(/\\n/g, '\n'));
	const sig = sign('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' });
	jwt = { at: now, value: `${head}.${claims}.${sig.toString('base64url')}` };
	return jwt.value;
}

const host = () =>
	env.APNS_ENV === 'development' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';

function post(device, headers, body) {
	return new Promise((resolve) => {
		const client = connect(host());
		client.on('error', () => resolve({ status: 0, reason: 'connect' }));
		const req = client.request({ ':method': 'POST', ':path': `/3/device/${device}`, ...headers });
		let status = 0;
		let data = '';
		req.on('response', (h) => (status = h[':status']));
		req.on('data', (c) => (data += c));
		req.on('end', () => {
			client.close();
			let reason = '';
			try {
				reason = JSON.parse(data).reason ?? '';
			} catch {
				// an empty body is a success
			}
			resolve({ status, reason });
		});
		req.on('error', () => {
			client.close();
			resolve({ status: 0, reason: 'request' });
		});
		req.end(JSON.stringify(body));
	});
}

async function apple({ device, type, payload }) {
	const widgets = type === 'widgets';
	return post(
		device,
		{
			authorization: `bearer ${token()}`,
			'apns-topic': widgets ? `${env.APNS_TOPIC}.push-type.widgets` : env.APNS_TOPIC,
			'apns-push-type': widgets ? 'widgets' : 'alert',
			'apns-priority': widgets ? '5' : '10',
			'content-type': 'application/json'
		},
		payload
	);
}

// Tests swap Apple out for a recorder.
let transport = apple;
export function setTransport(fn) {
	transport = fn ?? apple;
}
const usingFake = () => transport !== apple;

// Returns 'ok', 'gone' (Apple says the token is dead; it is dropped) or
// 'failed' (worth another try on the next sweep).
export async function send(message) {
	if (!enabled() && !usingFake()) return 'ok';
	const { status, reason } = await transport(message);
	if (status === 410 || reason === 'BadDeviceToken' || reason === 'Unregistered') {
		dropToken(message.device);
		return 'gone';
	}
	if (status === 200) return 'ok';
	console.warn(`plaza: push ${message.type} failed: ${status} ${reason}`);
	return 'failed';
}

export const alert = (device, title, body) =>
	send({ device, type: 'alert', payload: { aps: { alert: { title, body }, sound: 'default' } } });

export const widgets = (device) => send({ device, type: 'widgets', payload: { aps: { 'content-changed': true } } });
