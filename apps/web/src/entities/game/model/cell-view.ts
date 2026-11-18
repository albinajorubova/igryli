import {
  BOX,
  EMPTY,
  SIZE,
  isGivenCell,
  relatedTo,
  type CellValue,
  type CheckGameResult,
  type ConflictMap,
  type GameDto,
  type Position,
} from "@sudoku/shared";

export type CellView = {
  value: CellValue;
  given: boolean;
  selected: boolean;
  related: boolean;
  same: boolean;
  conflict: boolean;
  correct: boolean;
  incorrect: boolean;
  thickRight: boolean;
  thickBottom: boolean;
};

type CellViewState = {
  selected: Position | null;
  conflicts: ConflictMap;
  markedCells: CheckGameResult | null;
};

function contains(cells: Position[] | undefined, position: Position): boolean {
  return cells?.some((cell) => cell.row === position.row && cell.col === position.col) ?? false;
}

/** Builds display properties without changing the board or game state. */
export function cellView(game: GameDto, position: Position, state: CellViewState): CellView {
  const { row, col } = position;
  const selected = state.selected;
  const selectedValue = selected ? game.board[selected.row][selected.col] : EMPTY;
  return {
    value: game.board[row][col],
    given: isGivenCell(game.puzzle, row, col),
    selected: selected?.row === row && selected.col === col,
    related: selected ? relatedTo(selected, position) : false,
    same: selectedValue !== EMPTY && game.board[row][col] === selectedValue,
    conflict: state.conflicts[row]?.[col] ?? false,
    correct: contains(state.markedCells?.correctCells, position),
    incorrect: contains(state.markedCells?.incorrectCells, position),
    thickRight: (col + 1) % BOX === 0 && col < SIZE - 1,
    thickBottom: (row + 1) % BOX === 0 && row < SIZE - 1,
  };
}
