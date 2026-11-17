export const fontSizes = {
  xs: "12px",
  sm: "14px",
  md: "16px",
  lg: "20px",
  xl: "28px",
  display: "40px",
  cell: "clamp(18px, 3.4vw, 26px)",
} as const;

export type FontSizeToken = keyof typeof fontSizes;
export type FontSizeValue = (typeof fontSizes)[FontSizeToken];
