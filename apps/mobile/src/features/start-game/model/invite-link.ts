/** Keeps the secret in the fragment so it is absent from the initial HTTP request. */
export function createInviteLink(id: string, token: string, webUrl: string | null): string {
  const base = webUrl ? webUrl.replace(/\/$/, "") : "sudoku://";
  return base + "/game/" + encodeURIComponent(id) + "#invite=" + token;
}

export function inviteFromUrl(url: string | null, id: string): string | null {
  if (!url || !url.split(/[?#]/, 1)[0].endsWith("/game/" + encodeURIComponent(id))) return null;
  const token = /(?:#|[?&])invite=([A-Za-z0-9_-]{43})(?:&|$)/.exec(url);
  return token?.[1] ?? null;
}

/** Allows joining from a copied invite when the phone cannot open the link directly. */
export function parseInviteLink(input: string): { id: string; invite: string } | null {
  try {
    const url = new URL(input.trim());
    if (!["sudoku:", "https:", "http:"].includes(url.protocol)) return null;
    const match = /^\/game\/([^/]+)$/.exec(url.pathname);
    const invite = /^#invite=([A-Za-z0-9_-]{43})$/.exec(url.hash)?.[1];
    if (!match || !invite) return null;
    const id = decodeURIComponent(match[1]);
    return id ? { id, invite } : null;
  } catch {
    return null;
  }
}
