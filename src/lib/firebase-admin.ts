import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const firebaseProjectId =
  (typeof process !== 'undefined' ? process.env?.['FIREBASE_PROJECT_ID'] : undefined)?.trim() ||
  'annular-xenolalia-x71nt';
const firebaseDatabaseId =
  (typeof process !== 'undefined' ? process.env?.['FIREBASE_DATABASE_ID'] : undefined)?.trim() ||
  'ai-studio-3984862a-e9c8-44c7-b050-ed211c9fa922';

const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: firebaseProjectId,
    });

export const adminAuth = getAuth(adminApp);
export const adminDb =
  firebaseDatabaseId && firebaseDatabaseId !== '(default)'
    ? getFirestore(adminApp, firebaseDatabaseId)
    : getFirestore(adminApp);
