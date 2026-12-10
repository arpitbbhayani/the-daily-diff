import { getCollection } from 'astro:content';
import type { APIRoute } from 'astro';
import { buildEditionEpub } from '../lib/epub';

// Stable URL for the newest edition, e.g. for Send-to-Kindle or scripts.
export const GET: APIRoute = async ({ site }) => {
	const editions = await getCollection('editions');
	const latest = [...editions].sort((a, b) => b.data.date.localeCompare(a.data.date))[0];
	const body = buildEditionEpub(latest.data as any, site?.origin ?? 'https://tdd.cat');
	return new Response(body, {
		headers: { 'Content-Type': 'application/epub+zip' },
	});
};
