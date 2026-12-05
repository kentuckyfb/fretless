(() => {
  const storageKey = 'fretless-theme';
  const themeColors = new Map([
    ['phosphor', '#141a19'],
    ['pixel', '#0b1328'],
    ['silver', '#262c32'],
    ['minimal', '#111216'],
  ]);
  let saved;
  try {
    saved = localStorage.getItem(storageKey);
  } catch {
    // The theme picker also works when browser storage is unavailable.
  }

  const root = document.documentElement;
  const browserColor = document.querySelector('meta[name="theme-color"]');
  function apply(theme) {
    root.dataset.theme = theme;
    browserColor.content = themeColors.get(theme);
  }

  apply(themeColors.has(saved) ? saved : 'phosphor');
  document.addEventListener('DOMContentLoaded', () => {
    const picker = document.getElementById('app-theme');
    picker.value = root.dataset.theme;
    picker.addEventListener('change', () => {
      if (!themeColors.has(picker.value)) return;
      apply(picker.value);
      try {
        localStorage.setItem(storageKey, picker.value);
      } catch {
        // Storage is only needed to remember the choice after reload.
      }
    });
  });
})();
