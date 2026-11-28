// Optional Playwright reporter for local validation. Counts are observations,
// not a test verdict, and a retry updates the same test's latest result.
const { renameSync, writeFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { basename } = require('node:path');

function displaySpec(test) {
  if (typeof test.location?.file !== 'string') return null;
  const spec = basename(test.location.file);
  return spec && Buffer.byteLength(spec) <= 160 && !/[\\/\x00-\x1f]/.test(spec) ? spec : null;
}

class RendererProgress {
  constructor({ path, configLoadedAt }) {
    this.path = path;
    this.total = null;
    this.counts = { passed: 0, failed: 0, timedOut: 0, skipped: 0, interrupted: 0 };
    this.observed = new Map();
    this.failureLocations = new Map();
    this.attempts = 0;
    this.testPhaseStart = 0;
    this.configLoadedAt = Number.isFinite(configLoadedAt) && configLoadedAt >= 0 ? configLoadedAt : null;
    this.beforeFirstTestMs = null;
    this.attemptDurationMs = 0;
    this.durationBySpec = new Map();
    this.durationByCase = new Map();
    this.active = new Map();
    this.timer = null;
    this.writeFailed = false;
  }

  printsToStdio() { return false; }

  onBegin(_config, suite) {
    this.testPhaseStart = performance.now();
    this.total = suite.allTests().length;
    this.publish(null);
  }

  onTestBegin(test) {
    const spec = displaySpec(test);
    if (this.total === null || !spec) return;
    if (this.beforeFirstTestMs === null && this.configLoadedAt !== null) {
      this.beforeFirstTestMs = Math.max(0, Math.round(performance.now() - this.configLoadedAt));
    }
    const line = test.location.line;
    this.active.set(test.id, {
      spec, startedAt: new Date().toISOString(),
      ...(Number.isSafeInteger(line) && line > 0 ? { line } : {}),
    });
    this.schedulePublish();
  }

  onTestEnd(test, result) {
    if (this.total === null) return;
    this.active.delete(test.id);
    this.schedulePublish();
    if (!Object.hasOwn(this.counts, result.status)) return;
    const previous = this.observed.get(test.id);
    if (previous) this.counts[previous]--;
    this.observed.set(test.id, result.status);
    // A retry replaces the location's earlier outcome. Keep only file and
    // line, not assertion messages or fixture data, in the progress receipt.
    this.failureLocations.delete(test.id);
    const spec = displaySpec(test);
    const line = test.location?.line;
    if (spec && ['failed', 'timedOut'].includes(result.status) && Number.isSafeInteger(line) && line > 0) {
      this.failureLocations.set(test.id, { spec, line, outcome: result.status });
    }
    this.counts[result.status]++;
    this.attempts++;
    if (Number.isFinite(result.duration) && result.duration >= 0) {
      const duration = Math.round(result.duration);
      this.attemptDurationMs += duration;
      if (spec) {
        this.durationByCase.set(test.id, duration);
        const timing = this.durationBySpec.get(spec) ?? { durationMs: 0, timedAttempts: 0, maxAttemptMs: 0 };
        timing.durationMs += duration;
        if (!timing.timedAttempts || duration > timing.maxAttemptMs) {
          timing.maxAttemptMs = duration;
          const line = test.location.line;
          if (Number.isSafeInteger(line) && line > 0) timing.maxAttemptLine = line;
          else delete timing.maxAttemptLine;
        }
        timing.timedAttempts++;
        this.durationBySpec.set(spec, timing);
      }
    }
  }

  schedulePublish() {
    if (!this.timer && !this.writeFailed) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.publish(null);
      }, 1000);
      this.timer.unref();
    }
  }

  onEnd(result) {
    clearTimeout(this.timer);
    this.timer = null;
    this.active.clear();
    if (this.total !== null) {
      this.publish(result.status);
      this.publishCompleteTimings(result.status);
    }
  }

  publishCompleteTimings(status) {
    if (status !== 'passed' || !this.total || this.observed.size !== this.total
      || this.counts.passed !== this.total || this.attempts !== this.total) return;
    const specs = [...this.durationBySpec]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([spec, { durationMs, timedAttempts }]) => ({ spec, durationMs, cases: timedAttempts }));
    // Do not seed a shard timing baseline from missing data, retries,
    // interruptions, or timeouts. The small live progress receipt is separate.
    if (this.durationByCase.size !== this.total
      || specs.reduce((total, spec) => total + spec.cases, 0) !== this.total) return;
    // Opaque IDs let repeated runs compare the same cases without recording
    // Playwright titles, filesystem paths, or fixture values.
    const caseTimings = [...this.durationByCase].map(([id, durationMs]) => ({
      id: createHash('sha256').update(id).digest('hex'), durationMs,
    })).sort((a, b) => a.id.localeCompare(b.id));
    const path = this.path.replace(/\.json$/, '') + '.timings.json';
    try {
      const temporary = `${path}.${process.pid}.tmp`;
      writeFileSync(temporary, JSON.stringify({ version: 1, totalCases: this.total, specs, caseTimings }),
        { flag: 'wx', mode: 0o600 });
      renameSync(temporary, path);
    } catch (error) {
      process.stderr.write(`Could not record completed renderer timings: ${error.code ?? 'unknown error'}\n`);
    }
  }

  publish(playwrightStatus) {
    if (this.writeFailed) return;
    try {
      const temporary = `${this.path}.${process.pid}.tmp`;
      writeFileSync(temporary, JSON.stringify({
        version: 1, totalTests: this.total, testsReported: this.observed.size,
        attemptsReported: this.attempts, latestOutcomes: this.counts, playwrightStatus,
        testPhaseElapsedMs: Math.round(performance.now() - this.testPhaseStart),
        ...(this.beforeFirstTestMs === null ? {} : { beforeFirstTestMs: this.beforeFirstTestMs }),
        totalAttemptDurationMs: this.attemptDurationMs,
        activeAttempts: this.active.size,
        oldestActiveAttempts: [...this.active.values()].slice(0, 5),
        recentFailureLocations: [...this.failureLocations.values()].slice(-8).reverse(),
        slowestSpecsByAttemptTime: [...this.durationBySpec]
          .sort(([a, left], [b, right]) => right.durationMs - left.durationMs || a.localeCompare(b))
          .slice(0, 5).map(([spec, timing]) => ({ spec, ...timing })),
        updatedAt: new Date().toISOString(),
      }), { flag: 'wx', mode: 0o600 });
      renameSync(temporary, this.path);
    } catch (error) {
      this.writeFailed = true;
      // Progress is optional and must not change the test process's verdict.
      process.stderr.write(`Could not record renderer progress: ${error.code ?? 'unknown error'}\n`);
    }
  }
}

module.exports = RendererProgress;
