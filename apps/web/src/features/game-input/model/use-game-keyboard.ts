import { onMounted, onUnmounted } from "vue";
import { DIGITS, EMPTY, type CellValue } from "@sudoku/shared";
import { useGameStore } from "@/entities/game";

type KeyAction = { type: "value"; value: CellValue } | { type: "move"; row: number; col: number };

const moves: Record<string, readonly [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

export function gameKeyAction(key: string): KeyAction | null {
  const digit = DIGITS.find((value) => String(value) === key);
  if (digit) return { type: "value", value: digit };
  if (key === "Backspace" || key === "Delete" || key === "0") return { type: "value", value: EMPTY };
  const move = moves[key];
  return move ? { type: "move", row: move[0], col: move[1] } : null;
}

export function useGameKeyboard(): void {
  const store = useGameStore();

  function onKeydown(event: KeyboardEvent): void {
    const target = event.target;
    if (target instanceof HTMLElement && (target.matches("input, textarea, select") || target.closest("dialog[open]") || target.isContentEditable)) return;
    const action = gameKeyAction(event.key);
    if (!action) return;
    if (action.type === "value") {
      void store.setValue(action.value);
    } else {
      event.preventDefault();
      store.moveSelection(action.row, action.col);
    }
  }

  onMounted(() => window.addEventListener("keydown", onKeydown));
  onUnmounted(() => window.removeEventListener("keydown", onKeydown));
}
