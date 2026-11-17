import type { CheckGameResult } from "@sudoku/shared";

export function checkResultMessage(result: CheckGameResult): string {
  if (result.isCorrect) return "Готово. Сетка собрана верно.";
  if (result.hasConflicts) return "Есть повторы в строке, столбце или квадрате.";
  if (result.incorrectCells.length > 0) return "Есть неверные цифры.";
  if (!result.isComplete) return "Введённые цифры верны, но ещё есть пустые клетки.";
  return "Сетка заполнена, но решение неверное.";
}
