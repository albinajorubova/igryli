export function parseServerAddress(input: string): string | null {
  try {
    const url = new URL(input.trim());
    if (url.protocol === "https:" && !url.username && !url.password &&
      url.pathname === "/" && !url.search && !url.hash) return url.origin;
  } catch { /* Invalid URL. */ }
  return null;
}

export function gameStorageKey(key: string, origin: string, legacyOrigin: string | null): string {
  if (origin === legacyOrigin) return key;
  // SecureStore keys accept digits and letters, but reject punctuation such as ":" and "/".
  const scope = Array.from(origin, (character) => character.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  return `server-${scope}-${key}`;
}
