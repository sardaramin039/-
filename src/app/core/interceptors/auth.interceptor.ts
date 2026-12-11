import { HttpInterceptorFn, HttpRequest, HttpHandlerFn, HttpEvent, HttpErrorResponse } from '@angular/common/http';
import { inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Observable, from, throwError } from 'rxjs';
import { switchMap, catchError } from 'rxjs/operators';
import { ensureFirebaseLoaded, getCachedFirebaseAuth, hasFirebaseSessionHint } from '../../firebase';
import { isInternalApiUrl } from '../utils/internal-api-url';

/**
 * Production-grade Angular HTTP Interceptor for Firebase Authentication.
 * Securely attaches 'Authorization: Bearer <token>' to all internal /api/ requests.
 */
export const authInterceptor: HttpInterceptorFn = (
  req: HttpRequest<unknown>,
  next: HttpHandlerFn
): Observable<HttpEvent<unknown>> => {
  if (!isInternalApiUrl(req.url)) {
    return next(req);
  }

  const platformId = inject(PLATFORM_ID);
  if (!isPlatformBrowser(platformId)) {
    return next(req);
  }

  const cachedAuth = getCachedFirebaseAuth();
  if (!cachedAuth && !hasFirebaseSessionHint()) {
    return next(req);
  }

  const tokenPromise: Promise<string | null> = (async () => {
    const authObj = cachedAuth ?? (await ensureFirebaseLoaded()).auth;
    const currentUser = authObj.currentUser;
    return currentUser ? currentUser.getIdToken() : null;
  })();

  return from(tokenPromise).pipe(
    switchMap((token) => {
      let authReq = req;
      if (token) {
        authReq = req.clone({
          setHeaders: {
            Authorization: `Bearer ${token}`,
          },
        });
      }
      return next(authReq);
    }),
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401) {
        console.warn('Authentication required or session expired for:', req.url);
      }
      return throwError(() => error);
    })
  );
};
