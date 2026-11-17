import { colors } from "./colors";
import { fontSizes } from "./font-sizes";
import { fonts } from "./fonts";

function toKebab(value: string): string {
  return value.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase();
}

function setVars(prefix: string, record: Record<string, string>): void {
  const root = document.documentElement;

  for (const [key, value] of Object.entries(record)) {
    root.style.setProperty(`--${prefix}-${toKebab(key)}`, value);
  }
}

export function applyDesignTokens(): void {
  setVars("color", colors);
  setVars("font", fonts);
  setVars("font-size", fontSizes);
}
