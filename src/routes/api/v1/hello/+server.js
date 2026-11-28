import { json } from '@sveltejs/kit';

// The app calls this first, to tell a Plaza server from any other site.
// It needs no sign-in and says nothing about the family.
export const GET = () => json({ plaza: true, api: 1 });
