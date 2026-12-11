import { Injectable, signal } from '@angular/core';
import type { User } from 'firebase/auth';
import {
  ensureFirebaseLoaded,
  getCachedFirebaseAuth,
  safeObserveAuthState,
  setFirebaseSessionHint
} from '../firebase';

export interface ChapterSnapshot {
  timestamp: string;
  content: string;
  wordCount: number;
  trigger?: string;
  customSourcesOn?: boolean;
  fieldWorkOn?: boolean;
  customTOCOn?: boolean;
}

import { KurdishWordCounter } from '../helpers/kurdish-word-counter';

export function countKurdishWords(text: string | undefined | null): number {
  if (!text) return 0;
  return KurdishWordCounter.countWords(text, { excludeBibliography: true, excludeTitles: true });
}

export type { SubBranchItem, AxisItem } from '../domain/models';
import type { AxisItem } from '../domain/models';

export interface ChapterItem {
  id: number;
  title: string;
  wordCount: number;
  status: 'pending' | 'writing' | 'completed' | 'humanizing';
  content: string;
  academicNotes?: string;
  isViewOpen?: boolean;
  customTargetWords?: number;
  isLocked?: boolean;
  integrityHash?: string;
  snapshots?: ChapterSnapshot[];
  isEncryptedInVault?: boolean;
  customSourcesOn?: boolean;
  fieldWorkOn?: boolean;
  customTOCOn?: boolean;
  axes?: AxisItem[];
}

export interface SavedManuscript {
  id: string;
  userId: string;
  title: string;
  discipline: string;
  academicLevel: string;
  pages: number;
  chapters: {
    title: string;
    content: string;
    wordCount: number;
    academicNotes: string;
    isLocked?: boolean;
    integrityHash?: string;
    snapshots?: ChapterSnapshot[];
    isEncryptedInVault?: boolean;
  }[];
  createdAt?: {
    seconds: number;
    nanoseconds: number;
    secondsPassed?: number;
  };
}

export interface AcademicSource {
  id: string;
  userId: string;
  author: string;
  title: string;
  year: number;
  publisher: string;
  sourceType: 'book' | 'journal' | 'thesis' | 'manuscript';
  doi?: string;
  isbn?: string;
  claimText?: string;
  evidenceText?: string;
  pageNumber?: string | number;
  identityStatus?: 'verified' | 'unverified' | 'rejected';
  evidenceStatus?: 'verified' | 'unverified' | 'not_available';
  citationEligible?: boolean;
  isVerified: boolean;
  createdAt?: { seconds: number; nanoseconds?: number } | null;
}

@Injectable({
  providedIn: 'root'
})
export class Data {
  currentUser = signal<User | null>(null);
  historyList = signal<SavedManuscript[]>([]);
  isHistoryLoading = signal<boolean>(false);
  isFirebaseSaving = signal<boolean>(false);
  
  sourcesList = signal<AcademicSource[]>([]);
  isSourcesLoading = signal<boolean>(false);

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        safeObserveAuthState((user) => {
          this.currentUser.set(user);
          if (user) {
            this.fetchHistory();
            this.fetchSources();
          } else {
            this.historyList.set([]);
            this.sourcesList.set([]);
            this.loadLocalFallback();
            this.loadLocalSourcesFallback();
          }
        });
      } catch (err) {
        console.warn('Data service auth observer fallback:', err);
        this.loadLocalFallback();
        this.loadLocalSourcesFallback();
      }
    }
  }

  // Load fallback cache for offline or guest mode
  loadLocalFallback() {
    try {
      const localList = JSON.parse(localStorage.getItem('local_manuscripts_backup') || '[]');
      this.historyList.set(localList);
    } catch (err) {
      console.warn('Failed to load local backup from storage:', err);
    }
  }

  // Load fallback for local sources in offline/guest mode
  loadLocalSourcesFallback() {
    try {
      const localSources = JSON.parse(localStorage.getItem('local_sources_backup') || '[]');
      this.sourcesList.set(localSources);
    } catch (err) {
      console.warn('Failed to load local sources from storage:', err);
    }
  }

  // Google Sign-In helper using Firebase auth popup
  async loginWithGoogle(): Promise<User | null> {
    try {
      const { auth, authMod, googleAuthProvider } = await ensureFirebaseLoaded();
      const result = await authMod.signInWithPopup(auth, googleAuthProvider);
      setFirebaseSessionHint(true);
      return result.user;
    } catch (err: unknown) {
      console.error('Login error:', err);
      throw new Error('سەرکەوتوو نەبوو لە چوونەژوورەوە بە ئەکاونتی گووگڵ؛ تکایە دووبارە تاقی بکەرەوە.');
    }
  }

  // Sign-Out
  async logout(): Promise<void> {
    try {
      const authObj = getCachedFirebaseAuth();
      if (authObj) {
        const { authMod } = await ensureFirebaseLoaded();
        await authMod.signOut(authObj);
      }
      setFirebaseSessionHint(false);
    } catch (err: unknown) {
      console.error('Logout error:', err);
      throw err;
    }
  }

  // Read saved manuscripts from Firestore / Local Fallback
  async fetchHistory() {
    const user = this.currentUser();
    this.isHistoryLoading.set(true);
    const path = 'refinements';
    
    try {
      if (user) {
        const { db, firestoreMod } = await ensureFirebaseLoaded();
        const q = firestoreMod.query(
          firestoreMod.collection(db, path),
          firestoreMod.where('userId', '==', user.uid)
        );
        const querySnapshot = await firestoreMod.getDocs(q);
        const list: SavedManuscript[] = [];
        querySnapshot.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...docSnap.data() } as SavedManuscript);
        });
        list.sort((a, b) => {
          const timeA = b.createdAt?.seconds || 0;
          const timeB = a.createdAt?.seconds || 0;
          return timeA - timeB;
        });
        this.historyList.set(list);
        
        // Cache in local storage as a fallback
        try {
          localStorage.setItem('local_manuscripts_backup', JSON.stringify(list.slice(0, 20)));
        } catch (storageErr) {
          console.warn('Failed to update local cache:', storageErr);
        }
      } else {
        this.loadLocalFallback();
      }
    } catch (error) {
      console.warn('Firestore fetchHistory failed, fallback to local storage cache:', error);
      this.loadLocalFallback();
    } finally {
      this.isHistoryLoading.set(false);
    }
  }

  // Backup entire book metadata structure into Firestore and Local Cache
  async saveManuscriptToCloud(title: string, discipline: string, academicLevel: string, size: number, chapters: ChapterItem[]) {
    const user = this.currentUser();
    this.isFirebaseSaving.set(true);
    const path = 'refinements';
    const uniqueId = `local_${Date.now()}`;
    
    const payloadForStorage = {
      id: uniqueId,
      userId: user ? user.uid : 'anonymous',
      title,
      discipline,
      academicLevel,
      pages: size,
      chapters: chapters.map(c => ({
        title: c.title,
        content: c.content,
        wordCount: countKurdishWords(c.content),
        academicNotes: c.academicNotes || '',
        isLocked: c.isLocked || false,
        integrityHash: c.integrityHash || '',
        snapshots: c.snapshots || [],
        isEncryptedInVault: c.isEncryptedInVault || false
      })),
      createdAt: { seconds: Math.floor(Date.now() / 1000) }
    };

    // Always back up locally first so data is never lost, even if offline or authenticated
    try {
      const localList = JSON.parse(localStorage.getItem('local_manuscripts_backup') || '[]');
      localList.unshift(payloadForStorage);
      localStorage.setItem('local_manuscripts_backup', JSON.stringify(localList.slice(0, 20)));
    } catch (storageErr) {
      console.warn('Failed to backup manuscript to local storage:', storageErr);
    }

    if (user) {
      try {
        const { db, firestoreMod } = await ensureFirebaseLoaded();
        const docId = firestoreMod.doc(firestoreMod.collection(db, path)).id;
        const docRef = firestoreMod.doc(db, path, docId);

        const payload = {
          userId: user.uid,
          title,
          discipline,
          academicLevel,
          pages: size,
          chapters: chapters.map(c => ({
            title: c.title,
            content: c.content,
            wordCount: countKurdishWords(c.content),
            academicNotes: c.academicNotes || '',
            isLocked: c.isLocked || false,
            integrityHash: c.integrityHash || '',
            snapshots: c.snapshots || [],
            isEncryptedInVault: c.isEncryptedInVault || false
          })),
          createdAt: firestoreMod.serverTimestamp()
        };

        await firestoreMod.setDoc(docRef, payload);
        await this.fetchHistory();
      } catch (error) {
        console.warn('Firestore database write failed gracefully/silently (quota or offline limits):', error);
      } finally {
        this.isFirebaseSaving.set(false);
      }
    } else {
      // Refresh local list to show the new item
      this.isFirebaseSaving.set(false);
      await this.fetchHistory();
    }
  }

  // Delete history entry cleanly
  async deleteHistoryItem(id: string, event?: Event) {
    if (event) {
      event.stopPropagation();
    }
    
    // Always filter out from local storage list
    try {
      const localList = JSON.parse(localStorage.getItem('local_manuscripts_backup') || '[]');
      const updatedLocal = localList.filter((item: SavedManuscript) => item.id !== id);
      localStorage.setItem('local_manuscripts_backup', JSON.stringify(updatedLocal));
    } catch (storageErr) {
      console.warn('Failed to delete history item from localStorage:', storageErr);
    }

    // Update list in active UI state immediately for responsive feedback
    this.historyList.update(list => list.filter(item => item.id !== id));

    // If it is a local-only document, we are done
    if (id.startsWith('local_')) {
      return;
    }

    try {
      const { db, firestoreMod } = await ensureFirebaseLoaded();
      await firestoreMod.deleteDoc(firestoreMod.doc(db, 'refinements', id));
    } catch (error) {
      console.warn('Firestore database delete failed gracefully/silently:', error);
    }
  }

  // Fetch verified academic sources
  async fetchSources() {
    const user = this.currentUser();
    if (!user) {
      this.loadLocalSourcesFallback();
      return;
    }

    this.isSourcesLoading.set(true);
    try {
      const { db, firestoreMod } = await ensureFirebaseLoaded();
      const q = firestoreMod.query(
        firestoreMod.collection(db, 'sources'),
        firestoreMod.where('userId', '==', user.uid)
      );
      const querySnapshot = await firestoreMod.getDocs(q);
      const list: AcademicSource[] = [];
      querySnapshot.forEach((docSnap) => {
        const data = docSnap.data();
        list.push({
          id: docSnap.id,
          userId: data['userId'] || '',
          author: data['author'] || '',
          title: data['title'] || '',
          year: Number(data['year']) || 0,
          publisher: data['publisher'] || '',
          sourceType: data['sourceType'] || 'book',
          doi: data['doi'] || '',
          isbn: data['isbn'] || '',
          claimText: typeof data['claimText'] === 'string' ? data['claimText'] : undefined,
          evidenceText: typeof data['evidenceText'] === 'string' ? data['evidenceText'] : undefined,
          pageNumber: typeof data['pageNumber'] === 'number' || typeof data['pageNumber'] === 'string'
            ? data['pageNumber']
            : undefined,
          identityStatus: ['verified', 'unverified', 'rejected'].includes(data['identityStatus'])
            ? data['identityStatus']
            : undefined,
          evidenceStatus: ['verified', 'unverified', 'not_available'].includes(data['evidenceStatus'])
            ? data['evidenceStatus']
            : undefined,
          citationEligible: data['citationEligible'] === true,
          isVerified: data['isVerified'] === true,
          createdAt: data['createdAt'] || null
        });
      });
      
      // Save local backup in case user goes offline later
      try {
        localStorage.setItem('local_sources_backup', JSON.stringify(list));
      } catch (e) {
        console.warn('LocalStorage save failed:', e);
      }
      
      this.sourcesList.set(list);
    } catch (error) {
      console.warn('Failed to fetch academic sources from cloud, loading local backup:', error);
      this.loadLocalSourcesFallback();
    } finally {
      this.isSourcesLoading.set(false);
    }
  }

  // Save new academic source (cloud + offline backup fallback)
  async saveSourceToCloud(source: Omit<AcademicSource, 'id' | 'userId'>) {
    const user = this.currentUser();
    const id = 'source_' + Date.now();
    const userId = user ? user.uid : 'guest';

    const newSource: AcademicSource = {
      ...source,
      id,
      userId,
      createdAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 }
    };

    // 1. Instantly update local list for optimal UI response
    this.sourcesList.update(list => [newSource, ...list]);

    // 2. Persist to local storage backup
    try {
      const localSources = JSON.parse(localStorage.getItem('local_sources_backup') || '[]');
      localStorage.setItem('local_sources_backup', JSON.stringify([newSource, ...localSources]));
    } catch (e) {
      console.warn('LocalStorage save failed:', e);
    }

    // 3. If online/logged in, sync to Firestore
    if (user) {
      this.isFirebaseSaving.set(true);
      try {
        const { db, firestoreMod } = await ensureFirebaseLoaded();
        const docRef = firestoreMod.doc(firestoreMod.collection(db, 'sources'));
        const payload = {
          userId,
          author: source.author,
          title: source.title,
          year: Number(source.year),
          publisher: source.publisher,
          sourceType: source.sourceType,
          doi: source.doi || '',
          isbn: source.isbn || '',
          claimText: source.claimText || '',
          evidenceText: source.evidenceText || '',
          pageNumber: source.pageNumber ?? null,
          identityStatus: 'unverified',
          evidenceStatus: 'not_available',
          citationEligible: false,
          // Newly entered sources are unverified until authoritative verification succeeds.
          isVerified: false,
          createdAt: firestoreMod.serverTimestamp()
        };
        await firestoreMod.setDoc(docRef, payload);
        await this.fetchSources(); // Refresh to get the actual server doc IDs
      } catch (error) {
        console.warn('Firestore source save failed gracefully/silently (quota or offline limits):', error);
      } finally {
        this.isFirebaseSaving.set(false);
      }
    }
  }

  // Delete verified source cleanly
  async deleteSource(id: string) {
    // 1. Update UI state instantly
    this.sourcesList.update(list => list.filter(item => item.id !== id));

    // 2. Remove from local storage backup
    try {
      const localSources = JSON.parse(localStorage.getItem('local_sources_backup') || '[]');
      const updatedLocal = localSources.filter((item: AcademicSource) => item.id !== id);
      localStorage.setItem('local_sources_backup', JSON.stringify(updatedLocal));
    } catch (storageErr) {
      console.warn('Failed to delete source from localStorage:', storageErr);
    }

    // 3. If it is a guest/local source, we're done
    if (id.startsWith('source_')) {
      return;
    }

    // 4. Sync delete to cloud
    try {
      const { db, firestoreMod } = await ensureFirebaseLoaded();
      await firestoreMod.deleteDoc(firestoreMod.doc(db, 'sources', id));
    } catch (error) {
      console.warn('Firestore source delete failed gracefully/silently:', error);
    }
  }
}
