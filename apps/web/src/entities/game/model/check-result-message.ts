import type { CheckGameResult } from "@sudoku/shared";

export type MessageTone = "info" | "error" | "success";

export function checkResultTone(result: CheckGameResult): MessageTone {
  if (result.isCorrect) return "success";
  if (result.hasConflicts || result.incorrectCells.length > 0 || result.isComplete) return "error";
  return "info";
}

export function checkResultMessage(result: CheckGameResult): string {
  if (result.isCorrect) return "Готово. Сетка собрана верно.";
  if (result.hasConflicts) return "Есть повторы в строке, столбце или квадрате.";
  if (result.incorrectCells.length > 0) return "Есть неверные цифры.";
  if (!result.isComplete) return "Введённые цифры верны, но ещё есть пустые клетки.";
  return "Сетка заполнена, но решение неверное.";
}
