// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
const stages = ['access', 'policy', 'github', 'd1', 'response'];

/** Request-local I/O spans. Concurrent calls in one stage contribute their union of elapsed time. */
export function createRequestTiming(now = () => performance.now()) {
  const spans = new Map(stages.map(name => [name, { active: 0, start: 0, elapsed: 0, measured: false }]));
  let omitted = false;

  async function measure(name, operation) {
    const span = spans.get(name);
    if (span.active++ === 0) span.start = now();
    span.measured = true;
    try { return await operation(); }
    finally {
      if (--span.active === 0) span.elapsed += now() - span.start;
    }
  }

  return {
    measure,
    omit() { omitted = true; },
    header() {
      if (omitted) return '';
      const end = now();
      return [...spans].filter(([, span]) => span.measured).map(([name, span]) => {
        const elapsed = span.elapsed + (span.active ? end - span.start : 0);
        return `${name};dur=${Math.round(elapsed)}`;
      }).join(', ');
    }
  };
}

/** Time statement execution and batches at the App's D1 binding, preserving native statements inside batches. */
export function timedDatabase(database, timing) {
  const statements = new WeakMap();
  function wrap(statement) {
    const wrapped = {
      bind: (...values) => wrap(statement.bind(...values)),
      all: (...args) => timing.measure('d1', () => statement.all(...args)),
      first: (...args) => timing.measure('d1', () => statement.first(...args)),
      run: (...args) => timing.measure('d1', () => statement.run(...args))
    };
    statements.set(wrapped, statement);
    return wrapped;
  }
  return {
    prepare: sql => wrap(database.prepare(sql)),
    batch: batch => timing.measure('d1', () => database.batch(batch.map(statement => statements.get(statement))))
  };
}
