<script setup lang="ts">
import { computed } from "vue";
import { EMPTY, type CellValue } from "@sudoku/shared";
import styles from "./Cell.module.scss";

const props = defineProps<{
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
}>();

const classList = computed(() => [
  styles.cell,
  props.given ? styles.given : "",
  props.selected ? styles.selected : "",
  !props.selected && props.related ? styles.related : "",
  !props.selected && !props.conflict && props.same ? styles.same : "",
  props.conflict ? styles.conflict : "",
  props.correct ? styles.correct : "",
  props.incorrect ? styles.incorrect : "",
  props.thickRight ? styles.thickRight : "",
  props.thickBottom ? styles.thickBottom : "",
]);
</script>

<template>
  <button :class="classList" type="button">
    {{ value === EMPTY ? "" : value }}
  </button>
</template>
