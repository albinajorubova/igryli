<script setup lang="ts">
import { EMPTY, relatedTo, type Position } from "@sudoku/shared";
import { useGameStore } from "@/entities/game";
import Cell from "@/entities/sudoku/ui/Cell.vue";
import styles from "./SudokuGrid.module.scss";

const store = useGameStore();

function isSelected(pos: Position): boolean {
  return store.selected?.row === pos.row && store.selected?.col === pos.col;
}

function isRelated(pos: Position): boolean {
  return Boolean(store.selected && relatedTo(store.selected, pos));
}

function isSame(pos: Position): boolean {
  if (!store.game || store.selectedValue === EMPTY) {
    return false;
  }
  return store.game.board[pos.row][pos.col] === store.selectedValue;
}

function marked(pos: Position, kind: "correctCells" | "incorrectCells"): boolean {
  return Boolean(store.markedCells?.[kind].some((cell) => cell.row === pos.row && cell.col === pos.col));
}
</script>

<template>
  <div v-if="store.game" :class="styles.grid" role="grid" aria-label="Судоку">
    <template v-for="(row, rowIndex) in store.game.board" :key="rowIndex">
      <div
        v-for="(value, colIndex) in row"
        :key="`${rowIndex}-${colIndex}`"
        :class="styles.cell"
        role="gridcell"
      >
        <Cell
          :value="value"
          :given="store.game.puzzle[rowIndex][colIndex] !== 0"
          :selected="isSelected({ row: rowIndex, col: colIndex })"
          :related="isRelated({ row: rowIndex, col: colIndex })"
          :same="isSame({ row: rowIndex, col: colIndex })"
          :conflict="Boolean(store.conflicts[rowIndex]?.[colIndex])"
          :correct="marked({ row: rowIndex, col: colIndex }, 'correctCells')"
          :incorrect="marked({ row: rowIndex, col: colIndex }, 'incorrectCells')"
          :thick-right="colIndex === 2 || colIndex === 5"
          :thick-bottom="rowIndex === 2 || rowIndex === 5"
          @click="store.select({ row: rowIndex, col: colIndex })"
        />
      </div>
    </template>
  </div>
</template>
