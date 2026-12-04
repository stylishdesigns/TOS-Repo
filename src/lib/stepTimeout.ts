// Batch 191: a timetable action that stalls must never hang the page. Every
// awaited step in the schedule actions runs through this guard: past the
// limit it rejects with an error that names the stalled step, so the caller
// unfreezes the UI and the toast says exactly where the action broke.
export class StepTimeoutError extends Error {
  step: string;
  constructor(step: string, ms: number) {
    super(`${step} did not respond for ${Math.round(ms / 1000)} seconds.`);
    this.name = 'StepTimeoutError';
    this.step = step;
  }
}

export function withStepTimeout<T>(p: Promise<T>, step: string, ms = 12000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new StepTimeoutError(step, ms)), ms);
    p.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}
