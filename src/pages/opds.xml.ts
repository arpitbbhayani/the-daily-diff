import { getCollection } from 'astro:content';
import type { APIRoute } from 'astro';
import { buildOpdsPage } from '../lib/opds';

// OPDS catalog for e-readers (CrossPoint/Xteink, KOReader, Kobo, etc.). Page 1 of the feed.
export const GET: APIRoute = async ({ site }) => {
	const editions = await getCollection('editions');
	const newestFirst = editions.map((e) => e.data as any).sort((a, b) => b.date.localeCompare(a.date));
	return new Response(buildOpdsPage(newestFirst, 1, site?.origin ?? 'https://tdd.cat'), {
		headers: { 'Content-Type': 'application/atom+xml;profile=opds-catalog;kind=acquisition; charset=utf-8' },
	});
};
