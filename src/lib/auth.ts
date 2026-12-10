import {
	GoogleAuthProvider,
	onAuthStateChanged,
	signInWithCredential,
	signInWithPopup,
	signInWithRedirect,
	signOut,
	type User,
} from 'firebase/auth';
import { getFirebaseAuth, GOOGLE_ONE_TAP_CLIENT_ID, isFirebaseConfigured } from './firebase';

const SIGNED_OUT_SESSION_KEY = 'tdd_signed_out_manually';

type AuthListener = (user: User | null, ready: boolean) => void;

const listeners = new Set<AuthListener>();
let currentUser: User | null = null;
let authReady = false;
let authInitialized = false;
let oneTapInitialized = false;

declare global {
	interface Window {
		google?: {
			accounts?: {
				id?: {
					initialize: (config: {
						client_id: string;
						callback: (response: { credential?: string }) => void;
						auto_select?: boolean;
						cancel_on_tap_outside?: boolean;
						use_fedcm_for_prompt?: boolean;
					}) => void;
					prompt: (cb?: (notification: any) => void) => void;
					disableAutoSelect?: () => void;
				};
			};
		};
	}
}

function notifyListeners() {
	for (const listener of listeners) {
		listener(currentUser, authReady);
	}
	if (typeof window !== 'undefined') {
		window.dispatchEvent(
			new CustomEvent('tdd-auth-changed', {
				detail: { user: currentUser, ready: authReady },
			})
		);
	}
}

export function initAuth(): void {
	if (authInitialized || typeof window === 'undefined') return;
	authInitialized = true;

	const auth = getFirebaseAuth();
	if (!auth) {
		authReady = true;
		currentUser = null;
		notifyListeners();
		return;
	}

	onAuthStateChanged(auth, (user) => {
		currentUser = user;
		authReady = true;
		notifyListeners();

		if (!user && GOOGLE_ONE_TAP_CLIENT_ID) {
			maybeInitGoogleOneTap();
		}
	});
}

export function subscribeAuth(listener: AuthListener): () => void {
	initAuth();
	listeners.add(listener);
	listener(currentUser, authReady);
	return () => {
		listeners.delete(listener);
	};
}

export function getCurrentUser(): User | null {
	return currentUser;
}

export function isAuthReady(): boolean {
	return authReady;
}

export async function signInWithGoogle(): Promise<User | null> {
	if (!isFirebaseConfigured()) {
		console.warn('Firebase is not configured. Set PUBLIC_FIREBASE_* environment variables.');
		return null;
	}

	const auth = getFirebaseAuth();
	if (!auth) return null;

	try {
		sessionStorage.removeItem(SIGNED_OUT_SESSION_KEY);
	} catch {
		// ignore storage errors
	}

	const provider = new GoogleAuthProvider();
	provider.setCustomParameters({ prompt: 'select_account' });

	try {
		const result = await signInWithPopup(auth, provider);
		return result.user;
	} catch (err: any) {
		const code = err?.code || '';
		if (
			code === 'auth/popup-blocked' ||
			code === 'auth/operation-not-supported-in-this-environment'
		) {
			await signInWithRedirect(auth, provider);
			return null;
		}
		if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
			return null;
		}
		console.error('Google sign-in failed:', err);
		throw err;
	}
}

export async function signOutUser(): Promise<void> {
	const auth = getFirebaseAuth();
	if (!auth) return;

	try {
		sessionStorage.setItem(SIGNED_OUT_SESSION_KEY, '1');
	} catch {
		// ignore storage errors
	}

	try {
		window.google?.accounts?.id?.disableAutoSelect?.();
	} catch {
		// ignore GIS errors
	}

	await signOut(auth);
}

function loadGoogleIdentityScript(): Promise<void> {
	return new Promise((resolve, reject) => {
		if (window.google?.accounts?.id) {
			resolve();
			return;
		}
		const existing = document.querySelector<HTMLScriptElement>(
			'script[src="https://accounts.google.com/gsi/client"]'
		);
		if (existing) {
			existing.addEventListener('load', () => resolve(), { once: true });
			existing.addEventListener('error', () => reject(new Error('Failed to load Google Identity Services')), {
				once: true,
			});
			return;
		}
		const script = document.createElement('script');
		script.src = 'https://accounts.google.com/gsi/client';
		script.async = true;
		script.defer = true;
		script.onload = () => resolve();
		script.onerror = () => reject(new Error('Failed to load Google Identity Services'));
		document.head.appendChild(script);
	});
}

async function maybeInitGoogleOneTap(): Promise<void> {
	if (oneTapInitialized || !GOOGLE_ONE_TAP_CLIENT_ID || !isFirebaseConfigured()) return;

	try {
		if (sessionStorage.getItem(SIGNED_OUT_SESSION_KEY) === '1') {
			return;
		}
	} catch {
		// ignore storage errors
	}

	oneTapInitialized = true;

	try {
		await loadGoogleIdentityScript();
		const gis = window.google?.accounts?.id;
		const auth = getFirebaseAuth();
		if (!gis || !auth || auth.currentUser) return;

		gis.initialize({
			client_id: GOOGLE_ONE_TAP_CLIENT_ID,
			auto_select: true,
			cancel_on_tap_outside: true,
			use_fedcm_for_prompt: true,
			callback: async (response) => {
				if (!response?.credential) return;
				try {
					const credential = GoogleAuthProvider.credential(response.credential);
					await signInWithCredential(auth, credential);
				} catch (err) {
					console.warn('Google One Tap Firebase sign-in failed:', err);
				}
			},
		});

		gis.prompt();
	} catch (err) {
		console.warn('Google One Tap unavailable:', err);
	}
}
