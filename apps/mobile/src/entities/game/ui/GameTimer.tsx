import { useEffect, useState } from "react";
import { StyleSheet, Text } from "react-native";
import { timeLimitSeconds, type Difficulty, type GameSettings } from "@sudoku/shared";
import { colors } from "../../../shared/ui/theme";

type Props = {
  difficulty: Difficulty;
  playMode: GameSettings["playMode"];
  startedAt: number;
  finishedAt: number | null;
};

function formatTime(seconds: number): string {
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}

/** Keeps the one-second clock updates inside the timer instead of rerendering the game controls. */
export function GameTimer({ difficulty, playMode, startedAt, finishedAt }: Props) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (finishedAt !== null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt, finishedAt]);

  const elapsed = Math.max(0, Math.floor(((finishedAt ?? now) - startedAt) / 1000));
  const remaining = Math.max(0, timeLimitSeconds(difficulty) - elapsed);
  const expired = playMode === "timed" && remaining === 0 && finishedAt === null;

  return (
    <Text style={[styles.metric, expired && styles.error]}>
      {playMode === "timed" && finishedAt === null ? "Осталось " + formatTime(remaining) : "Время " + formatTime(elapsed)}
    </Text>
  );
}

const styles = StyleSheet.create({
  metric: { color: colors.muted, fontSize: 15, fontWeight: "600" },
  error: { color: colors.danger },
});
