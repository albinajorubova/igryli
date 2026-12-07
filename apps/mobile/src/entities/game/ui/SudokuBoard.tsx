import { useState } from "react";
import { useWindowDimensions, Pressable, StyleSheet, Text, View } from "react-native";
import { findConflicts, isGivenCell, relatedTo, type Board, type CheckGameResult, type Position } from "@sudoku/shared";
import { colors } from "../../../shared/ui/theme";

type Props = {
  board: Board;
  puzzle: Board;
  selected: Position | null;
  onSelect?: (position: Position) => void;
  disabled?: boolean;
  showConflicts?: boolean;
  marks?: CheckGameResult | null;
  latestMove?: Position | null;
};

export function SudokuBoard({ board, puzzle, selected, onSelect, disabled = false, showConflicts = false, marks, latestMove }: Props) {
  const { width } = useWindowDimensions();
  const [availableWidth, setAvailableWidth] = useState(0);
  const size = Math.floor(Math.min(availableWidth || width - 40, 520));
  const cellSize = (size - 4) / 9;
  const conflicts = showConflicts ? findConflicts(board) : null;
  const selectedValue = selected ? board[selected.row][selected.col] : 0;
  const isMarked = (positions: Position[], row: number, col: number) => positions.some((position) => position.row === row && position.col === col);

  return (
    <View style={styles.wrap} onLayout={(event) => setAvailableWidth(event.nativeEvent.layout.width)}>
    <View accessibilityLabel="Сетка судоку" style={[styles.board, { width: size, height: size }]}>
      {board.map((row, rowIndex) => (
        <View key={rowIndex} style={styles.row}>
          {row.map((value, colIndex) => {
            const given = isGivenCell(puzzle, rowIndex, colIndex);
            const active = selected?.row === rowIndex && selected.col === colIndex;
            const related = selected ? relatedTo(selected, { row: rowIndex, col: colIndex }) : false;
            const same = selectedValue !== 0 && value === selectedValue;
            const conflict = conflicts?.[rowIndex][colIndex] ?? false;
            const correct = isMarked(marks?.correctCells ?? [], rowIndex, colIndex);
            const incorrect = isMarked(marks?.incorrectCells ?? [], rowIndex, colIndex);
            const recent = latestMove?.row === rowIndex && latestMove.col === colIndex;
            return (
              <Pressable
                key={colIndex}
                accessibilityRole="button"
                accessibilityLabel={`Строка ${rowIndex + 1}, столбец ${colIndex + 1}, ${value || "пусто"}${given ? ", заданная цифра" : ""}${conflict || incorrect ? ", ошибка" : ""}${recent ? ", последний ход друга" : ""}`}
                accessibilityState={{ disabled: disabled || !onSelect, selected: active }}
                disabled={disabled || !onSelect}
                onPress={() => onSelect?.({ row: rowIndex, col: colIndex })}
                style={[styles.cell, related && styles.related, same && styles.same, correct && styles.correct,
                  (conflict || incorrect) && styles.conflict, recent && styles.recent, active && styles.selected, {
                  width: cellSize,
                  height: cellSize,
                  borderLeftWidth: colIndex > 0 && colIndex % 3 === 0 ? 2 : 0,
                  borderTopWidth: rowIndex > 0 && rowIndex % 3 === 0 ? 2 : 0,
                  borderRightWidth: colIndex < 8 ? 1 : 0,
                  borderBottomWidth: rowIndex < 8 ? 1 : 0,
                }]}
              >
                <Text allowFontScaling style={[styles.digit, { fontSize: Math.min(24, cellSize * 0.57) }, given && styles.givenDigit]}>{value || ""}</Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: "100%", alignItems: "center" },
  board: { alignSelf: "center", borderWidth: 2, borderColor: colors.ink, borderRadius: 8, overflow: "hidden", backgroundColor: colors.surface },
  row: { flexDirection: "row" },
  cell: { alignItems: "center", justifyContent: "center", borderColor: colors.line },
  related: { backgroundColor: colors.related },
  same: { backgroundColor: colors.same },
  correct: { backgroundColor: colors.successSoft },
  conflict: { backgroundColor: colors.dangerSoft },
  recent: { backgroundColor: colors.same },
  selected: { backgroundColor: colors.accentSoft },
  digit: { color: colors.accent, fontWeight: "600", includeFontPadding: false },
  givenDigit: { color: colors.ink, fontWeight: "800" },
});
