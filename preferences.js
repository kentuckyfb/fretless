export function readPreference(name, fallback) {
  try {
    return JSON.parse(localStorage.getItem('fretless-' + name)) ?? fallback;
  } catch {
    return fallback;
  }
}

export function writePreference(name, value) {
  try {
    localStorage.setItem('fretless-' + name, JSON.stringify(value));
  } catch {
    // Preferences and cached results remain available in this session.
  }
}

let tabDatabase;

function openTabDatabase() {
  if (!tabDatabase) {
    tabDatabase = new Promise((resolve, reject) => {
      const request = indexedDB.open('fretless-song-tabs', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('tabs');
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          tabDatabase = undefined;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch(error => {
      tabDatabase = undefined;
      throw error;
    });
  }
  return tabDatabase;
}

export async function songTabFile(key, file) {
  const db = await openTabDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('tabs', file === undefined ? 'readonly' : 'readwrite');
    const store = transaction.objectStore('tabs');
    const request = file === undefined ? store.get(key) : file === null ? store.delete(key) : store.put(file, key);
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}
