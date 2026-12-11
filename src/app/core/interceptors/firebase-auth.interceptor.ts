import { HttpInterceptorFn, HttpRequest, HttpHandlerFn, HttpEvent } from '@angular/common/http';
import { Observable, from } from 'rxjs';
import { switchMap } from 'rxjs/operators';
import { inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { ensureFirebaseLoaded, getCachedFirebaseAuth, hasFirebaseSessionHint } from '../../firebase';
import { isInternalApiUrl } from '../utils/internal-api-url';
export { isInternalApiUrl } from '../utils/internal-api-url';

/**
 * Angular HTTP Interceptor that attaches the Firebase ID token as a Bearer token
 * strictly to internal /api/* requests without eagerly pulling Firebase into the initial bundle.
 */
export const firebaseAuthInterceptor: HttpInterceptorFn = (
  req: HttpRequest<unknown>,
  next: HttpHandlerFn
): Observable<HttpEvent<unknown>> => {
  const platformId = inject(PLATFORM_ID);

  if (!isPlatformBrowser(platformId)) {
    return next(req);
  }

  if (!isInternalApiUrl(req.url)) {
    return next(req);
  }

  if (req.headers.has('Authorization')) {
    return next(req);
  }

  const cachedAuth = getCachedFirebaseAuth();
  if (!cachedAuth && !hasFirebaseSessionHint()) {
    return next(req);
  }

  return from(
    (async () => {
      const authObj = cachedAuth ?? (await ensureFirebaseLoaded()).auth;
      await authObj.authStateReady();
      const currentUser = authObj.currentUser;
      return currentUser ? currentUser.getIdToken() : null;
    })()
  ).pipe(
    switchMap((token: string | null) => {
      if (!token) {
        return next(req);
      }

      return next(
        req.clone({
          setHeaders: {
            Authorization: `Bearer ${token}`
          }
        })
      );
    })
  );
};
