import type { User } from 'firebase/auth';
import { initAuth, signInWithGoogle, subscribeAuth } from './auth';
import { isFirebaseConfigured } from './firebase';
import {
	deleteMarginNote,
	exportClippingsToMarkdown,
	fetchUserBookmarks,
	fetchUserNotes,
	removeBookmark,
	saveBookmark,
	saveMarginNote,
	updateBookmarkStatus,
	type BookmarkRecord,
	type BookmarkStatus,
	type MarginNoteRecord,
} from './userStore';

type TabKey = 'unread' | 'read' | 'archived' | 'notes' | 'all';

let toastTimer: number | null = null;

function showToast(message: string) {
	const toast = document.getElementById('tdd-toast');
	if (!toast) return;
	toast.textContent = message;
	toast.hidden = false;
	toast.classList.add('is-visible');
	if (toastTimer) window.clearTimeout(toastTimer);
	toastTimer = window.setTimeout(() => {
		toast.classList.remove('is-visible');
		window.setTimeout(() => {
			toast.hidden = true;
		}, 200);
	}, 2600);
}

function escapeHtml(text: string): string {
	const div = document.createElement('div');
	div.textContent = text;
	return div.innerHTML;
}

export function initSavedPage() {
	const loadingEl = document.getElementById('saved-loading');
	const signedOutEl = document.getElementById('saved-signed-out');
	const filterBarEl = document.getElementById('saved-filter-bar');
	const workspaceEl = document.getElementById('saved-workspace');
	const signInBtn = document.getElementById('saved-google-signin') as HTMLButtonElement | null;
	const listEl = document.getElementById('saved-list');
	const emptyEl = document.getElementById('saved-empty');
	const emptyTextEl = document.getElementById('saved-empty-text');
	const searchInput = document.getElementById('saved-search') as HTMLInputElement | null;
	const exportBtn = document.getElementById('saved-export-md') as HTMLButtonElement | null;
	const tabButtons = Array.from(
		document.querySelectorAll<HTMLButtonElement>('#saved-filter-bar [data-tab]')
	);

	// Shared MarginNoteDrawer elements
	const backdrop = document.getElementById('margin-note-backdrop');
	const drawerTitle = document.getElementById('margin-drawer-title');
	const drawerLink = document.getElementById('margin-drawer-story-link') as HTMLAnchorElement | null;
	const drawerMeta = document.getElementById('margin-drawer-story-meta');
	const drawerTextarea = document.getElementById('margin-drawer-textarea') as HTMLTextAreaElement | null;
	const drawerStatus = document.getElementById('margin-drawer-status');
	const drawerClose = document.getElementById('margin-drawer-close');
	const drawerCancel = document.getElementById('margin-drawer-cancel');
	const drawerSave = document.getElementById('margin-drawer-save') as HTMLButtonElement | null;
	const drawerDelete = document.getElementById('margin-drawer-delete') as HTMLButtonElement | null;

	let currentUser: User | null = null;
	let bookmarks = new Map<string, BookmarkRecord>();
	let notes = new Map<string, MarginNoteRecord>();
	let activeTab: TabKey = 'unread';
	let searchQuery = '';
	let activeDrawerStoryId: string | null = null;

	function emitUnreadCount() {
		let unread = 0;
		bookmarks.forEach((b) => {
			if (b.status === 'unread') unread++;
		});
		window.dispatchEvent(new CustomEvent('tdd-unread-count-changed', { detail: unread }));
	}

	function updateTabCounts() {
		let unread = 0;
		let read = 0;
		let archived = 0;
		bookmarks.forEach((b) => {
			if (b.status === 'unread') unread++;
			else if (b.status === 'read') read++;
			else if (b.status === 'archived') archived++;
		});

		const counts: Record<TabKey, number> = {
			unread,
			read,
			archived,
			notes: notes.size,
			all: bookmarks.size,
		};

		(Object.keys(counts) as TabKey[]).forEach((key) => {
			const el = document.querySelector<HTMLElement>(`[data-count="${key}"]`);
			if (el) el.textContent = String(counts[key]);
		});
	}

	interface DisplayItem {
		storyId: string;
		bookmark: BookmarkRecord | null;
		note: MarginNoteRecord | null;
		title: string;
		url: string;
		day: string;
		domain: string;
		source: string;
		section: string;
		authors: string[];
		whyRead: string;
		comments: string;
		updatedAtMs: number;
	}

	function getFilteredItems(): DisplayItem[] {
		const items: DisplayItem[] = [];

		if (activeTab === 'notes') {
			notes.forEach((note, storyId) => {
				const bm = bookmarks.get(storyId) || null;
				items.push({
					storyId,
					bookmark: bm,
					note,
					title: bm?.title || note.title,
					url: bm?.url || note.url,
					day: bm?.day || note.day,
					domain: bm?.domain || '',
					source: bm?.source || '',
					section: bm?.section || '',
					authors: bm?.authors || [],
					whyRead: bm?.whyRead || '',
					comments: bm?.comments || '',
					updatedAtMs: note.updatedAtMs,
				});
			});
		} else {
			bookmarks.forEach((bm, storyId) => {
				if (activeTab !== 'all' && bm.status !== activeTab) return;
				const note = notes.get(storyId) || null;
				items.push({
					storyId,
					bookmark: bm,
					note,
					title: bm.title,
					url: bm.url,
					day: bm.day,
					domain: bm.domain,
					source: bm.source,
					section: bm.section,
					authors: bm.authors,
					whyRead: bm.whyRead || '',
					comments: bm.comments,
					updatedAtMs: bm.updatedAtMs,
				});
			});
		}

		const q = searchQuery.trim().toLowerCase();
		const filtered = q
			? items.filter((item) => {
					const hay = [
						item.title,
						item.domain,
						item.section,
						item.day,
						item.note?.content || '',
					]
						.join(' ')
						.toLowerCase();
					return hay.includes(q);
				})
			: items;

		filtered.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
		return filtered;
	}

	function openNoteDrawer(storyId: string) {
		const bm = bookmarks.get(storyId);
		const existing = notes.get(storyId);
		if (!bm && !existing) return;

		activeDrawerStoryId = storyId;
		const title = bm?.title || existing?.title || 'Untitled Story';
		const url = bm?.url || existing?.url || '#';
		const day = bm?.day || existing?.day || '';
		const domain = bm?.domain || '';

		if (drawerTitle) drawerTitle.textContent = title;
		if (drawerLink) drawerLink.href = url;
		if (drawerMeta) drawerMeta.textContent = [domain, day].filter(Boolean).join(' · ');
		if (drawerTextarea) drawerTextarea.value = existing?.content || '';
		if (drawerStatus) drawerStatus.textContent = '';
		if (drawerDelete) drawerDelete.hidden = !existing;

		if (backdrop) {
			backdrop.classList.add('is-open');
			backdrop.setAttribute('aria-hidden', 'false');
			document.body.classList.add('modal-open');
		}

		window.setTimeout(() => drawerTextarea?.focus(), 60);
	}

	function closeNoteDrawer() {
		activeDrawerStoryId = null;
		if (backdrop) {
			backdrop.classList.remove('is-open');
			backdrop.setAttribute('aria-hidden', 'true');
			document.body.classList.remove('modal-open');
		}
	}

	async function handleSaveNote() {
		if (!activeDrawerStoryId || !currentUser || !drawerTextarea) return;
		const bm = bookmarks.get(activeDrawerStoryId);
		const existing = notes.get(activeDrawerStoryId);
		const meta = {
			storyId: activeDrawerStoryId,
			title: bm?.title || existing?.title || 'Untitled Story',
			url: bm?.url || existing?.url || '',
			day: bm?.day || existing?.day || '',
		};

		const content = drawerTextarea.value.trim();
		if (drawerSave) drawerSave.disabled = true;
		if (drawerStatus) drawerStatus.textContent = 'Saving...';

		try {
			const saved = await saveMarginNote(currentUser.uid, meta, content);
			if (saved) {
				notes.set(activeDrawerStoryId, saved);
				showToast('Private note saved');
			} else {
				notes.delete(activeDrawerStoryId);
				showToast('Private note cleared');
			}
			renderList();
			closeNoteDrawer();
		} catch (err) {
			console.error('Save margin note failed:', err);
			if (drawerStatus) drawerStatus.textContent = 'Failed to save.';
		} finally {
			if (drawerSave) drawerSave.disabled = false;
		}
	}

	async function handleDeleteNote() {
		if (!activeDrawerStoryId || !currentUser) return;
		if (drawerDelete) drawerDelete.disabled = true;

		try {
			await deleteMarginNote(currentUser.uid, activeDrawerStoryId);
			notes.delete(activeDrawerStoryId);
			renderList();
			showToast('Private note deleted');
			closeNoteDrawer();
		} catch (err) {
			console.error('Delete margin note failed:', err);
			if (drawerStatus) drawerStatus.textContent = 'Failed to delete.';
		} finally {
			if (drawerDelete) drawerDelete.disabled = false;
		}
	}

	function renderList() {
		updateTabCounts();
		emitUnreadCount();

		if (!listEl || !emptyEl || !emptyTextEl) return;

		const items = getFilteredItems();

		if (items.length === 0) {
			listEl.innerHTML = '';
			emptyEl.hidden = false;
			if (searchQuery.trim()) {
				emptyTextEl.textContent = `No clippings match "${searchQuery.trim()}".`;
			} else if (activeTab === 'unread') {
				emptyTextEl.textContent = 'Your unread queue is clear. Bookmark stories from any edition to read later.';
			} else if (activeTab === 'read') {
				emptyTextEl.textContent = 'No stories marked as read yet.';
			} else if (activeTab === 'archived') {
				emptyTextEl.textContent = 'Your archive is empty.';
			} else if (activeTab === 'notes') {
				emptyTextEl.textContent = 'You have not written any private margin notes yet.';
			} else {
				emptyTextEl.textContent = 'No saved clippings yet.';
			}
			return;
		}

		emptyEl.hidden = true;
		listEl.setAttribute('data-cols', items.length === 1 ? '1' : '2');

		listEl.innerHTML = items
			.map((item) => {
				const status = item.bookmark?.status;
				const kickerTags = [
					item.source ? item.source.toUpperCase() : '',
					item.section || '',
				].filter(Boolean);

				const badgeClass =
					status === 'unread'
						? 'story-badge story-badge--news'
						: 'story-badge story-badge--muted';
				const badgeText = status ? status : 'note only';

				const dayLink = item.day
					? `<a class="saved-day-link" href="/${escapeHtml(item.day)}/">Edition ${escapeHtml(item.day)}</a>`
					: '';

				const bylineParts = [
					item.domain ? `<span class="story-domain">${escapeHtml(item.domain)}</span>` : '',
					item.authors.length > 0
						? `<span class="story-author">${escapeHtml(item.authors[0])}${item.authors.length > 1 ? ' et al.' : ''}</span>`
						: '',
					item.comments
						? `<a class="story-source-link" href="${escapeHtml(item.comments)}" target="_blank" rel="noopener noreferrer">Discuss</a>`
						: '',
				].filter(Boolean);

				// Lifecycle actions right in the byline (reusing .story-source-link aesthetic)
				const lifecycleLinks: string[] = [];
				if (status === 'unread') {
					lifecycleLinks.push(
						`<button type="button" class="saved-inline-op saved-inline-op--accent" data-op="mark-read" data-id="${escapeHtml(item.storyId)}">Mark read</button>`
					);
					lifecycleLinks.push(
						`<button type="button" class="saved-inline-op" data-op="archive" data-id="${escapeHtml(item.storyId)}">Archive</button>`
					);
				} else if (status === 'read') {
					lifecycleLinks.push(
						`<button type="button" class="saved-inline-op" data-op="mark-unread" data-id="${escapeHtml(item.storyId)}">Mark unread</button>`
					);
					lifecycleLinks.push(
						`<button type="button" class="saved-inline-op" data-op="archive" data-id="${escapeHtml(item.storyId)}">Archive</button>`
					);
				} else if (status === 'archived') {
					lifecycleLinks.push(
						`<button type="button" class="saved-inline-op saved-inline-op--accent" data-op="restore" data-id="${escapeHtml(item.storyId)}">Restore</button>`
					);
				} else {
					lifecycleLinks.push(
						`<button type="button" class="saved-inline-op saved-inline-op--accent" data-op="clip" data-id="${escapeHtml(item.storyId)}">Bookmark</button>`
					);
				}

				if (status) {
					lifecycleLinks.push(
						`<button type="button" class="saved-inline-op saved-inline-op--danger" data-op="remove" data-id="${escapeHtml(item.storyId)}">Remove</button>`
					);
				}

				const notePreview = item.note
					? `
						<button type="button" class="story-margin-preview story-margin-preview--full" data-op="edit-note" data-id="${escapeHtml(item.storyId)}" title="Private note (only visible to you). Click to edit.">
							<span class="story-margin-preview-label">Private note:</span>
							<span class="story-margin-preview-text">${escapeHtml(item.note.content)}</span>
						</button>
					`
					: '';

				return `
					<article class="story is-brief saved-story" data-story-id="${escapeHtml(item.storyId)}">
						<div class="story-kicker saved-story-kicker">
							<span class="saved-kicker-left">
								<span class="${badgeClass}">${escapeHtml(badgeText)}</span>
								${kickerTags.length > 0 ? `<span class="story-kicker-type">${escapeHtml(kickerTags.join(' · '))}</span>` : ''}
							</span>
							${dayLink}
						</div>
						<h2 class="story-headline">
							<a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.title)}</a>
						</h2>
						${item.whyRead ? `<p class="story-why">${escapeHtml(item.whyRead)}</p>` : ''}
						<div class="story-byline">
							${bylineParts.join('<span class="story-source-sep">&middot;</span>')}
							${bylineParts.length > 0 ? '<span class="story-source-sep">&middot;</span>' : ''}
							${lifecycleLinks.join('<span class="story-source-sep">&middot;</span>')}
							<span class="story-reader-tools">
								<button
									type="button"
									class="story-tool-btn story-tool-btn--note ${item.note ? 'is-active' : ''}"
									data-op="edit-note"
									data-id="${escapeHtml(item.storyId)}"
									aria-label="${item.note ? 'Edit private note' : 'Add private note'}"
									title="${item.note ? 'Edit your private note (only visible to you)' : 'Add a private note (only visible to you)'}"
								>
									<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
								</button>
							</span>
						</div>
						${notePreview}
					</article>
				`;
			})
			.join('');
	}

	async function setStatus(storyId: string, status: BookmarkStatus, label: string) {
		if (!currentUser) return;
		const existing = bookmarks.get(storyId);
		if (!existing) return;

		const prevStatus = existing.status;
		existing.status = status;
		existing.updatedAtMs = Date.now();
		renderList();

		try {
			await updateBookmarkStatus(currentUser.uid, storyId, status);
			showToast(label);
		} catch (err) {
			console.error('Status update failed:', err);
			existing.status = prevStatus;
			renderList();
			showToast('Could not update status.');
		}
	}

	// Event delegation for story actions
	listEl?.addEventListener('click', async (e) => {
		const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-op]');
		if (!btn || !currentUser) return;

		const op = btn.getAttribute('data-op');
		const storyId = btn.getAttribute('data-id') || '';
		if (!storyId) return;

		if (op === 'mark-read') {
			await setStatus(storyId, 'read', 'Marked as Read');
		} else if (op === 'mark-unread') {
			await setStatus(storyId, 'unread', 'Moved to Unread');
		} else if (op === 'archive') {
			await setStatus(storyId, 'archived', 'Archived clipping');
		} else if (op === 'restore') {
			await setStatus(storyId, 'unread', 'Restored to Unread');
		} else if (op === 'remove') {
			const existing = bookmarks.get(storyId);
			if (!existing) return;
			bookmarks.delete(storyId);
			renderList();
			try {
				await removeBookmark(currentUser.uid, storyId);
				showToast('Bookmark removed');
			} catch {
				bookmarks.set(storyId, existing);
				renderList();
				showToast('Could not remove bookmark.');
			}
		} else if (op === 'clip') {
			const note = notes.get(storyId);
			if (!note) return;
			const saved = await saveBookmark(
				currentUser.uid,
				{
					storyId,
					title: note.title,
					url: note.url,
					day: note.day,
					source: 'hn',
					section: '',
					authors: [],
					domain: '',
					whyRead: '',
					comments: '',
				},
				'unread'
			);
			bookmarks.set(storyId, saved);
			renderList();
			showToast('Bookmarked to Unread');
		} else if (op === 'edit-note') {
			openNoteDrawer(storyId);
		}
	});

	// Shared MarginNoteDrawer listeners
	drawerClose?.addEventListener('click', closeNoteDrawer);
	drawerCancel?.addEventListener('click', closeNoteDrawer);
	drawerSave?.addEventListener('click', handleSaveNote);
	drawerDelete?.addEventListener('click', handleDeleteNote);
	backdrop?.addEventListener('click', (e) => {
		if (e.target === backdrop) closeNoteDrawer();
	});
	drawerTextarea?.addEventListener('keydown', (e) => {
		if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
			e.preventDefault();
			handleSaveNote();
		}
	});
	document.addEventListener('keydown', (e) => {
		if (e.key === 'Escape' && backdrop?.classList.contains('is-open')) {
			closeNoteDrawer();
		}
	});

	// Filter buttons
	tabButtons.forEach((btn) => {
		btn.addEventListener('click', () => {
			const tab = (btn.getAttribute('data-tab') as TabKey) || 'unread';
			activeTab = tab;
			tabButtons.forEach((b) => {
				const isActive = b === btn;
				b.classList.toggle('active', isActive);
				b.setAttribute('aria-selected', String(isActive));
			});
			renderList();
		});
	});

	// Search
	searchInput?.addEventListener('input', () => {
		searchQuery = searchInput.value;
		renderList();
	});

	// Export Markdown
	exportBtn?.addEventListener('click', () => {
		const md = exportClippingsToMarkdown(Array.from(bookmarks.values()), notes);
		const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = `the-daily-diff-clippings-${new Date().toISOString().slice(0, 10)}.md`;
		document.body.appendChild(a);
		a.click();
		a.remove();
		URL.revokeObjectURL(url);
		showToast('Exported clippings to Markdown');
	});

	// Sign-in CTA
	signInBtn?.addEventListener('click', async () => {
		if (!isFirebaseConfigured()) {
			showToast('Configure PUBLIC_FIREBASE_* variables in .env first.');
			return;
		}
		signInBtn.disabled = true;
		try {
			await signInWithGoogle();
		} finally {
			signInBtn.disabled = false;
		}
	});

	// Auth subscription
	initAuth();
	subscribeAuth(async (user, ready) => {
		if (!ready) return;
		currentUser = user;

		if (loadingEl) loadingEl.hidden = true;

		if (!user) {
			if (signedOutEl) signedOutEl.hidden = false;
			if (filterBarEl) filterBarEl.hidden = true;
			if (workspaceEl) workspaceEl.hidden = true;
			bookmarks = new Map();
			notes = new Map();
			return;
		}

		if (signedOutEl) signedOutEl.hidden = true;
		if (filterBarEl) filterBarEl.hidden = false;
		if (workspaceEl) workspaceEl.hidden = false;

		try {
			const [bmMap, noteMap] = await Promise.all([
				fetchUserBookmarks(user.uid),
				fetchUserNotes(user.uid),
			]);
			bookmarks = bmMap;
			notes = noteMap;
			renderList();
		} catch (err) {
			console.error('Failed to load clippings:', err);
			showToast('Could not load saved clippings. Check Firestore rules.');
		}
	});
}
