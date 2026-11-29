import { SITE_METADATA } from '../config';
import { getStorySource, type StorySection } from './storyClassification';
import { createZip, type ZipEntry } from './zip';

/**
 * Builds an EPUB (EPUB 3, with an EPUB 2 NCX for older readers) for one edition.
 *
 * The output is deliberately plain: small XHTML files, one per story, and minimal
 * CSS, so it renders well on low-memory e-ink readers (Xteink/CrossPoint, Kobo,
 * KOReader, Kindle via Send-to-Kindle) that apply their own fonts and margins.
 */

export interface EpubStory {
	title: string;
	url: string;
	source?: string;
	hn_id?: string;
	authors?: string[];
	why_read?: string;
	social_post?: string;
	comments?: string;
}

export interface EpubEdition {
	date: string;
	stories: EpubStory[];
}

const SECTION_ORDER: StorySection[] = ['hn', 'news', 'github'];
const SECTION_LABELS: Record<StorySection, string> = {
	hn: 'Hacker News',
	news: 'News',
	github: 'GitHub',
};

export function editionLabel(day: string): string {
	return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
		weekday: 'long',
		year: 'numeric',
		month: 'long',
		day: 'numeric',
		timeZone: 'UTC',
	});
}

// Strip characters that are not allowed in XML 1.0, then escape markup.
function esc(value: string | undefined): string {
	return (value ?? '')
		.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function xhtmlPage(title: string, body: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">
<head>
<meta charset="UTF-8"/>
<title>${esc(title)}</title>
<link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
${body}
</body>
</html>
`;
}

const STYLE = `body { margin: 0 4%; line-height: 1.4; }
h1, h2 { line-height: 1.2; page-break-after: avoid; }
h1 { font-size: 1.6em; margin: 1.5em 0 0.2em; text-align: center; }
h2 { font-size: 1.25em; margin: 0.6em 0 0.3em; }
p { margin: 0 0 0.8em; }
.center { text-align: center; }
.meta { font-size: 0.85em; margin-bottom: 0.6em; }
.why { font-style: italic; }
.links { font-size: 0.8em; word-wrap: break-word; overflow-wrap: break-word; }
ol.contents { padding-left: 1.4em; }
ol.contents li { margin-bottom: 0.3em; }
`;

function commentsUrl(story: EpubStory): string | undefined {
	return story.comments || (story.hn_id ? `https://news.ycombinator.com/item?id=${story.hn_id}` : undefined);
}

function storyBody(story: EpubStory, sectionLabel: string): string {
	const meta = [sectionLabel, story.authors && story.authors.length > 0 ? `By ${story.authors.join(', ')}` : '']
		.filter(Boolean)
		.join(' · ');
	const paragraphs = (story.social_post ?? '')
		.split(/\n\s*\n/)
		.map((p) => p.trim())
		.filter(Boolean)
		.map((p) => `<p>${esc(p).replace(/\n/g, '<br/>')}</p>`)
		.join('\n');
	const comments = commentsUrl(story);

	return [
		`<h2>${esc(story.title)}</h2>`,
		meta ? `<p class="meta">${esc(meta)}</p>` : '',
		story.why_read ? `<p class="why">${esc(story.why_read)}</p>` : '',
		paragraphs,
		`<p class="links">Read: <a href="${esc(story.url)}">${esc(story.url)}</a>${
			comments ? `<br/>Discussion: <a href="${esc(comments)}">${esc(comments)}</a>` : ''
		}</p>`,
	]
		.filter(Boolean)
		.join('\n');
}

export function buildEditionEpub(edition: EpubEdition, siteUrl = 'https://tdd.cat'): Uint8Array {
	const day = edition.date;
	const label = editionLabel(day);
	const bookTitle = `${SITE_METADATA.name} — ${label}`;
	const identifier = `urn:tdd-cat:edition:${day}`;
	const modified = `${day}T00:00:00Z`;

	// Group stories by section in the same tab order as the site, keeping ranked order within each.
	const sections = SECTION_ORDER.map((key) => ({
		key,
		label: SECTION_LABELS[key],
		stories: edition.stories.filter((s) => getStorySource(s) === key),
	})).filter((s) => s.stories.length > 0);

	const chapters: { id: string; href: string; title: string; section: string }[] = [];
	const files: ZipEntry[] = [];
	let n = 0;
	for (const section of sections) {
		for (const story of section.stories) {
			n += 1;
			const id = `s${String(n).padStart(3, '0')}`;
			const href = `${id}.xhtml`;
			chapters.push({ id, href, title: story.title, section: section.label });
			files.push({ name: `OEBPS/${href}`, data: xhtmlPage(story.title, storyBody(story, section.label)) });
		}
	}

	const contentsList = sections
		.map((section) => {
			const items = chapters
				.filter((c) => c.section === section.label)
				.map((c) => `<li><a href="${c.href}">${esc(c.title)}</a></li>`)
				.join('\n');
			return `<h2>${esc(section.label)}</h2>\n<ol class="contents">\n${items}\n</ol>`;
		})
		.join('\n');

	const titlePage = xhtmlPage(
		bookTitle,
		`<h1>${esc(SITE_METADATA.name)}</h1>
<p class="center">${esc(label)}</p>
<p class="center meta">${esc(SITE_METADATA.tagline)}</p>
<p class="center meta">${edition.stories.length} stories · <a href="${esc(`${siteUrl}/${day}/`)}">${esc(`${siteUrl.replace(/^https?:\/\//, '')}/${day}`)}</a></p>
${contentsList}`
	);

	const navItems = sections
		.map((section) => {
			const first = chapters.find((c) => c.section === section.label)!;
			const items = chapters
				.filter((c) => c.section === section.label)
				.map((c) => `<li><a href="${c.href}">${esc(c.title)}</a></li>`)
				.join('\n');
			return `<li><a href="${first.href}">${esc(section.label)}</a>\n<ol>\n${items}\n</ol>\n</li>`;
		})
		.join('\n');

	const nav = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">
<head><meta charset="UTF-8"/><title>Contents</title></head>
<body>
<nav epub:type="toc" id="toc">
<h1>Contents</h1>
<ol>
<li><a href="title.xhtml">${esc(label)}</a></li>
${navItems}
</ol>
</nav>
</body>
</html>
`;

	let playOrder = 1;
	const ncxPoints = [
		`<navPoint id="np-title" playOrder="${playOrder++}"><navLabel><text>${esc(label)}</text></navLabel><content src="title.xhtml"/></navPoint>`,
		...sections.map((section, i) => {
			const sectionChapters = chapters.filter((c) => c.section === section.label);
			// The section point targets its first story, so it shares that story's playOrder (NCX rule).
			const sectionOrder = playOrder;
			const children = sectionChapters
				.map(
					(c) =>
						`<navPoint id="np-${c.id}" playOrder="${playOrder++}"><navLabel><text>${esc(c.title)}</text></navLabel><content src="${c.href}"/></navPoint>`
				)
				.join('\n');
			return `<navPoint id="np-sec${i + 1}" playOrder="${sectionOrder}"><navLabel><text>${esc(section.label)}</text></navLabel><content src="${sectionChapters[0].href}"/>\n${children}\n</navPoint>`;
		}),
	].join('\n');

	const ncx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="en">
<head>
<meta name="dtb:uid" content="${identifier}"/>
<meta name="dtb:depth" content="2"/>
<meta name="dtb:totalPageCount" content="0"/>
<meta name="dtb:maxPageNumber" content="0"/>
</head>
<docTitle><text>${esc(bookTitle)}</text></docTitle>
<navMap>
${ncxPoints}
</navMap>
</ncx>
`;

	const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="en">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">${identifier}</dc:identifier>
<dc:title>${esc(bookTitle)}</dc:title>
<dc:creator>${esc(SITE_METADATA.curator)}</dc:creator>
<dc:publisher>${esc(SITE_METADATA.name)}</dc:publisher>
<dc:language>en</dc:language>
<dc:date>${day}</dc:date>
<dc:description>${esc(SITE_METADATA.description)}</dc:description>
<dc:source>${esc(`${siteUrl}/${day}/`)}</dc:source>
<meta property="dcterms:modified">${modified}</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
<item id="css" href="style.css" media-type="text/css"/>
<item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>
${chapters.map((c) => `<item id="${c.id}" href="${c.href}" media-type="application/xhtml+xml"/>`).join('\n')}
</manifest>
<spine toc="ncx">
<itemref idref="title"/>
${chapters.map((c) => `<itemref idref="${c.id}"/>`).join('\n')}
</spine>
</package>
`;

	const container = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles>
<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
</rootfiles>
</container>
`;

	return createZip(
		[
			{ name: 'mimetype', data: 'application/epub+zip', store: true },
			{ name: 'META-INF/container.xml', data: container },
			{ name: 'OEBPS/content.opf', data: opf },
			{ name: 'OEBPS/nav.xhtml', data: nav },
			{ name: 'OEBPS/toc.ncx', data: ncx },
			{ name: 'OEBPS/style.css', data: STYLE },
			{ name: 'OEBPS/title.xhtml', data: titlePage },
			...files,
		],
		new Date(modified)
	);
}
