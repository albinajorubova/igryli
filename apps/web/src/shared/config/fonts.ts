export const fonts = {
  sans: '"IBM Plex Sans", "Segoe UI", sans-serif',
  mono: '"IBM Plex Mono", ui-monospace, monospace',
} as const;

export type FontToken = keyof typeof fonts;
export type FontValue = (typeof fonts)[FontToken];
