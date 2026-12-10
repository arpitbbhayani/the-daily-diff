import {
	collection,
	deleteDoc,
	doc,
	getDocs,
	serverTimestamp,
	setDoc,
	updateDoc,
	type Timestamp,
} from 'firebase/firestore';
import { getFirebaseDb } from './firebase';

export type BookmarkStatus = 'unread' | 'read' | 'archived';

export interface StorySnapshot {
	storyId: string;
	title: string;
	url: string;
	day: string;
	source: string;
	section: string;
	authors: string[];
	domain: string;
	whyRead: string;
	comments: string;
}

export interface BookmarkRecord extends StorySnapshot {
	status: BookmarkStatus;
	createdAtMs: number;
	updatedAtMs: number;
}

export interface MarginNoteRecord {
	storyId: string;
	content: string;
	title: string;
	url: string;
	day: string;
	createdAtMs: number;
	updatedAtMs: number;
}

export function sanitizeStoryId(rawId: string): string {
	return rawId.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
}

function timestampToMs(ts: unknown): number {
	if (!ts) return Date.now();
	if (typeof ts === 'number') return ts;
	if (typeof (ts as Timestamp).toMillis === 'function') {
		return (ts as Timestamp).toMillis();
	}
	return Date.now();
}

// ---------------------------------------------------------------------------
// Bookmarks (Full Lifecycle: unread -> read -> archived -> restore -> remove)
// ---------------------------------------------------------------------------

export async function fetchUserBookmarks(uid: string): Promise<Map<string, BookmarkRecord>> {
	const db = getFirebaseDb();
	const result = new Map<string, BookmarkRecord>();
	if (!db) return result;

	const colRef = collection(db, 'users', uid, 'bookmarks');
	const snap = await getDocs(colRef);

	snap.forEach((docSnap) => {
		const data = docSnap.data();
		const status: BookmarkStatus =
			data.status === 'read' || data.status === 'archived' ? data.status : 'unread';
		result.set(docSnap.id, {
			storyId: docSnap.id,
			title: data.title || 'Untitled Story',
			url: data.url || '',
			day: data.day || '',
			source: data.source || 'hn',
			section: data.section || '',
			authors: Array.isArray(data.authors) ? data.authors : [],
			domain: data.domain || '',
			whyRead: data.whyRead || '',
			comments: data.comments || '',
			status,
			createdAtMs: timestampToMs(data.createdAt),
			updatedAtMs: timestampToMs(data.updatedAt),
		});
	});

	return result;
}

export async function saveBookmark(
	uid: string,
	story: StorySnapshot,
	status: BookmarkStatus = 'unread'
): Promise<BookmarkRecord> {
	const db = getFirebaseDb();
	const id = sanitizeStoryId(story.storyId);
	const now = Date.now();
	const record: BookmarkRecord = {
		...story,
		storyId: id,
		status,
		createdAtMs: now,
		updatedAtMs: now,
	};

	if (!db) return record;

	const ref = doc(db, 'users', uid, 'bookmarks', id);
	await setDoc(
		ref,
		{
			storyId: id,
			title: story.title,
			url: story.url,
			day: story.day,
			source: story.source,
			section: story.section,
			authors: story.authors,
			domain: story.domain,
			whyRead: story.whyRead,
			comments: story.comments,
			status,
			createdAt: serverTimestamp(),
			updatedAt: serverTimestamp(),
		},
		{ merge: true }
	);

	return record;
}

export async function updateBookmarkStatus(
	uid: string,
	storyId: string,
	status: BookmarkStatus
): Promise<void> {
	const db = getFirebaseDb();
	if (!db) return;

	const id = sanitizeStoryId(storyId);
	const ref = doc(db, 'users', uid, 'bookmarks', id);
	await updateDoc(ref, {
		status,
		updatedAt: serverTimestamp(),
	});
}

export async function removeBookmark(uid: string, storyId: string): Promise<void> {
	const db = getFirebaseDb();
	if (!db) return;

	const id = sanitizeStoryId(storyId);
	const ref = doc(db, 'users', uid, 'bookmarks', id);
	await deleteDoc(ref);
}

// ---------------------------------------------------------------------------
// Private Margin Notes (users/{uid}/notes/{storyId})
// ---------------------------------------------------------------------------

export async function fetchUserNotes(uid: string): Promise<Map<string, MarginNoteRecord>> {
	const db = getFirebaseDb();
	const notes = new Map<string, MarginNoteRecord>();
	if (!db) return notes;

	const colRef = collection(db, 'users', uid, 'notes');
	const snap = await getDocs(colRef);

	snap.forEach((docSnap) => {
		const data = docSnap.data();
		if (typeof data.content === 'string' && data.content.trim().length > 0) {
			notes.set(docSnap.id, {
				storyId: docSnap.id,
				content: data.content,
				title: data.title || 'Untitled Story',
				url: data.url || '',
				day: data.day || '',
				createdAtMs: timestampToMs(data.createdAt),
				updatedAtMs: timestampToMs(data.updatedAt),
			});
		}
	});

	return notes;
}

export async function saveMarginNote(
	uid: string,
	story: Pick<StorySnapshot, 'storyId' | 'title' | 'url' | 'day'>,
	content: string
): Promise<MarginNoteRecord | null> {
	const db = getFirebaseDb();
	const id = sanitizeStoryId(story.storyId);
	const trimmed = content.trim();

	if (!trimmed) {
		await deleteMarginNote(uid, id);
		return null;
	}

	const now = Date.now();
	const record: MarginNoteRecord = {
		storyId: id,
		content: trimmed,
		title: story.title,
		url: story.url,
		day: story.day,
		createdAtMs: now,
		updatedAtMs: now,
	};

	if (!db) return record;

	const ref = doc(db, 'users', uid, 'notes', id);
	await setDoc(
		ref,
		{
			storyId: id,
			content: trimmed,
			title: story.title,
			url: story.url,
			day: story.day,
			createdAt: serverTimestamp(),
			updatedAt: serverTimestamp(),
		},
		{ merge: true }
	);

	return record;
}

export async function deleteMarginNote(uid: string, storyId: string): Promise<void> {
	const db = getFirebaseDb();
	if (!db) return;

	const id = sanitizeStoryId(storyId);
	const ref = doc(db, 'users', uid, 'notes', id);
	await deleteDoc(ref);
}

// ---------------------------------------------------------------------------
// Export Helper
// ---------------------------------------------------------------------------

export function exportClippingsToMarkdown(
	bookmarks: BookmarkRecord[],
	notes: Map<string, MarginNoteRecord>
): string {
	const lines: string[] = [
		'# The Daily Diff - Your Desk (Clippings & Margin Notes)',
		'',
		`Exported on ${new Date().toISOString().slice(0, 10)}`,
		'',
	];

	const grouped: Record<BookmarkStatus, BookmarkRecord[]> = {
		unread: [],
		read: [],
		archived: [],
	};

	for (const b of bookmarks) {
		grouped[b.status].push(b);
	}

	const sections: { key: BookmarkStatus; label: string }[] = [
		{ key: 'unread', label: 'Unread' },
		{ key: 'read', label: 'Read' },
		{ key: 'archived', label: 'Archived' },
	];

	for (const sec of sections) {
		const list = grouped[sec.key];
		if (list.length === 0) continue;
		lines.push(`## ${sec.label} (${list.length})`, '');
		for (const item of list) {
			const meta = [item.day, item.domain, item.section].filter(Boolean).join(' · ');
			lines.push(`- **[${item.title}](${item.url})**${meta ? ` (${meta})` : ''}`);
			const note = notes.get(item.storyId);
			if (note?.content) {
				const indented = note.content
					.split('\n')
					.map((l) => `  > ${l}`)
					.join('\n');
				lines.push(indented);
			}
		}
		lines.push('');
	}

	// Include standalone margin notes for unbookmarked stories
	const bookmarkedIds = new Set(bookmarks.map((b) => b.storyId));
	const standaloneNotes = Array.from(notes.values()).filter((n) => !bookmarkedIds.has(n.storyId));
	if (standaloneNotes.length > 0) {
		lines.push(`## Standalone Margin Notes (${standaloneNotes.length})`, '');
		for (const note of standaloneNotes) {
			lines.push(`- **[${note.title}](${note.url})**${note.day ? ` (${note.day})` : ''}`);
			const indented = note.content
				.split('\n')
				.map((l) => `  > ${l}`)
				.join('\n');
			lines.push(indented);
		}
		lines.push('');
	}

	return lines.join('\n');
}
