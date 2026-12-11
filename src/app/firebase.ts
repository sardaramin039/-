import type { FirebaseApp } from 'firebase/app';
import type {
  Auth,
  CompleteFn,
  ErrorFn,
  GoogleAuthProvider,
  NextOrObserver,
  Unsubscribe,
  User
} from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';

const firebaseConfig = {
  projectId: "annular-xenolalia-x71nt",
  appId: "1:314215250661:web:7d19eaa38f22bd3d70f20c",
  apiKey: "AIzaSyCrnT3-6AS8Rpsd6sqa-mV2A-MpT5gONes",
  authDomain: "annular-xenolalia-x71nt.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-3984862a-e9c8-44c7-b050-ed211c9fa922",
  storageBucket: "annular-xenolalia-x71nt.firebasestorage.app",
  messagingSenderId: "314215250661",
  measurementId: ""
};

const FIREBASE_SESSION_HINT_KEY = 'MAM_FIREBASE_AUTH_ACTIVE';

export interface LoadedFirebaseSdk {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  googleAuthProvider: GoogleAuthProvider;
  authMod: typeof import('firebase/auth');
  firestoreMod: typeof import('firebase/firestore');
}

interface PendingAuthObserver {
  nextOrObserver: NextOrObserver<User>;
  error?: ErrorFn;
  completed?: CompleteFn;
  active: boolean;
  unsubscribe?: Unsubscribe;
}

let loadedSdk: LoadedFirebaseSdk | null = null;
let loadPromise: Promise<LoadedFirebaseSdk> | null = null;
const pendingObservers = new Set<PendingAuthObserver>();

export function hasFirebaseSessionHint(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(FIREBASE_SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setFirebaseSessionHint(active: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (active) {
      window.localStorage.setItem(FIREBASE_SESSION_HINT_KEY, '1');
    } else {
      window.localStorage.removeItem(FIREBASE_SESSION_HINT_KEY);
    }
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function getCachedFirebaseSdk(): LoadedFirebaseSdk | null {
  return loadedSdk;
}

export function getCachedFirebaseAuth(): Auth | null {
  return loadedSdk?.auth ?? null;
}

function createFallbackAuth(app: FirebaseApp): Auth {
  const fallback = {
    app,
    name: app.name,
    config: firebaseConfig,
    currentUser: null,
    languageCode: null,
    tenantId: null,
    settings: { appVerificationDisabledForTesting: false },
    authStateReady: async () => undefined,
    onAuthStateChanged(nextOrObserver: NextOrObserver<User>) {
      const cb = typeof nextOrObserver === 'function' ? nextOrObserver : nextOrObserver?.next;
      if (typeof cb === 'function') {
        try {
          cb(null);
        } catch {
          // ignore
        }
      }
      return () => undefined;
    },
    onIdTokenChanged(nextOrObserver: NextOrObserver<User>) {
      const cb = typeof nextOrObserver === 'function' ? nextOrObserver : nextOrObserver?.next;
      if (typeof cb === 'function') {
        try {
          cb(null);
        } catch {
          // ignore
        }
      }
      return () => undefined;
    },
    signOut: async () => undefined,
    updateCurrentUser: async () => undefined,
    useDeviceLanguage: () => undefined
  } as unknown as Auth;

  (fallback as unknown as { _delegate?: Auth })._delegate = fallback;
  return fallback;
}

function attachObserver(sdk: LoadedFirebaseSdk, observer: PendingAuthObserver): void {
  if (!observer.active) return;
  try {
    const authObj = sdk.auth as unknown as {
      onAuthStateChanged?: unknown;
      _delegate?: { onAuthStateChanged?: unknown };
    };
    if (
      typeof authObj.onAuthStateChanged === 'function' ||
      typeof authObj._delegate?.onAuthStateChanged === 'function'
    ) {
      observer.unsubscribe = sdk.authMod.onAuthStateChanged(
        sdk.auth,
        (user) => {
          setFirebaseSessionHint(Boolean(user));
          if (typeof observer.nextOrObserver === 'function') {
            observer.nextOrObserver(user);
          } else {
            observer.nextOrObserver.next(user);
          }
        },
        observer.error,
        observer.completed
      );
      return;
    }
  } catch (err) {
    console.warn('[Firebase] safeObserveAuthState caught error:', err);
  }
  if (typeof observer.nextOrObserver === 'function') {
    try {
      observer.nextOrObserver(null);
    } catch {
      // ignore
    }
  }
}

export async function ensureFirebaseLoaded(): Promise<LoadedFirebaseSdk> {
  if (loadedSdk) return loadedSdk;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const [appMod, authMod, firestoreMod] = await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
      import('firebase/firestore')
    ]);

    const app = appMod.getApps().length > 0 ? appMod.getApp() : appMod.initializeApp(firebaseConfig);
    firestoreMod.setLogLevel('silent');

    let db: Firestore;
    try {
      db = firestoreMod.initializeFirestore(
        app,
        {
          experimentalAutoDetectLongPolling: true,
          localCache:
            typeof window !== 'undefined'
              ? firestoreMod.persistentLocalCache({
                  tabManager: firestoreMod.persistentMultipleTabManager()
                })
              : undefined
        },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      try {
        db = firestoreMod.getFirestore(app, firebaseConfig.firestoreDatabaseId);
      } catch {
        db = {} as Firestore;
      }
    }

    let authInstance: Auth;
    try {
      authInstance = authMod.getAuth(app);
    } catch (err) {
      console.warn('[Firebase] getAuth fallback activated:', err);
      authInstance = createFallbackAuth(app);
    }

    const authRecord = authInstance as unknown as {
      onAuthStateChanged?: unknown;
      _delegate?: { onAuthStateChanged?: unknown };
    };
    if (
      !authInstance ||
      (typeof authRecord.onAuthStateChanged !== 'function' &&
        typeof authRecord._delegate?.onAuthStateChanged !== 'function')
    ) {
      const fallback = createFallbackAuth(app);
      authInstance = Object.assign(fallback, authInstance || {});
      const patched = authInstance as unknown as { _delegate?: Auth };
      patched._delegate = patched._delegate || authInstance;
      const delegateRecord = patched._delegate as unknown as { onAuthStateChanged?: unknown };
      if (typeof delegateRecord.onAuthStateChanged !== 'function') {
        delegateRecord.onAuthStateChanged = (fallback as unknown as { onAuthStateChanged: unknown }).onAuthStateChanged;
      }
    }

    const googleAuthProvider = new authMod.GoogleAuthProvider();
    const sdk: LoadedFirebaseSdk = {
      app,
      auth: authInstance,
      db,
      googleAuthProvider,
      authMod,
      firestoreMod
    };
    loadedSdk = sdk;

    for (const observer of pendingObservers) {
      pendingObservers.delete(observer);
      attachObserver(sdk, observer);
    }

    return sdk;
  })().catch((err: unknown) => {
    loadPromise = null;
    throw err;
  });

  return loadPromise;
}

export function safeObserveAuthState(
  nextOrObserver: NextOrObserver<User>,
  error?: ErrorFn,
  completed?: CompleteFn
): () => void {
  const observer: PendingAuthObserver = {
    nextOrObserver,
    error,
    completed,
    active: true
  };

  if (loadedSdk) {
    attachObserver(loadedSdk, observer);
  } else if (hasFirebaseSessionHint()) {
    void ensureFirebaseLoaded().catch((err: unknown) => {
      console.warn('[Firebase] Deferred auth restore failed:', err);
      if (typeof nextOrObserver === 'function') {
        try {
          nextOrObserver(null);
        } catch {
          // ignore
        }
      }
    });
    pendingObservers.add(observer);
  } else {
    pendingObservers.add(observer);
    if (typeof nextOrObserver === 'function') {
      try {
        nextOrObserver(null);
      } catch {
        // ignore
      }
    }
  }

  return () => {
    observer.active = false;
    pendingObservers.delete(observer);
    observer.unsubscribe?.();
  };
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write'
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = loadedSdk?.auth.currentUser ?? null;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email
        })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
