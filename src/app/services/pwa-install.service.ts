import { Injectable, PLATFORM_ID, inject, signal, computed } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

@Injectable({ providedIn: 'root' })
export class PwaInstallService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private deferredPrompt: BeforeInstallPromptEvent | null = null;

  readonly canInstallPrompt = signal<boolean>(false);
  readonly isInstalled = signal<boolean>(false);
  readonly isIOS = signal<boolean>(false);
  readonly showIosGuide = signal<boolean>(false);
  readonly isOnline = signal<boolean>(true);
  readonly showInstallTrigger = computed(
    () => !this.isInstalled() && (this.canInstallPrompt() || this.isIOS())
  );

  constructor() {
    if (!this.isBrowser) return;

    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    this.isInstalled.set(standalone);
    this.isIOS.set(/iphone|ipad|ipod/i.test(window.navigator.userAgent));
    this.isOnline.set(navigator.onLine);

    window.addEventListener('online', () => this.isOnline.set(true));
    window.addEventListener('offline', () => this.isOnline.set(false));

    window.addEventListener('beforeinstallprompt', (event: Event) => {
      event.preventDefault();
      this.deferredPrompt = event as BeforeInstallPromptEvent;
      this.canInstallPrompt.set(true);
    });

    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.canInstallPrompt.set(false);
      this.isInstalled.set(true);
      this.showIosGuide.set(false);
    });

    this.registerServiceWorker();
  }

  private registerServiceWorker(): void {
    if (!('serviceWorker' in navigator)) return;
    const hadController = Boolean(navigator.serviceWorker.controller);
    let hasReloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !hasReloaded) {
        hasReloaded = true;
        window.location.reload();
      }
    });
    const doRegister = () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((reg) => reg.update().catch((): void => undefined))
        .catch(() => {
          // Ignore registration failures in restricted preview frames
        });
    };
    if (document.readyState === 'complete') {
      doRegister();
    } else {
      window.addEventListener('load', doRegister, { once: true });
    }
  }

  async triggerInstall(): Promise<'accepted' | 'dismissed' | 'ios' | 'unavailable'> {
    if (this.deferredPrompt) {
      await this.deferredPrompt.prompt();
      const choice = await this.deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        this.deferredPrompt = null;
        this.canInstallPrompt.set(false);
        this.isInstalled.set(true);
      }
      return choice.outcome;
    }
    if (this.isIOS() && !this.isInstalled()) {
      this.showIosGuide.set(true);
      return 'ios';
    }
    return 'unavailable';
  }
}
