import { ensureFirebaseLoaded, getCachedFirebaseAuth } from '../app/firebase';

/**
 * Saves academic data securely into Firestore under the given collection.
 * Includes local storage fallbacks for offline resilience.
 */
export async function saveAcademicData(collectionPath: string, data: Record<string, unknown>): Promise<void> {
  let uid = getCachedFirebaseAuth()?.currentUser?.uid || undefined;
  try {
    const { auth, db, firestoreMod } = await ensureFirebaseLoaded();
    uid = auth.currentUser?.uid || uid;
    const docRefId = firestoreMod.doc(firestoreMod.collection(db, collectionPath)).id;
    const docRef = firestoreMod.doc(db, collectionPath, docRefId);

    const payload = {
      ...data,
      ...(uid ? { userId: uid } : {}),
      createdAt: firestoreMod.serverTimestamp()
    };

    await firestoreMod.setDoc(docRef, payload);
    console.log(`سەرکەوتوو: داتا پاشەکەوتکرا لە کۆکراوەی '${collectionPath}' بە ناسنامەی ${docRefId}`);
  } catch (error) {
    console.error('هەڵە لە پاشەکەوتکردنی داتا لە داتابەیس:', error);
    
    // Offline resilience fallback using browser local storage & IndexedDB
    if (typeof window !== 'undefined') {
      try {
        const fallbackKey = `local_fallback_${collectionPath}`;
        const existingData = JSON.parse(localStorage.getItem(fallbackKey) || '[]');
        existingData.unshift({
          ...data,
          ...(uid ? { userId: uid } : {}),
          processedAt: new Date().toISOString()
        });
        localStorage.setItem(fallbackKey, JSON.stringify(existingData.slice(0, 100)));
        console.log('داتاکان بە شێوازێکی خۆجێیی پاشەکەوتکران لەسەر وێبگەڕ وەک یەدەگ.');
      } catch (localErr) {
        console.warn('LocalStorage پڕ بووەتەوە، دروستکردنی پاشەکەوتی شوێنپێگر لە IndexedDB:', localErr);
        try {
          if ('indexedDB' in window) {
            const req = window.indexedDB.open('AcademicKurdishThesisDB', 1);
            req.onsuccess = (e: any) => {
              const idb = e.target.result;
              if (idb.objectStoreNames.contains('large_cache')) {
                const tx = idb.transaction(['large_cache'], 'readwrite');
                tx.objectStore('large_cache').put({
                  key: `fallback_${collectionPath}_${Date.now()}`,
                  data,
                  updatedAt: new Date().toISOString()
                });
                console.log('داتاکان لە IndexedDB بە سەرکەوتوویی پاشەکەوت کران.');
              }
            };
          }
        } catch (idbErr) {
          console.error('نەتوانرا داتا لۆکاڵی پاشەکەوت بکرێت لە IndexedDB:', idbErr);
        }
      }
    }
  }
}
