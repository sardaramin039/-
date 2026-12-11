import { Provider, EnvironmentProviders } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import { routes } from '../app.routes';

/**
 * @deprecated Unused legacy provider array; bootstrap providers live in `app.config.ts`.
 * Retained in repository for structural preservation policy compliance.
 */
export const APP_PROVIDERS: Array<Provider | EnvironmentProviders> = [
  provideHttpClient(withFetch()),
  provideRouter(
    routes,
    withComponentInputBinding(),
    withInMemoryScrolling({ anchorScrolling: 'enabled', scrollPositionRestoration: 'enabled' })
  )
];
