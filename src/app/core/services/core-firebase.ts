import { Injectable, signal } from '@angular/core';
import type { User } from 'firebase/auth';
import {
  ensureFirebaseLoaded,
  getCachedFirebaseAuth,
  getCachedFirebaseSdk,
  safeObserveAuthState,
  setFirebaseSessionHint
} from '../../firebase';
import { isInternalApiUrl } from '../utils/internal-api-url';

@Injectable({
  providedIn: 'root'
})
export class CoreFirebase {
  readonly currentUser = signal<User | null>(null);
  readonly userRole = signal<string>('student');
  readonly userClaims = signal<Record<string, unknown>>({});
  readonly isAuthLoading = signal<boolean>(true);

  constructor() {
    if (typeof window !== 'undefined') {
      this.installFetchAuthInterceptor();
      try {
        safeObserveAuthState(async (user) => {
          this.currentUser.set(user);
          if (user) {
            try {
              const tokenResult = await user.getIdTokenResult();
              const role =
                (tokenResult.claims['role'] as string) ||
                ((tokenResult.claims['roles'] as string[])?.[0]) ||
                'student';
              this.userRole.set(role);
              this.userClaims.set(tokenResult.claims);
            } catch (err) {
              console.warn('Failed to fetch user token claims:', err);
              this.userRole.set('student');
            }
          } else {
            this.userRole.set('student');
            this.userClaims.set({});
            const sdk = getCachedFirebaseSdk();
            if (sdk && typeof window !== 'undefined' && navigator.onLine) {
              try {
                await sdk.authMod.signInAnonymously(sdk.auth);
              } catch {
                // Gracefully operate as offline guest
              }
            }
          }
          this.isAuthLoading.set(false);
        });
      } catch (err) {
        console.warn('CoreFirebase auth observer fallback:', err);
        this.isAuthLoading.set(false);
      }
    } else {
      this.isAuthLoading.set(false);
    }
  }

  async getIdToken(forceRefresh = false): Promise<string | null> {
    const user = getCachedFirebaseAuth()?.currentUser ?? this.currentUser();
    if (!user) return null;
    return user.getIdToken(forceRefresh);
  }

  private installFetchAuthInterceptor(): void {
    const globalObj = window as unknown as { __api_fetch_intercepted__?: boolean; fetch: typeof window.fetch };
    if (!globalObj.__api_fetch_intercepted__) {
      globalObj.__api_fetch_intercepted__ = true;
      const originalFetch = window.fetch;
      window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const urlString = typeof input === 'string' ? input : (input instanceof URL ? input.href : input.url);
        if (isInternalApiUrl(urlString)) {
          const user = getCachedFirebaseAuth()?.currentUser ?? this.currentUser();
          if (user) {
            try {
              const token = await user.getIdToken();
              if (token) {
                init = init ? { ...init } : {};
                const headers = new Headers(init.headers || (input instanceof Request ? input.headers : {}));
                if (!headers.has('Authorization')) {
                  headers.set('Authorization', `Bearer ${token}`);
                }
                init.headers = headers;
              }
            } catch (err) {
              console.warn('Error attaching bearer token to fetch:', err);
            }
          }
        }
        return originalFetch(input, init);
      };
    }
  }

  async loginWithGoogle(): Promise<User | null> {
    try {
      this.isAuthLoading.set(true);
      const { auth, authMod, googleAuthProvider } = await ensureFirebaseLoaded();
      const res = await authMod.signInWithPopup(auth, googleAuthProvider);
      setFirebaseSessionHint(true);
      this.currentUser.set(res.user);
      const tokenResult = await res.user.getIdTokenResult();
      const role =
        (tokenResult.claims['role'] as string) ||
        ((tokenResult.claims['roles'] as string[])?.[0]) ||
        'student';
      this.userRole.set(role);
      this.userClaims.set(tokenResult.claims);
      return res.user;
    } catch (error) {
      console.error('Google Sign-In Error:', error);
      throw error;
    } finally {
      this.isAuthLoading.set(false);
    }
  }

  async logout(): Promise<void> {
    try {
      this.isAuthLoading.set(true);
      const authObj = getCachedFirebaseAuth();
      if (authObj) {
        const { authMod } = await ensureFirebaseLoaded();
        await authMod.signOut(authObj);
      }
      setFirebaseSessionHint(false);
      this.currentUser.set(null);
      this.userRole.set('student');
      this.userClaims.set({});
    } catch (error) {
      console.error('Logout Error:', error);
    } finally {
      this.isAuthLoading.set(false);
    }
  }
}
