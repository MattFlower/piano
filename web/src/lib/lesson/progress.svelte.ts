import { createDocStore, type DocStore } from '../storage/docs';
import { newItem, recordAttempt, recordReview, stepBack, type ItemProgress, type Mode, type Rating, type Result } from './engine';
import { firstCard } from './scheduler';

interface ProgressDoc {
  version: 1;
  items: Record<string, ItemProgress>;
}

const KEY = 'progress';

/** Lesson progress for every exercise, saved after each change. */
export class Progress {
  items = $state<Record<string, ItemProgress>>({});
  loaded = $state(false);
  /** Set if saving failed, so the screen can say so. */
  saveError = $state<string | null>(null);
  private saving: Promise<void> = Promise.resolve();

  constructor(private store: DocStore) {}

  async load(): Promise<void> {
    try {
      const doc = await this.store.get<ProgressDoc>(KEY);
      if (doc?.version === 1) {
        // Exercises learned before retention checks existed get a card, due the day after they were learned.
        for (const item of Object.values(doc.items)) {
          if (item.stage === 'learned' && !item.card) item.card = firstCard(item.learnedAt ?? Date.now());
        }
        this.items = doc.items;
      }
    } finally {
      this.loaded = true;
    }
  }

  /** Progress for an exercise; a fresh start if it has never been played. */
  item(id: string, target: number): ItemProgress {
    return this.items[id] ?? newItem(target);
  }

  record(id: string, target: number, mode: Mode, result: Result) {
    const out = recordAttempt($state.snapshot(this.item(id, target)) as ItemProgress, target, mode, result, Date.now());
    this.items[id] = out.item;
    this.save();
    return out;
  }

  /** The graded first try at a scheduled retention check. */
  review(id: string, target: number, result: Result) {
    const out = recordReview($state.snapshot(this.item(id, target)) as ItemProgress, target, result, Date.now());
    this.items[id] = out.item;
    this.save();
    return out;
  }

  /** The player's own judgement of their latest attempt. */
  rate(id: string, rating: Rating): void {
    const last = this.items[id]?.attempts.at(-1);
    if (!last) return;
    last.rating = rating;
    this.save();
  }

  stepBack(id: string, target: number, to: 'learn' | 'recall'): void {
    this.items[id] = stepBack($state.snapshot(this.item(id, target)) as ItemProgress, target, to);
    this.save();
  }

  private save(): void {
    const doc: ProgressDoc = { version: 1, items: $state.snapshot(this.items) as Record<string, ItemProgress> };
    // One save at a time, in order.
    this.saving = this.saving
      .then(() => this.store.put(KEY, doc))
      .then(() => {
        this.saveError = null;
      })
      .catch((e) => {
        this.saveError = e instanceof Error ? e.message : String(e);
      });
  }
}

export const progress = new Progress(createDocStore());
