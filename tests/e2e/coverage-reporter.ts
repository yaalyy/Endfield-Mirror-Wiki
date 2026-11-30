import { rmSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  FullConfig,
  Reporter,
  Suite,
  TestCase,
} from "@playwright/test/reporter";
import {
  coverageAttachment,
  coverageSuite,
  mergeCoverage,
  type CoverageBatch,
} from "./coverage.ts";

export default class CoverageReporter implements Reporter {
  private projects = new Map<string, TestCase[]>();
  private setupError: unknown;
  private started = false;

  constructor(private options: { outputDir?: string } = {}) {}

  private reportPath(name: string) {
    return join(this.options.outputDir || "reports", `coverage-${name}.json`);
  }

  onBegin(_config: FullConfig, suite: Suite) {
    for (const project of suite.suites) {
      const tests = project
        .allTests()
        .filter((test) => test.titlePath().includes(coverageSuite));
      if (!tests.length) continue;
      const name = project.project()!.name;
      this.projects.set(name, tests);
    }
  }

  onTestBegin() {
    if (this.started) return;
    this.started = true;
    for (const name of this.projects.keys()) {
      try {
        // Invalidate previous results even when this run is filtered or fails.
        rmSync(this.reportPath(name), { force: true });
      } catch (error) {
        this.setupError = error;
      }
    }
  }

  onTestEnd() {
    this.onTestBegin();
  }

  async onEnd() {
    if (!this.started) return;
    try {
      if (this.setupError) throw this.setupError;
      for (const [name, tests] of this.projects) {
        const batches: CoverageBatch[] = [];
        for (const test of tests) {
          const result = test.results.at(-1);
          if (test.expectedStatus !== "passed" || result?.status !== "passed")
            break;
          const attachment = result.attachments.find(
            (item) => item.name === coverageAttachment,
          );
          if (!attachment) break;
          const body = attachment.body || (await readFile(attachment.path!));
          batches.push(JSON.parse(body.toString("utf8")));
        }
        const coverage = mergeCoverage(batches);
        if (batches.length !== tests.length || !coverage) continue;
        await mkdir(this.options.outputDir || "reports", { recursive: true });
        await writeFile(
          this.reportPath(name),
          JSON.stringify(coverage, null, 2),
        );
      }
    } catch (error) {
      console.error("无法汇总全量渲染覆盖报告", error);
      return { status: "failed" as const };
    }
  }

  printsToStdio() {
    return false;
  }
}
