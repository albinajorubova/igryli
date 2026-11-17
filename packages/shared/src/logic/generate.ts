import { GIVEN_COUNTS, type Difficulty, type Puzzle } from "../types";
import { cloneBoard, emptyBoard, shuffle } from "./board";
import { countSolutions, fill } from "./solve";

export function generatePuzzle(difficulty: Difficulty): Puzzle {
  const solution = emptyBoard();
  if (!fill(solution, true)) {
    throw new Error("Failed to fill a sudoku board");
  }

  const puzzle = punchHoles(solution, GIVEN_COUNTS[difficulty]);
  return { puzzle, solution, difficulty };
}

function punchHoles(solution: ReturnType<typeof emptyBoard>, givenCount: number): ReturnType<typeof emptyBoard> {
  const puzzle = cloneBoard(solution);
  const cells = shuffle(
    Array.from({ length: 81 }, (_, i) => ({
      row: Math.floor(i / 9),
      col: i % 9,
    })),
  );

  let remaining = 81;

  for (const cell of cells) {
    if (remaining <= givenCount) {
      break;
    }

    const backup = puzzle[cell.row][cell.col];
    puzzle[cell.row][cell.col] = 0;

    if (countSolutions(cloneBoard(puzzle), 2) !== 1) {
      puzzle[cell.row][cell.col] = backup;
      continue;
    }

    remaining -= 1;
  }

  return puzzle;
}
