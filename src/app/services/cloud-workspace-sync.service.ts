import { Injectable, signal, computed, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import type { User } from 'firebase/auth';
import {
  ensureFirebaseLoaded,
  getCachedFirebaseAuth,
  safeObserveAuthState,
  setFirebaseSessionHint
} from '../firebase';

export type CloudSyncState = 'idle' | 'syncing' | 'synced' | 'conflict' | 'offline' | 'error';

export interface CloudWorkspaceBundle {
  schemaVersion: 1; projectId: string; title: string; subject: string;
  writingType: string; academicLevel: string; targetPages: number;
  parts: unknown[]; archive: unknown[]; updatedAt: string;
}

export interface DailyQuotaStatus {
  scope: 'user' | 'session'; dateUtc: string; usedWords: number;
  dailyLimitWords: number; remainingWords: number; resetAt: string;
}

const DEFAULT_WORKSPACE_ID = 'mam_primary_workspace';
const SESSION_KEY_STORAGE = 'MAM_QUOTA_SESSION_ID';

@Injectable({ providedIn: 'root' })
export class CloudWorkspaceSyncService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly user = signal<User | null>(null);
  readonly isSignedIn = computed(() => this.user() !== null);
  readonly isEmailVerified = computed(() => this.user()?.emailVerified === true);
  readonly userEmail = computed(() => this.user()?.email || '');
  readonly authLoading = signal<boolean>(false);
  readonly authError = signal<string>('');
  readonly authNotice = signal<string>('');
  readonly syncStatus = signal<CloudSyncState>('idle');
  readonly syncMessage = signal<string>('بیرگەی ناوخۆیی (IndexedDB) چالاکە.');
  readonly lastSyncedAt = signal<string>('');
  readonly cloudRevision = signal<number | null>(null);
  readonly conflictRemoteBundle = signal<CloudWorkspaceBundle | null>(null);
  readonly conflictRemoteRevision = signal<number | null>(null);
  readonly quota = signal<DailyQuotaStatus | null>(null);

  constructor() {
    if (!this.isBrowser) return;
    safeObserveAuthState((currentUser) => {
      this.user.set(currentUser);
      void this.refreshQuota();
      if (!currentUser) {
        this.cloudRevision.set(null); this.conflictRemoteBundle.set(null);
        this.syncStatus.set('idle'); this.syncMessage.set('تەنها لەسەر ئەم ئامێرە (IndexedDB) پاشەکەوت دەبێت.');
      } else if (!currentUser.emailVerified) {
        this.syncMessage.set('ئیمەیڵەکەت پشتڕاست بکەرەوە بۆ هاوکاتکردنی تەواوی هەور.');
      }
    });
    void this.refreshQuota();
  }

  getSessionHeaderId(): string {
    if (!this.isBrowser) return 'ssr_session';
    try {
      const existing = sessionStorage.getItem(SESSION_KEY_STORAGE);
      if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing;
      const generated = 'mam_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
      sessionStorage.setItem(SESSION_KEY_STORAGE, generated);
      return generated;
    } catch { return 'mam_browser_session'; }
  }

  async getRequestHeaders(includeJson = true): Promise<Record<string, string>> {
    const headers: Record<string, string> = { 'X-Mam-Session': this.getSessionHeaderId() };
    if (includeJson) headers['Content-Type'] = 'application/json';
    try {
      const currentUser = this.isBrowser ? getCachedFirebaseAuth()?.currentUser ?? this.user() : null;
      if (currentUser) {
        const token = await currentUser.getIdToken();
        if (token) headers['Authorization'] = `Bearer ${token}`;
      }
    } catch { /* fallback without token */ }
    return headers;
  }

  async signIn(email: string, password: string): Promise<boolean> {
    this.authError.set(''); this.authNotice.set('');
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) { this.authError.set('تکایە ئیمەیڵ و وشەی نهێنی بە دروستی بنووسە.'); return false; }
    this.authLoading.set(true);
    try {
      const { auth, authMod } = await ensureFirebaseLoaded();
      const cred = await authMod.signInWithEmailAndPassword(auth, cleanEmail, password);
      setFirebaseSessionHint(true);
      this.user.set(cred.user);
      this.authNotice.set(cred.user.emailVerified
        ? '✅ بە سەرکەوتوویی چوویتە ژوورەوە و هاوکاتکردنی هەور ئامادەیە.'
        : '⚠️ چوویتە ژوورەوە، بەڵام تکایە ئیمەیڵەکەت پشتڕاست بکەرەوە (پێویستە بۆ یاسای isVerifiedUser).');
      await this.refreshQuota();
      return true;
    } catch (err: unknown) { this.authError.set(this.mapAuthError(err)); return false; }
    finally { this.authLoading.set(false); }
  }

  async signUp(email: string, password: string): Promise<boolean> {
    this.authError.set(''); this.authNotice.set('');
    const cleanEmail = email.trim();
    if (!cleanEmail || password.length < 6) { this.authError.set('ئیمەیڵی دروست و وشەی نهێنیی لانیکەم ٦ پیت پێویستە.'); return false; }
    this.authLoading.set(true);
    try {
      const { auth, authMod } = await ensureFirebaseLoaded();
      const cred = await authMod.createUserWithEmailAndPassword(auth, cleanEmail, password);
      setFirebaseSessionHint(true);
      this.user.set(cred.user);
      try {
        await authMod.sendEmailVerification(cred.user);
        this.authNotice.set('✅ هەژمارەکەت دروست کرا! بەستەری پشتڕاستکردنەوە بۆ ئیمەیڵەکەت نێردرا.');
      } catch { this.authNotice.set('✅ هەژمارەکەت دروست کرا. دوگمەی ناردنەوەی ئیمەیڵی پشتڕاستکردنەوە دابگرە.'); }
      await this.refreshQuota();
      return true;
    } catch (err: unknown) { this.authError.set(this.mapAuthError(err)); return false; }
    finally { this.authLoading.set(false); }
  }

  async resendVerificationEmail(): Promise<void> {
    const authObj = getCachedFirebaseAuth();
    if (!authObj?.currentUser) return;
    this.authLoading.set(true); this.authError.set('');
    try {
      const { authMod } = await ensureFirebaseLoaded();
      await authMod.sendEmailVerification(authObj.currentUser);
      this.authNotice.set('📩 ئیمەیڵی پشتڕاستکردنەوە دووبارە نێردرایەوە.');
    } catch (err: unknown) { this.authError.set(this.mapAuthError(err)); }
    finally { this.authLoading.set(false); }
  }

  async refreshVerificationStatus(): Promise<void> {
    const authObj = getCachedFirebaseAuth();
    if (!authObj?.currentUser) return;
    this.authLoading.set(true);
    try {
      await authObj.currentUser.reload();
      this.user.set(authObj.currentUser);
      this.authNotice.set(authObj.currentUser?.emailVerified
        ? '✅ ئیمەیڵەکەت پشتڕاست کرایەوە! هاوکاتکردنی هەور چالاکە.'
        : '⏳ هێشتا ئیمەیڵەکەت پشتڕاست نەکراوەتەوە.');
    } catch { this.authError.set('نەتوانرا دۆخی پشتڕاستکردنەوە نوێ بکرێتەوە.'); }
    finally { this.authLoading.set(false); }
  }

  async signOutAccount(): Promise<void> {
    this.authLoading.set(true);
    try {
      const authObj = getCachedFirebaseAuth();
      if (authObj) {
        const { authMod } = await ensureFirebaseLoaded();
        await authMod.signOut(authObj);
      }
      setFirebaseSessionHint(false);
      this.user.set(null); this.cloudRevision.set(null); this.conflictRemoteBundle.set(null);
      this.authNotice.set('دەرچوویت لە هەژمارەکەت. فایلەکان لە IndexedDB پارێزراون.');
      await this.refreshQuota();
    } finally { this.authLoading.set(false); }
  }

  async refreshQuota(): Promise<DailyQuotaStatus | null> {
    if (!this.isBrowser) return null;
    try {
      const res = await fetch('/api/usage/quota', { headers: await this.getRequestHeaders(false) });
      if (!res.ok) return null;
      const d = (await res.json()) as Partial<DailyQuotaStatus>;
      if (typeof d.remainingWords !== 'number' || typeof d.dailyLimitWords !== 'number') return null;
      const snap: DailyQuotaStatus = { scope: d.scope === 'user' ? 'user' : 'session', dateUtc: d.dateUtc || '', usedWords: Number(d.usedWords) || 0, dailyLimitWords: d.dailyLimitWords, remainingWords: d.remainingWords, resetAt: d.resetAt || '' };
      this.quota.set(snap);
      return snap;
    } catch { return null; }
  }

  async pullWorkspace(workspaceId = DEFAULT_WORKSPACE_ID): Promise<CloudWorkspaceBundle | null> {
    if (!this.isBrowser || !getCachedFirebaseAuth()?.currentUser) return null;
    if (!navigator.onLine) { this.syncStatus.set('offline'); this.syncMessage.set('ئۆفلاین — داتای IndexedDB بەکاردێت.'); return null; }
    this.syncStatus.set('syncing');
    try {
      const res = await fetch(`/api/workspace/${encodeURIComponent(workspaceId)}`, { headers: await this.getRequestHeaders(false) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const ws = (await res.json()) as { draftContent?: string; revision?: number; lastSavedAt?: string };
      if (typeof ws.revision === 'number') this.cloudRevision.set(ws.revision);
      if (ws.lastSavedAt) this.lastSyncedAt.set(ws.lastSavedAt);
      const parsed = this.parseBundle(ws.draftContent || '');
      this.syncStatus.set('synced');
      this.syncMessage.set(parsed ? '✅ وەشانی هەور وەرگیرا.' : '✅ هەور ئامادەیە بۆ یەکەم هاوکاتکردن.');
      return parsed;
    } catch { this.syncStatus.set('error'); this.syncMessage.set('⚠️ هەور کاتییەوە بەردەست نییە؛ IndexedDB چالاکە.'); return null; }
  }

  async pushWorkspace(bundle: CloudWorkspaceBundle, options?: { workspaceId?: string; forceOverwrite?: boolean }): Promise<'synced' | 'conflict' | 'offline' | 'skipped'> {
    if (!this.isBrowser || !getCachedFirebaseAuth()?.currentUser) return 'skipped';
    if (!navigator.onLine) { this.syncStatus.set('offline'); this.syncMessage.set('ئۆفلاین — لە IndexedDB پاشەکەوت کرا.'); return 'offline'; }
    const workspaceId = options?.workspaceId || DEFAULT_WORKSPACE_ID;
    this.syncStatus.set('syncing');
    try {
      const payload: Record<string, unknown> = {
        draftContent: JSON.stringify(bundle).slice(0, 490_000),
        activeChapter: bundle.title.slice(0, 400) || 'کتێبی بێ ناونیشان',
        projectName: bundle.title.slice(0, 280) || 'کتێبخانەی مام'
      };
      const expected = options?.forceOverwrite ? this.conflictRemoteRevision() ?? undefined : this.cloudRevision() ?? undefined;
      if (typeof expected === 'number') payload['expectedRevision'] = expected;
      const res = await fetch(`/api/workspace/${encodeURIComponent(workspaceId)}/save`, { method: 'POST', headers: await this.getRequestHeaders(true), body: JSON.stringify(payload) });
      if (res.status === 409) {
        const data = (await res.json().catch(() => ({}))) as { currentRevision?: number; workspace?: { draftContent?: string } };
        this.conflictRemoteRevision.set(typeof data.currentRevision === 'number' ? data.currentRevision : null);
        this.conflictRemoteBundle.set(this.parseBundle(data.workspace?.draftContent || ''));
        this.syncStatus.set('conflict'); this.syncMessage.set('⚠️ پێکدادانی وەشان لە هەور! لە پەنجەرەی هەژمار هەڵبژێرە.');
        return 'conflict';
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const updated = (await res.json()) as { revision?: number; lastSavedAt?: string };
      if (typeof updated.revision === 'number') this.cloudRevision.set(updated.revision);
      this.lastSyncedAt.set(updated.lastSavedAt || new Date().toISOString());
      this.conflictRemoteBundle.set(null); this.conflictRemoteRevision.set(null);
      this.syncStatus.set('synced'); this.syncMessage.set(`✅ هاوکات کرا لەگەڵ هەور (وەشانی #${updated.revision ?? 1}).`);
      return 'synced';
    } catch { this.syncStatus.set('error'); this.syncMessage.set('⚠️ لە هەور پاشەکەوت نەکرا؛ لە IndexedDB پارێزراوە.'); return 'offline'; }
  }

  clearConflict(): void {
    if (this.conflictRemoteRevision() !== null) this.cloudRevision.set(this.conflictRemoteRevision());
    this.conflictRemoteBundle.set(null); this.conflictRemoteRevision.set(null); this.syncStatus.set('synced');
  }

  private parseBundle(raw: string): CloudWorkspaceBundle | null {
    if (!raw.trim().startsWith('{')) return null;
    try {
      const obj = JSON.parse(raw) as Partial<CloudWorkspaceBundle>;
      return obj.schemaVersion === 1 && Array.isArray(obj.parts) ? (obj as CloudWorkspaceBundle) : null;
    } catch { return null; }
  }

  private mapAuthError(err: unknown): string {
    const code = String((err as { code?: string })?.code || '');
    if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return 'ئیمەیڵ یان وشەی نهێنی هەڵەیە.';
    if (code.includes('email-already-in-use')) return 'ئەم ئیمەیڵە پێشتر تۆمار کراوە.';
    if (code.includes('weak-password')) return 'وشەی نهێنی زۆر لاوازە (لانیکەم ٦ پیت).';
    if (code.includes('invalid-email')) return 'شێوەی ئیمەیڵەکە نادروستە.';
    if (code.includes('too-many-requests')) return 'هەوڵی زۆرت داوە؛ تکایە کەمێک دواتر هەوڵ بدەرەوە.';
    return 'کردارەکە سەرکەوتوو نەبوو. پەیوەندی ئینتەرنێت و زانیارییەکان بپشکنە.';
  }
}
