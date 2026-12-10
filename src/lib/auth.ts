import {
	GoogleAuthProvider,
	onAuthStateChanged,
	signInWithPopup,
	signInWithRedirect,
	signOut,
	type User,
} from 'firebase/auth';
import { getFirebaseAuth, isFirebaseConfigured } from './firebase';

type AuthListener = (user: User | null, ready: boolean) => void;

const listeners = new Set<AuthListener>();
let currentUser: User | null = null;
let authReady = false;
let authInitialized = false;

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

	await signOut(auth);
}
