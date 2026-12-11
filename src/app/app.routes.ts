import { Routes } from '@angular/router';

/**
 * The active Mam Professor platform uses the unified dual-window RTL workspace
 * (`src/app/app.html` & `src/app/app.ts`) driven by signals and standalone modals
 * without a `<router-outlet>`. Dead lazy route definitions are cleared here so
 * production builds do not emit unreachable route chunks while preserving all feature files.
 */
export const routes: Routes = [];
