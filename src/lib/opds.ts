import { SITE_METADATA } from '../config';
import { editionLabel, type EpubEdition } from './epub';

/**
 * OPDS 1.2 acquisition feed listing EPUB editions, newest first.
 *
 * Paginated (rel="next"/"previous") so that low-memory readers such as
 * CrossPoint on the Xteink X3/X4 only parse a small page at a time.
 */

export const OPDS_PAGE_SIZE = 20;
const ACQ_TYPE = 'application/atom+xml;profile=opds-catalog;kind=acquisition';

function esc(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function opdsPagePath(page: number): string {
	return page <= 1 ? '/opds.xml' : `/opds/${page}.xml`;
}

export function opdsPageCount(total: number): number {
	return Math.max(1, Math.ceil(total / OPDS_PAGE_SIZE));
}

export function buildOpdsPage(editionsNewestFirst: EpubEdition[], page: number, site: string): string {
	const base = site.replace(/\/$/, '');
	const pages = opdsPageCount(editionsNewestFirst.length);
	const slice = editionsNewestFirst.slice((page - 1) * OPDS_PAGE_SIZE, page * OPDS_PAGE_SIZE);
	const updated = `${editionsNewestFirst[0]?.date ?? '1970-01-01'}T00:00:00Z`;

	const links = [
		`<link rel="self" href="${base}${opdsPagePath(page)}" type="${ACQ_TYPE}"/>`,
		`<link rel="start" href="${base}/opds.xml" type="${ACQ_TYPE}"/>`,
		`<link rel="alternate" href="${base}/" type="text/html"/>`,
		page > 1 ? `<link rel="previous" href="${base}${opdsPagePath(page - 1)}" type="${ACQ_TYPE}"/>` : '',
		page < pages ? `<link rel="next" href="${base}${opdsPagePath(page + 1)}" type="${ACQ_TYPE}"/>` : '',
	].filter(Boolean);

	const entries = slice.map((edition) => {
		const day = edition.date;
		const featured = edition.stories
			.slice(0, 3)
			.map((s) => s.title)
			.join(' · ');
		const summary = `${edition.stories.length} stories.${featured ? ` Featured: ${featured}` : ''}`;
		return `<entry>
<title>${esc(`${SITE_METADATA.name} — ${editionLabel(day)}`)}</title>
<id>urn:tdd-cat:edition:${day}</id>
<updated>${day}T00:00:00Z</updated>
<author><name>${esc(SITE_METADATA.curator)}</name><uri>${esc(SITE_METADATA.curatorUrl)}</uri></author>
<dc:language>en</dc:language>
<dc:issued>${day}</dc:issued>
<summary type="text">${esc(summary)}</summary>
<link rel="http://opds-spec.org/acquisition" href="${base}/${day}.epub" type="application/epub+zip"/>
<link rel="alternate" href="${base}/${day}/" type="text/html"/>
</entry>`;
	});

	return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/" xmlns:opds="http://opds-spec.org/2010/catalog">
<id>urn:tdd-cat:opds${page > 1 ? `:page:${page}` : ''}</id>
<title>${esc(SITE_METADATA.name)}</title>
<subtitle>${esc(SITE_METADATA.description)}</subtitle>
<updated>${updated}</updated>
<author><name>${esc(SITE_METADATA.curator)}</name><uri>${esc(SITE_METADATA.curatorUrl)}</uri></author>
${links.join('\n')}
${entries.join('\n')}
</feed>
`;
}
