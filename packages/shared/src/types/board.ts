import { z } from "zod";

export const SIZE = 9;
export const BOX = 3;
export const EMPTY = 0;

export const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export type Digit = (typeof DIGITS)[number];
export type CellValue = typeof EMPTY | Digit;
export type Board = CellValue[][];
export type Position = { row: number; col: number };

export const cellValueSchema: z.ZodType<CellValue> = z
  .number()
  .int()
  .min(0)
  .max(9) as z.ZodType<CellValue>;

export const boardSchema: z.ZodType<Board> = z
  .array(z.array(cellValueSchema).length(SIZE))
  .length(SIZE);

export const positionSchema = z.object({
  row: z.number().int().min(0).max(SIZE - 1),
  col: z.number().int().min(0).max(SIZE - 1),
});
