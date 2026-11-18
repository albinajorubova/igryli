<script setup lang="ts">
import { useGameStore } from "@/entities/game";
import Cell from "@/entities/sudoku/ui/Cell.vue";
import styles from "./SudokuGrid.module.scss";

const store = useGameStore();
</script>

<template>
  <div v-if="store.game" :class="styles.grid" role="grid" aria-label="Судоку">
    <template v-for="(row, rowIndex) in store.cells" :key="rowIndex">
      <div
        v-for="(cell, colIndex) in row"
        :key="`${rowIndex}-${colIndex}`"
        :class="styles.cell"
        role="gridcell"
      >
        <Cell
          v-bind="cell"
          @click="store.select({ row: rowIndex, col: colIndex })"
        />
      </div>
    </template>
  </div>
</template>
