import { subscribe, getBoard } from './board.js';

// One SSE stream per open board. The sweeper broadcasts changed boards;
// a comment heartbeat every 25s keeps traefik from reaping idle streams.
// With `first`, the stream opens with the current board, so a client that
// reconnects after time offline catches up at once.
//
// `alive()` runs before every board and every heartbeat. When it says no
// (the phone signed out, an admin removed it, its token ran out), the
// stream closes, so a board never reaches a phone that lost its access.
export const BEAT = 25 * 1000;

export function boardStream({ first = false, alive = () => true, beat = BEAT } = {}) {
	let cleanup;
	const stream = new ReadableStream({
		async start(controller) {
			const enc = new TextEncoder();
			let closed = false;
			const close = () => {
				if (closed) return;
				closed = true;
				cleanup?.();
				try {
					controller.close();
				} catch {
					// already closed by the client
				}
			};
			const write = (text) => {
				if (closed) return;
				if (!alive()) return close();
				try {
					controller.enqueue(enc.encode(text));
				} catch {
					close();
				}
			};
			const send = (board) => write(`data: ${JSON.stringify(board)}\n\n`);
			const unsub = subscribe(send);
			const timer = setInterval(() => write(':beat\n\n'), beat);
			cleanup = () => {
				unsub();
				clearInterval(timer);
			};
			if (first) {
				try {
					send(await getBoard());
				} catch {
					// YNAB is down and nothing is cached: the next sweep will send one.
				}
			}
		},
		cancel() {
			cleanup?.();
		}
	});

	return new Response(stream, {
		headers: {
			'Content-Type': 'text/event-stream',
			'Cache-Control': 'no-cache',
			Connection: 'keep-alive',
			'X-Accel-Buffering': 'no'
		}
	});
}
