import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

export interface FirebaseEnvConfig {
	apiKey: string;
	authDomain: string;
	projectId: string;
	storageBucket: string;
	messagingSenderId: string;
	appId: string;
}

const firebaseConfig: FirebaseEnvConfig = {
	apiKey: import.meta.env.PUBLIC_FIREBASE_API_KEY || '',
	authDomain: import.meta.env.PUBLIC_FIREBASE_AUTH_DOMAIN || '',
	projectId: import.meta.env.PUBLIC_FIREBASE_PROJECT_ID || '',
	storageBucket: import.meta.env.PUBLIC_FIREBASE_STORAGE_BUCKET || '',
	messagingSenderId: import.meta.env.PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '',
	appId: import.meta.env.PUBLIC_FIREBASE_APP_ID || '',
};

export const GOOGLE_ONE_TAP_CLIENT_ID: string =
	import.meta.env.PUBLIC_GOOGLE_CLIENT_ID || '';

export function isFirebaseConfigured(): boolean {
	return Boolean(
		firebaseConfig.apiKey &&
			firebaseConfig.authDomain &&
			firebaseConfig.projectId &&
			firebaseConfig.appId
	);
}

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

export function getFirebaseApp(): FirebaseApp | null {
	if (!isFirebaseConfigured()) return null;
	if (!appInstance) {
		appInstance = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
	}
	return appInstance;
}

export function getFirebaseAuth(): Auth | null {
	const app = getFirebaseApp();
	if (!app) return null;
	if (!authInstance) {
		authInstance = getAuth(app);
	}
	return authInstance;
}

export function getFirebaseDb(): Firestore | null {
	const app = getFirebaseApp();
	if (!app) return null;
	if (!dbInstance) {
		dbInstance = getFirestore(app);
	}
	return dbInstance;
}
