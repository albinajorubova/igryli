<script setup lang="ts">
import { computed } from "vue";
import { EMPTY, type CellValue } from "@sudoku/shared";
import s from "./Cell.module.scss";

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
  s.cell,
  props.given ? s.given : "",
  props.selected ? s.selected : "",
  !props.selected && props.related ? s.related : "",
  !props.selected && !props.conflict && props.same ? s.same : "",
  props.conflict ? s.conflict : "",
  props.correct ? s.correct : "",
  props.incorrect ? s.incorrect : "",
  props.thickRight ? s.thickRight : "",
  props.thickBottom ? s.thickBottom : "",
]);
</script>

<template>
  <button :class="classList" type="button">
    {{ value === EMPTY ? "" : value }}
  </button>
</template>
