import { getCollection } from 'astro:content';
import type { APIRoute } from 'astro';
import { buildOpdsPage, opdsPageCount } from '../../lib/opds';

// Older pages of the OPDS catalog (/opds/2.xml, /opds/3.xml, ...). Page 1 lives at /opds.xml.
export async function getStaticPaths() {
	const editions = await getCollection('editions');
	const pages = opdsPageCount(editions.length);
	return Array.from({ length: Math.max(0, pages - 1) }, (_, i) => ({ params: { page: String(i + 2) } }));
}

export const GET: APIRoute = async ({ params, site }) => {
	const editions = await getCollection('editions');
	const newestFirst = editions.map((e) => e.data as any).sort((a, b) => b.date.localeCompare(a.date));
	return new Response(buildOpdsPage(newestFirst, Number(params.page), site?.origin ?? 'https://tdd.cat'), {
		headers: { 'Content-Type': 'application/atom+xml;profile=opds-catalog;kind=acquisition; charset=utf-8' },
	});
};
