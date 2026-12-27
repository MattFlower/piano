import { createDocStore, type DocStore } from '../storage/docs';
import type { ItemProgress } from './engine';
import { dayKey, type Grade } from './scheduler';
import { addRelearning, buildSession, type SessionPlan } from './session';

const KEY = 'session';

/** Today's practice plan: built once per practice day, then worked through and saved. */
export class Today {
  plan = $state<SessionPlan | null>(null);
  private loadedDay: string | null = null;

  constructor(private store: DocStore) {}

  /** Today's plan: the saved one if it is from today, otherwise a new one. */
  async ensure(exercises: { id: string }[], itemOf: (id: string) => ItemProgress | undefined): Promise<SessionPlan> {
    const day = dayKey(Date.now());
    if (this.plan?.day === day) return this.plan;
    if (this.loadedDay !== day) {
      this.loadedDay = day;
      const saved = await this.store.get<SessionPlan>(KEY).catch(() => null);
      if (saved?.day === day) return (this.plan = saved);
    }
    this.plan = buildSession(exercises, itemOf, Date.now());
    this.save();
    return this.plan;
  }

  done(index: number, grade?: Grade) {
    const step = this.plan?.steps[index];
    if (!step) return;
    step.status = 'done';
    if (grade) step.grade = grade;
    this.save();
  }

  relearn(id: string) {
    if (!this.plan) return;
    this.plan = addRelearning($state.snapshot(this.plan) as SessionPlan, id);
    this.save();
  }

  private save() {
    if (this.plan) void this.store.put(KEY, $state.snapshot(this.plan)).catch(() => {});
  }
}

export const today = new Today(createDocStore());
