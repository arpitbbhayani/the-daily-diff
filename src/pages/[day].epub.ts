import { getCollection } from 'astro:content';
import type { APIRoute } from 'astro';
import { buildEditionEpub } from '../lib/epub';

export async function getStaticPaths() {
	const editions = await getCollection('editions');
	return editions.map((edition) => ({
		params: { day: edition.data.date },
		props: { edition: edition.data },
	}));
}

export const GET: APIRoute = async ({ props, site }) => {
	const { edition } = props as { edition: any };
	const body = buildEditionEpub(edition, site?.origin ?? 'https://tdd.cat');
	return new Response(body, {
		headers: { 'Content-Type': 'application/epub+zip' },
	});
};
