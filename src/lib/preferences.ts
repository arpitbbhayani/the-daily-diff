import type { User } from 'firebase/auth';
import { getCurrentUser, subscribeAuth } from './auth';
import {
	DEFAULT_READER_PREFERENCES,
	fetchUserPreferences,
	normalizePreferences,
	saveUserPreferences,
	type ReaderPreferences,
} from './userStore';

export const PREFS_STORAGE_KEY = 'tdd_prefs_v1';

let currentPrefs: ReaderPreferences = { ...DEFAULT_READER_PREFERENCES };
let syncInitialized = false;
let syncedUid: string | null = null;
let suppressingThemeEvent = false;

export function readLocalPreferences(): ReaderPreferences {
	if (typeof window === 'undefined') return { ...DEFAULT_READER_PREFERENCES };

	let parsed: Partial<Record<string, unknown>> = {};
	try {
		const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
		if (raw) {
			parsed = JSON.parse(raw);
		}
	} catch {
		// ignore malformed storage
	}

	const savedTheme = window.localStorage.getItem('theme');
	if (!parsed.theme && (savedTheme === 'dark' || savedTheme === 'light')) {
		parsed.theme = savedTheme;
	}

	return normalizePreferences(parsed);
}

export function getReaderPreferences(): ReaderPreferences {
	return { ...currentPrefs };
}

export function applyPreferencesToDom(prefs: ReaderPreferences, emitEvent = true): void {
	currentPrefs = { ...prefs };
	if (typeof document === 'undefined' || typeof window === 'undefined') return;

	const root = document.documentElement;
	const prevTheme = root.dataset.theme;
	root.dataset.theme = prefs.theme;
	root.dataset.fontSize = prefs.fontSize;
	root.dataset.density = prefs.density;

	const themeMeta = document.querySelector('meta[name="theme-color"]');
	if (themeMeta) {
		themeMeta.setAttribute('content', prefs.theme === 'dark' ? '#14120d' : '#f8f4e8');
	}

	try {
		window.localStorage.setItem('theme', prefs.theme);
		window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
	} catch {
		// ignore storage quota errors
	}

	if (prevTheme !== prefs.theme) {
		suppressingThemeEvent = true;
		window.dispatchEvent(new CustomEvent('theme-changed', { detail: prefs.theme }));
		suppressingThemeEvent = false;
	}

	if (emitEvent) {
		window.dispatchEvent(new CustomEvent('tdd-preferences-changed', { detail: { ...prefs } }));
	}
}

export async function updateReaderPreferences(
	patch: Partial<ReaderPreferences>
): Promise<ReaderPreferences> {
	const next = normalizePreferences({ ...currentPrefs, ...patch });
	applyPreferencesToDom(next, true);

	const user = getCurrentUser();
	if (user) {
		try {
			await saveUserPreferences(user.uid, next);
		} catch (err) {
			console.warn('Failed to sync reader preferences:', err);
		}
	}

	return next;
}

export function initPreferencesSync(): void {
	if (syncInitialized || typeof window === 'undefined') return;
	syncInitialized = true;

	// Apply local cache immediately
	const local = readLocalPreferences();
	applyPreferencesToDom(local, false);

	// Sync Day/Night toggle button clicks to preferences & Firestore
	window.addEventListener('theme-changed', (e: Event) => {
		if (suppressingThemeEvent) return;
		const detail = (e as CustomEvent<string>).detail;
		const nextTheme = detail === 'dark' ? 'dark' : 'light';
		if (nextTheme === currentPrefs.theme) return;

		const next: ReaderPreferences = { ...currentPrefs, theme: nextTheme };
		currentPrefs = next;
		try {
			window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
		} catch {
			// ignore
		}
		window.dispatchEvent(new CustomEvent('tdd-preferences-changed', { detail: { ...next } }));

		const user = getCurrentUser();
		if (user) {
			saveUserPreferences(user.uid, { theme: nextTheme }).catch((err) => {
				console.warn('Failed to sync theme preference:', err);
			});
		}
	});

	// Sync with Firestore whenever user signs in
	subscribeAuth(async (user: User | null, ready: boolean) => {
		if (!ready) return;
		if (!user) {
			syncedUid = null;
			return;
		}
		if (syncedUid === user.uid) return;
		syncedUid = user.uid;

		try {
			const remote = await fetchUserPreferences(user.uid);
			if (remote) {
				applyPreferencesToDom(remote, true);
			} else {
				// Seed remote profile with current device settings on first sign-in
				await saveUserPreferences(user.uid, currentPrefs);
			}
		} catch (err) {
			console.warn('Failed to load remote reader preferences:', err);
		}
	});
}
