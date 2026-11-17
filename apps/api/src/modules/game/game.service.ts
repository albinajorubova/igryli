import {
  boardsEqual,
  generatePuzzle,
  hasConflicts,
  isFilled,
  type Board,
  type CheckGameResult,
  type Difficulty,
  type Position,
} from "@sudoku/shared";
import { badRequest, notFound } from "../../lib/http-error";
import { toGameDto } from "./game.mapper";
import { gameRepository } from "./game.repository";

export const gameService = {
  async create(difficulty: Difficulty) {
    const generated = generatePuzzle(difficulty);
    const game = await gameRepository.create(generated);
    return toGameDto(game);
  },

  async getById(id: string) {
    const game = await gameRepository.findById(id);
    if (!game) {
      throw notFound("Game");
    }
    return toGameDto(game);
  },

  async save(id: string, board: Board) {
    const game = await gameRepository.findById(id);
    if (!game) {
      throw notFound("Game");
    }

    assertMatchesPuzzle(game.puzzle as Board, board);

    const isComplete = isFilled(board) && boardsEqual(board, game.solution as Board);
    const updated = await gameRepository.saveBoard(id, board, isComplete);
    return toGameDto(updated);
  },

  async check(id: string, board: Board): Promise<CheckGameResult> {
    const game = await gameRepository.findById(id);
    if (!game) {
      throw notFound("Game");
    }

    assertMatchesPuzzle(game.puzzle as Board, board);

    const conflicts = hasConflicts(board);
    const complete = isFilled(board);
    const correct = complete && boardsEqual(board, game.solution as Board);
    const correctCells: Position[] = [];
    const incorrectCells: Position[] = [];
    const solution = game.solution as Board;
    const puzzle = game.puzzle as Board;
    for (let row = 0; row < board.length; row += 1) {
      for (let col = 0; col < board[row].length; col += 1) {
        if (puzzle[row][col] !== 0 || board[row][col] === 0) continue;
        (board[row][col] === solution[row][col] ? correctCells : incorrectCells).push({ row, col });
      }
    }

    if (correct && !game.isComplete) {
      await gameRepository.saveBoard(id, board, true);
    }

    return {
      isComplete: complete,
      isCorrect: correct,
      hasConflicts: conflicts,
      correctCells,
      incorrectCells,
    };
  },
};

function assertMatchesPuzzle(puzzle: Board, board: Board): void {
  for (let row = 0; row < puzzle.length; row += 1) {
    for (let col = 0; col < puzzle[row].length; col += 1) {
      const given = puzzle[row][col];
      if (given !== 0 && board[row][col] !== given) {
        throw badRequest("Given cells cannot be changed");
      }
    }
  }
}
