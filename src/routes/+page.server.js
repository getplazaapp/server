import { getBoard } from '$lib/server/board.js';
import { trusted } from '$lib/server/auth.js';

export async function load({ cookies }) {
	if (!trusted(cookies.get('plaza'))) return { locked: true };
	return { board: await getBoard() };
}
