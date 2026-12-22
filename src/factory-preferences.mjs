// Each open document observes epochs independently, even when tabs share storage.
// A reload rebuilds renderer, camera, audio and controls from shipped defaults.
const marker = 'cart-factory-reset';
const preferences = ['cart-crane-view', 'cart-volume', 'cart-music-volume'];
export function factoryResetObserver(storage) {
  let seen;
  try { seen = storage.getItem(marker); } catch { return () => false; }
  return id => {
    if (typeof id !== 'string' || !id || seen === id) return false;
    seen = id;
    try {
      if (storage.getItem(marker) !== id) {
        for (const key of preferences) storage.removeItem(key);
        storage.setItem(marker, id);
      }
      return true;
    } catch { return false; } // Never enter a reload loop if storage is denied.
  };
}
