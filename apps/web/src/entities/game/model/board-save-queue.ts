import { cloneBoard, type Board, type GameDto } from "@sudoku/shared";

/** Serializes board snapshots and retains the latest snapshot after a failed save. */
export class BoardSaveQueue {
  private pending: Board | null = null;
  private active: Promise<void> | null = null;
  private failed = false;

  constructor(
    private readonly save: (board: Board) => Promise<GameDto>,
    private readonly onSaved: (game: GameDto, board: Board) => void,
  ) {}

  enqueue(board: Board): Promise<void> {
    if (this.failed) return Promise.reject(new Error("Save must be retried first"));
    this.pending = cloneBoard(board);
    return this.drain();
  }

  flush(): Promise<void> {
    if (this.failed) return Promise.reject(new Error("Save must be retried first"));
    return this.drain();
  }

  retry(): Promise<void> {
    this.failed = false;
    return this.drain();
  }

  private drain(): Promise<void> {
    if (this.active) return this.active;
    if (!this.pending) return Promise.resolve();

    const work = (async () => {
      while (this.pending) {
        const board = this.pending;
        this.pending = null;
        let saved: GameDto;
        try {
          saved = await this.save(board);
        } catch (error) {
          this.pending ??= board;
          this.failed = true;
          throw error;
        }
        if (saved.isComplete) this.pending = null;
        this.onSaved(saved, board);
      }
    })();
    this.active = work.finally(() => { this.active = null; });
    return this.active;
  }
}
