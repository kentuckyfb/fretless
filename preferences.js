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
