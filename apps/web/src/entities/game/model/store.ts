import { defineStore } from "pinia";
import { computed, ref } from "vue";
import {
  cloneBoard,
  EMPTY,
  findConflicts,
  isGivenCell,
  SIZE,
  type Board,
  type CellValue,
  type Difficulty,
  type GameDto,
  type Position,
} from "@sudoku/shared";
import { gameApi } from "@/shared/api/game";

export const useGameStore = defineStore("game", () => {
  const game = ref<GameDto | null>(null);
  const selected = ref<Position | null>(null);
  const status = ref<"idle" | "loading" | "ready" | "error">("idle");
  const message = ref("");
  const saving = ref(false);
  let pendingBoard: Board | null = null;

  const conflicts = computed(() => (game.value ? findConflicts(game.value.board) : []));
  const selectedValue = computed(() => {
    if (!game.value || !selected.value) {
      return EMPTY;
    }
    return game.value.board[selected.value.row][selected.value.col];
  });

  async function start(difficulty: Difficulty): Promise<string> {
    status.value = "loading";
    message.value = "";
    const created = await gameApi.create(difficulty);
    game.value = created;
    selected.value = null;
    status.value = "ready";
    return created.id;
  }

  async function load(id: string): Promise<void> {
    status.value = "loading";
    message.value = "";
    game.value = await gameApi.get(id);
    selected.value = null;
    status.value = "ready";
  }

  function select(position: Position): void {
    selected.value = position;
  }

  async function setValue(value: CellValue): Promise<void> {
    if (!game.value || !selected.value) {
      return;
    }
    if (isGivenCell(game.value.puzzle, selected.value.row, selected.value.col)) {
      return;
    }

    const next = cloneBoard(game.value.board);
    next[selected.value.row][selected.value.col] = value;
    game.value = { ...game.value, board: next };
    message.value = "";
    await persist(next);
  }

  async function reset(): Promise<void> {
    if (!game.value) {
      return;
    }
    const next = cloneBoard(game.value.puzzle);
    game.value = { ...game.value, board: next, isComplete: false };
    message.value = "";
    await persist(next);
  }

  async function check(): Promise<void> {
    if (!game.value) {
      return;
    }

    const result = await gameApi.check(game.value.id, game.value.board);

    if (result.isCorrect) {
      game.value = { ...game.value, isComplete: true };
      message.value = "Готово. Сетка собрана верно.";
      return;
    }

    if (result.hasConflicts) {
      message.value = "Есть повторы в строке, столбце или квадрате.";
      return;
    }

    if (!result.isComplete) {
      message.value = "Ещё есть пустые клетки.";
      return;
    }

    message.value = "Сетка заполнена, но решение неверное.";
  }

  function moveSelection(deltaRow: number, deltaCol: number): void {
    const current = selected.value ?? { row: 0, col: 0 };
    selected.value = {
      row: clamp(current.row + deltaRow, 0, SIZE - 1),
      col: clamp(current.col + deltaCol, 0, SIZE - 1),
    };
  }

  async function persist(board: Board): Promise<void> {
    pendingBoard = board;
    if (saving.value) {
      return;
    }

    saving.value = true;
    try {
      while (pendingBoard && game.value) {
        const toSave = pendingBoard;
        pendingBoard = null;
        game.value = await gameApi.save(game.value.id, toSave);
      }
    } finally {
      saving.value = false;
    }
  }

  return {
    game,
    selected,
    selectedValue,
    status,
    message,
    conflicts,
    start,
    load,
    select,
    setValue,
    reset,
    check,
    moveSelection,
  };
});

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
