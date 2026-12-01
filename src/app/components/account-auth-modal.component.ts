import { Component, ChangeDetectionStrategy, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import type { CloudSyncState, DailyQuotaStatus } from '../services/cloud-workspace-sync.service';

@Component({
  selector: 'app-account-auth-modal',
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div dir="rtl" role="dialog" aria-modal="true" aria-label="هەژمار و هاوکاتکردنی هەور"
         class="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div class="bg-slate-900 border border-emerald-500/40 rounded-3xl max-w-md w-full p-4 sm:p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto">
        <div class="flex items-center justify-between border-b border-slate-800 pb-3 gap-2">
          <h3 class="text-base font-bold text-emerald-300 flex items-center gap-2 min-w-0">
            <span class="material-icons shrink-0">cloud_sync</span>
            <span class="truncate">هەژمار و هاوکاتکردنی هەور</span>
          </h3>
          <button type="button" (click)="closeModal.emit()" aria-label="داخستنی پەنجەرەی هەژمار"
                  class="min-w-[40px] min-h-[40px] rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 flex items-center justify-center">
            ✕
          </button>
        </div>

        @if (quota(); as q) {
          <div class="p-3 rounded-2xl bg-slate-950 border border-slate-800 text-xs flex items-center justify-between gap-2">
            <span class="text-slate-300">کۆتای وشەی ڕۆژانە ({{ q.scope === 'user' ? 'ئەکاونت' : 'میوان' }}):</span>
            <span class="font-mono font-bold text-amber-300">{{ q.remainingWords | number }} / {{ q.dailyLimitWords | number }} وشە</span>
          </div>
        }

        @if (authError()) {
          <div class="p-3 rounded-xl bg-rose-950/60 border border-rose-500/50 text-xs text-rose-200 leading-5">
            {{ authError() }}
          </div>
        }
        @if (authNotice()) {
          <div class="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/50 text-xs text-emerald-200 leading-5">
            {{ authNotice() }}
          </div>
        }

        @if (!isSignedIn()) {
          <div class="flex gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
            <button type="button" (click)="authMode.set('signin')"
                    class="flex-1 min-h-[38px] rounded-lg text-xs font-bold transition"
                    [class.bg-emerald-600]="authMode() === 'signin'"
                    [class.text-white]="authMode() === 'signin'"
                    [class.text-slate-400]="authMode() !== 'signin'">
              چوونەژوورەوە
            </button>
            <button type="button" (click)="authMode.set('signup')"
                    class="flex-1 min-h-[38px] rounded-lg text-xs font-bold transition"
                    [class.bg-emerald-600]="authMode() === 'signup'"
                    [class.text-white]="authMode() === 'signup'"
                    [class.text-slate-400]="authMode() !== 'signup'">
              دروستکردنی هەژمار
            </button>
          </div>

          <div class="space-y-3">
            <div>
              <label for="mam-auth-email" class="block text-xs font-bold text-slate-300 mb-1">ئیمەیڵ:</label>
              <input id="mam-auth-email" type="email" autocomplete="email" [value]="email()" (input)="onEmailInput($event)"
                     placeholder="name@example.com" dir="ltr"
                     class="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:border-emerald-500 focus:outline-none" />
            </div>
            <div>
              <label for="mam-auth-pass" class="block text-xs font-bold text-slate-300 mb-1">وشەی نهێنی:</label>
              <input id="mam-auth-pass" type="password" autocomplete="current-password" [value]="password()" (input)="onPasswordInput($event)"
                     placeholder="لانیکەم ٦ پیت" dir="ltr"
                     class="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:border-emerald-500 focus:outline-none" />
            </div>
            <button type="button" (click)="submitCredentials()" [disabled]="authLoading()"
                    class="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition disabled:opacity-50">
              {{ authLoading() ? 'چاوەڕێ بە...' : (authMode() === 'signin' ? 'چوونەژوورەوە و چالاککردنی هەور' : 'تۆمارکردن و ناردنی ئیمەیڵی پشتڕاستکردنەوە') }}
            </button>
            <p class="text-[11px] text-slate-400 leading-5">
              تێبینی: هەموو کارەکانت بێ هەژماریش بە شێوەی ئۆفلاین لە بیرگەی IndexedDB ـی ئامێرەکەت پارێزراون.
            </p>
          </div>
        } @else {
          <div class="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="text-xs font-bold text-white truncate" dir="ltr">{{ userEmail() }}</div>
                <div class="text-[11px] mt-0.5"
                     [class.text-emerald-400]="isEmailVerified()"
                     [class.text-amber-300]="!isEmailVerified()">
                  {{ isEmailVerified() ? '✅ ئیمەیڵ پشتڕاستکراوەتەوە' : '⚠️ ئیمەیڵ هێشتا پشتڕاست نەکراوەتەوە' }}
                </div>
              </div>
              <span class="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono">
                Rev #{{ cloudRevision() ?? 0 }}
              </span>
            </div>

            @if (!isEmailVerified()) {
              <div class="p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/40 text-[11px] text-amber-200 space-y-2">
                <p>بۆ پاراستنی داتاکانت لە Firestore (یاسای isVerifiedUser)، تکایە بەستەری پشتڕاستکردنەوە لە ئیمەیڵەکەت بکەرەوە.</p>
                <div class="flex flex-wrap gap-2">
                  <button type="button" (click)="resendVerification.emit()" [disabled]="authLoading()"
                          class="min-h-[34px] px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold">
                    ناردنەوەی ئیمەیڵ
                  </button>
                  <button type="button" (click)="refreshVerification.emit()" [disabled]="authLoading()"
                          class="min-h-[34px] px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold">
                    نوێکردنەوەی دۆخ
                  </button>
                </div>
              </div>
            }

            <div class="text-[11px] text-slate-300 leading-5">
              <div>دۆخی هاوکاتکردن: <strong class="text-emerald-300">{{ syncMessage() }}</strong></div>
              @if (lastSyncedAt()) {
                <div class="text-slate-400 mt-0.5">دوایین هاوکاتکردن: {{ lastSyncedAt() }}</div>
              }
            </div>

            @if (hasConflict()) {
              <div class="p-3 rounded-xl bg-rose-950/50 border border-rose-500/50 space-y-2 text-[11px] text-rose-200">
                <div class="font-bold">⚠️ پێکدادانی وەشان (Revision Conflict)</div>
                <p>وەشانی ناو هەور نوێترە لە گۆڕانکارییە ناوخۆییەکان. کامیان هەڵدەبژێریت؟</p>
                <div class="flex flex-wrap gap-2">
                  <button type="button" (click)="acceptCloudConflict.emit()"
                          class="min-h-[36px] px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold">
                    وەرگرتنی وەشانی هەور
                  </button>
                  <button type="button" (click)="forcePushConflict.emit()"
                          class="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold">
                    سەپاندنی وەشانی ناوخۆیی
                  </button>
                </div>
              </div>
            }

            <div class="grid grid-cols-2 gap-2 pt-1">
              <button type="button" (click)="syncPush.emit()" [disabled]="syncStatus() === 'syncing'"
                      class="min-h-[40px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-50">
                <span class="material-icons text-sm">cloud_upload</span><span>پاشەکەوت بۆ هەور</span>
              </button>
              <button type="button" (click)="syncPull.emit()" [disabled]="syncStatus() === 'syncing'"
                      class="min-h-[40px] px-3 py-2 rounded-xl bg-sky-700 hover:bg-sky-600 text-white text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-50">
                <span class="material-icons text-sm">cloud_download</span><span>هێنان لە هەور</span>
              </button>
            </div>
          </div>

          <button type="button" (click)="signOutRequested.emit()" [disabled]="authLoading()"
                  class="w-full min-h-[40px] rounded-xl bg-slate-800 hover:bg-rose-700 text-slate-200 hover:text-white text-xs font-bold transition">
            چوونەدەرەوە لە هەژمار
          </button>
        }
      </div>
    </div>
  `
})
export class AccountAuthModalComponent {
  isSignedIn = input.required<boolean>();
  isEmailVerified = input.required<boolean>();
  userEmail = input.required<string>();
  authLoading = input.required<boolean>();
  authError = input.required<string>();
  authNotice = input.required<string>();
  syncStatus = input.required<CloudSyncState>();
  syncMessage = input.required<string>();
  lastSyncedAt = input.required<string>();
  cloudRevision = input.required<number | null>();
  hasConflict = input.required<boolean>();
  quota = input.required<DailyQuotaStatus | null>();

  signInSubmitted = output<{ email: string; password: string }>();
  signUpSubmitted = output<{ email: string; password: string }>();
  resendVerification = output<void>();
  refreshVerification = output<void>();
  syncPush = output<void>();
  syncPull = output<void>();
  acceptCloudConflict = output<void>();
  forcePushConflict = output<void>();
  signOutRequested = output<void>();
  closeModal = output<void>();

  authMode = signal<'signin' | 'signup'>('signin');
  email = signal<string>('');
  password = signal<string>('');

  onEmailInput(event: Event): void {
    const el = event.target as HTMLInputElement | null;
    if (el) this.email.set(el.value);
  }

  onPasswordInput(event: Event): void {
    const el = event.target as HTMLInputElement | null;
    if (el) this.password.set(el.value);
  }

  submitCredentials(): void {
    const payload = { email: this.email(), password: this.password() };
    if (this.authMode() === 'signin') this.signInSubmitted.emit(payload);
    else this.signUpSubmitted.emit(payload);
  }
}
