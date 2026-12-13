import type { User } from 'firebase/auth';
import { initAuth, signInWithGoogle, subscribeAuth } from './auth';
import { isFirebaseConfigured } from './firebase';
import { getReaderPreferences } from './preferences';
import {
	deleteMarginNote,
	fetchEditionReads,
	fetchUserBookmarks,
	fetchUserNotes,
	removeBookmark,
	sanitizeStoryId,
	saveBookmark,
	saveEditionReads,
	saveMarginNote,
	type BookmarkRecord,
	type MarginNoteRecord,
	type StorySnapshot,
} from './userStore';

let toastTimer: number | null = null;

function showToast(message: string, link?: { href: string; label: string }) {
	const toast = document.getElementById('tdd-toast');
	if (!toast) return;

	toast.innerHTML = '';
	const textSpan = document.createElement('span');
	textSpan.textContent = message;
	toast.appendChild(textSpan);

	if (link) {
		const sep = document.createElement('span');
		sep.textContent = ' · ';
		sep.style.opacity = '0.5';
		toast.appendChild(sep);

		const a = document.createElement('a');
		a.href = link.href;
		a.textContent = link.label;
		a.className = 'tdd-toast-link';
		toast.appendChild(a);
	}

	toast.hidden = false;
	toast.classList.add('is-visible');

	if (toastTimer) window.clearTimeout(toastTimer);
	toastTimer = window.setTimeout(() => {
		toast.classList.remove('is-visible');
		window.setTimeout(() => {
			toast.hidden = true;
		}, 200);
	}, 3200);
}

function readStorySnapshot(article: HTMLElement, day: string): StorySnapshot {
	const rawId = article.getAttribute('data-story-id') || '';
	const authorsRaw = article.getAttribute('data-authors') || '';
	return {
		storyId: sanitizeStoryId(rawId),
		title: article.getAttribute('data-title') || '',
		url: article.getAttribute('data-url') || '',
		day,
		source: article.getAttribute('data-source') || 'hn',
		section: article.getAttribute('data-section') || '',
		authors: authorsRaw
			? authorsRaw
					.split('||')
					.map((a) => a.trim())
					.filter(Boolean)
			: [],
		domain: article.getAttribute('data-domain') || '',
		whyRead: article.getAttribute('data-why-read') || '',
		comments: article.getAttribute('data-comments') || '',
	};
}

export function initEditionInteractions() {
	const sheet = document.getElementById('newspaper-sheet');
	if (!sheet) return;

	const day = sheet.getAttribute('data-day') || '';
	const allStoryEls = Array.from(document.querySelectorAll<HTMLElement>('.story[data-story-id]'));
	if (allStoryEls.length === 0) return;

	const storyMap = new Map<string, { el: HTMLElement; snapshot: StorySnapshot }>();
	allStoryEls.forEach((el) => {
		const snapshot = readStorySnapshot(el, day);
		if (snapshot.storyId) {
			storyMap.set(snapshot.storyId, { el, snapshot });
		}
	});

	let currentUser: User | null = null;
	let loadedUid: string | null = null;
	let loadingUserPromise: Promise<void> | null = null;
	let userBookmarks = new Map<string, BookmarkRecord>();
	let userNotes = new Map<string, MarginNoteRecord>();
	let userReadIds = new Set<string>();
	const totalStories = storyMap.size;
	const hideReadToggle = document.getElementById('hide-read-toggle');

	function emitReadsUpdated() {
		window.dispatchEvent(
			new CustomEvent('tdd-reads-updated', {
				detail: { day, readCount: userReadIds.size, totalStories },
			})
		);
	}

	function syncHideReadVisibility() {
		if (hideReadToggle) {
			hideReadToggle.hidden = !currentUser;
		}
	}

	async function loadUserState(user: User): Promise<void> {
		if (loadedUid === user.uid) return;
		if (loadingUserPromise) return loadingUserPromise;

		loadingUserPromise = (async () => {
			try {
				const [bookmarks, notes, readIds] = await Promise.all([
					fetchUserBookmarks(user.uid),
					fetchUserNotes(user.uid),
					fetchEditionReads(user.uid, day),
				]);
				userBookmarks = bookmarks;
				userNotes = notes;
				userReadIds = readIds;
				loadedUid = user.uid;
				syncHideReadVisibility();
				renderAllStories();
				emitUnreadCount();
				emitReadsUpdated();
			} catch (err) {
				console.warn('Failed to load user state:', err);
			} finally {
				loadingUserPromise = null;
			}
		})();

		return loadingUserPromise;
	}

	// Drawer elements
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

	let activeDrawerStoryId: string | null = null;

	function emitUnreadCount() {
		let unread = 0;
		userBookmarks.forEach((b) => {
			if (b.status === 'unread') unread++;
		});
		window.dispatchEvent(new CustomEvent('tdd-unread-count-changed', { detail: unread }));
	}

	function renderStoryState(storyId: string) {
		const entry = storyMap.get(storyId);
		if (!entry) return;
		const { el } = entry;

		// Read state (strictly shown when signed in)
		const readSlot = el.querySelector<HTMLElement>('[data-read-slot]');
		const readBtn = el.querySelector<HTMLElement>('[data-action="toggle-read"]');
		const isRead = Boolean(currentUser && userReadIds.has(storyId));

		el.classList.toggle('is-read', isRead);
		if (readSlot) {
			readSlot.hidden = !currentUser;
		}
		if (readBtn) {
			readBtn.classList.toggle('is-active', isRead);
			readBtn.setAttribute('aria-pressed', String(isRead));
			readBtn.setAttribute('aria-label', isRead ? 'Mark story as unread' : 'Mark story as read');
			readBtn.title = isRead ? 'Marked as read · Click to mark unread' : 'Mark as read';
		}

		// Bookmark button
		const bookmarkBtn = el.querySelector<HTMLElement>('[data-action="bookmark"]');
		const bookmark = userBookmarks.get(storyId);
		const isBookmarked = Boolean(bookmark);

		if (bookmarkBtn) {
			bookmarkBtn.classList.toggle('is-active', isBookmarked);
			bookmarkBtn.setAttribute('aria-pressed', String(isBookmarked));
			bookmarkBtn.title = currentUser
				? isBookmarked
					? `Bookmarked (${bookmark!.status}). Click to remove.`
					: 'Bookmark this story'
				: 'Sign in with Google to bookmark';
		}

		// Margin note button + preview (strictly hidden when signed out)
		const noteSlot = el.querySelector<HTMLElement>('[data-note-slot]');
		const noteBtn = el.querySelector<HTMLElement>('[data-action="note"]');
		const notePreview = el.querySelector<HTMLElement>('[data-note-preview]');
		const notePreviewText = el.querySelector<HTMLElement>('[data-note-preview-text]');
		const note = currentUser ? userNotes.get(storyId) : undefined;
		const hasNote = Boolean(currentUser && note && note.content.trim().length > 0);

		if (noteSlot) {
			noteSlot.hidden = !currentUser;
		}
		if (noteBtn) {
			noteBtn.classList.toggle('is-active', hasNote);
			noteBtn.title = hasNote
				? 'Edit your private note (only visible to you)'
				: 'Add a private note (only visible to you)';
		}

		if (notePreview && notePreviewText) {
			if (hasNote && note) {
				notePreviewText.textContent = note.content;
				notePreview.hidden = false;
			} else {
				notePreviewText.textContent = '';
				notePreview.hidden = true;
			}
		}
	}

	function renderAllStories() {
		storyMap.forEach((_, storyId) => renderStoryState(storyId));
	}

	async function ensureSignedIn(): Promise<User | null> {
		if (!isFirebaseConfigured()) {
			showToast('Firebase is not configured yet. Add PUBLIC_FIREBASE_* env vars.');
			return null;
		}
		if (currentUser) {
			await loadUserState(currentUser);
			return currentUser;
		}
		try {
			const user = await signInWithGoogle();
			if (user) {
				currentUser = user;
				await loadUserState(user);
			}
			return user;
		} catch {
			showToast('Sign-in failed. Please try again.');
			return null;
		}
	}

	async function setStoryRead(storyId: string, shouldBeRead: boolean, silent = false) {
		if (!currentUser || !storyMap.has(storyId)) return;
		const wasRead = userReadIds.has(storyId);
		if (wasRead === shouldBeRead) return;

		if (shouldBeRead) {
			userReadIds.add(storyId);
		} else {
			userReadIds.delete(storyId);
		}
		renderStoryState(storyId);
		emitReadsUpdated();

		try {
			await saveEditionReads(currentUser.uid, day, userReadIds, totalStories);
			if (!silent) {
				showToast(shouldBeRead ? 'Marked as read' : 'Marked as unread');
			}
		} catch (err) {
			console.error('Failed to sync read state:', err);
			if (wasRead) {
				userReadIds.add(storyId);
			} else {
				userReadIds.delete(storyId);
			}
			renderStoryState(storyId);
			emitReadsUpdated();
			if (!silent) {
				showToast('Could not update read state.');
			}
		}
	}

	async function handleBookmark(storyId: string) {
		const entry = storyMap.get(storyId);
		if (!entry) return;

		const user = await ensureSignedIn();
		if (!user) return;

		const existing = userBookmarks.get(storyId);

		if (existing) {
			// Optimistic remove
			userBookmarks.delete(storyId);
			renderStoryState(storyId);
			emitUnreadCount();

			try {
				await removeBookmark(user.uid, storyId);
				showToast('Removed from Desk');
			} catch (err) {
				console.error('Remove bookmark failed:', err);
				userBookmarks.set(storyId, existing);
				renderStoryState(storyId);
				emitUnreadCount();
				showToast('Could not remove clipping.');
			}
		} else {
			// Optimistic save
			const optimistic: BookmarkRecord = {
				...entry.snapshot,
				status: 'unread',
				createdAtMs: Date.now(),
				updatedAtMs: Date.now(),
			};
			userBookmarks.set(storyId, optimistic);
			renderStoryState(storyId);
			emitUnreadCount();

			try {
				const saved = await saveBookmark(user.uid, entry.snapshot, 'unread');
				userBookmarks.set(storyId, saved);
				renderStoryState(storyId);
				emitUnreadCount();
				showToast('Saved to Desk', { href: '/desk/', label: 'Open Desk' });
			} catch (err) {
				console.error('Save bookmark failed:', err);
				userBookmarks.delete(storyId);
				renderStoryState(storyId);
				emitUnreadCount();
				showToast('Could not save clipping.');
			}
		}
	}

	async function openNoteDrawer(storyId: string) {
		const entry = storyMap.get(storyId);
		if (!entry) return;

		const user = await ensureSignedIn();
		if (!user) return;

		activeDrawerStoryId = storyId;
		const existing = userNotes.get(storyId);

		if (drawerTitle) drawerTitle.textContent = entry.snapshot.title;
		if (drawerLink) drawerLink.href = entry.snapshot.url;
		if (drawerMeta) {
			const parts = [entry.snapshot.domain, entry.snapshot.day].filter(Boolean);
			drawerMeta.textContent = parts.join(' · ');
		}
		if (drawerTextarea) {
			drawerTextarea.value = existing?.content || '';
		}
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
		const entry = storyMap.get(activeDrawerStoryId);
		if (!entry) return;

		const content = drawerTextarea.value.trim();
		if (drawerSave) drawerSave.disabled = true;
		if (drawerStatus) drawerStatus.textContent = 'Saving...';

		try {
			const saved = await saveMarginNote(currentUser.uid, entry.snapshot, content);
			if (saved) {
				userNotes.set(activeDrawerStoryId, saved);
				showToast('Private margin note saved');
			} else {
				userNotes.delete(activeDrawerStoryId);
				showToast('Margin note cleared');
			}
			renderStoryState(activeDrawerStoryId);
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
			userNotes.delete(activeDrawerStoryId);
			renderStoryState(activeDrawerStoryId);
			showToast('Margin note deleted');
			closeNoteDrawer();
		} catch (err) {
			console.error('Delete margin note failed:', err);
			if (drawerStatus) drawerStatus.textContent = 'Failed to delete.';
		} finally {
			if (drawerDelete) drawerDelete.disabled = false;
		}
	}

	// Event delegation on broadsheet stage (survives dynamic broadsheet re-layout!)
	sheet.addEventListener('click', (e) => {
		const target = e.target as HTMLElement | null;
		if (!target) return;

		const actionBtn = target.closest<HTMLElement>('[data-action]');
		if (actionBtn) {
			const article = actionBtn.closest<HTMLElement>('.story[data-story-id]');
			const storyId = article ? sanitizeStoryId(article.getAttribute('data-story-id') || '') : '';
			if (!storyId) return;

			const action = actionBtn.getAttribute('data-action');
			if (action === 'toggle-read') {
				e.preventDefault();
				const currentlyRead = userReadIds.has(storyId);
				setStoryRead(storyId, !currentlyRead, false);
			} else if (action === 'bookmark') {
				e.preventDefault();
				handleBookmark(storyId);
			} else if (action === 'note') {
				e.preventDefault();
				openNoteDrawer(storyId);
			}
			return;
		}

		const outboundLink = target.closest<HTMLAnchorElement>('.story-headline a, .story-source-link');
		if (outboundLink && currentUser && getReaderPreferences().autoMarkRead) {
			const article = outboundLink.closest<HTMLElement>('.story[data-story-id]');
			const storyId = article ? sanitizeStoryId(article.getAttribute('data-story-id') || '') : '';
			if (storyId && !userReadIds.has(storyId)) {
				setStoryRead(storyId, true, true);
			}
			return;
		}

		const preview = target.closest<HTMLElement>('[data-note-preview]');
		if (preview) {
			const article = preview.closest<HTMLElement>('.story[data-story-id]');
			const storyId = article ? sanitizeStoryId(article.getAttribute('data-story-id') || '') : '';
			if (storyId) {
				e.preventDefault();
				openNoteDrawer(storyId);
			}
		}
	});

	// Auto-mark as read on middle-click (new tab) for outbound story links
	sheet.addEventListener('auxclick', (e) => {
		if (e.button !== 1 || !currentUser || !getReaderPreferences().autoMarkRead) return;
		const target = e.target as HTMLElement | null;
		const outboundLink = target?.closest<HTMLAnchorElement>('.story-headline a, .story-source-link');
		if (!outboundLink) return;
		const article = outboundLink.closest<HTMLElement>('.story[data-story-id]');
		const storyId = article ? sanitizeStoryId(article.getAttribute('data-story-id') || '') : '';
		if (storyId && !userReadIds.has(storyId)) {
			setStoryRead(storyId, true, true);
		}
	});

	// Drawer listeners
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

	// Subscribe to auth changes & load private user state
	initAuth();
	subscribeAuth(async (user) => {
		currentUser = user;
		syncHideReadVisibility();
		if (!user) {
			loadedUid = null;
			userBookmarks = new Map();
			userNotes = new Map();
			userReadIds = new Set();
			renderAllStories();
			emitReadsUpdated();
			return;
		}

		await loadUserState(user);
	});
}
