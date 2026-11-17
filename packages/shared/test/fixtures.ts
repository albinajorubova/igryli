import { boardSchema, type Board } from "../src";

export const SOLUTION: Board = boardSchema.parse([
  "534678912",
  "672195348",
  "198342567",
  "859761423",
  "426853791",
  "713924856",
  "961537284",
  "287419635",
  "345286179",
].map((row) => [...row].map(Number)));

export const PUZZLE: Board = SOLUTION.map((row) => [...row]);
PUZZLE[0][0] = 0;
PUZZLE[0][1] = 0;
PUZZLE[1][0] = 0;
