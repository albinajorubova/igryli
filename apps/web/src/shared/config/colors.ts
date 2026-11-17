export const colors = {
  bg: "#f3efe6",
  surface: "#fffdf8",
  ink: "#1c1916",
  muted: "#6b645b",
  line: "#d8d0c4",
  lineStrong: "#1c1916",
  accent: "#2c6e63",
  accentSoft: "#dceee8",
  given: "#1c1916",
  user: "#2c6e63",
  selected: "#dceee8",
  related: "#f1ebe0",
  same: "#cfe4de",
  danger: "#b42318",
  dangerSoft: "#f8e4e1",
  success: "#1f6b43",
  successSoft: "#dcefe4",
} as const;

export type ColorToken = keyof typeof colors;
export type ColorValue = (typeof colors)[ColorToken];
