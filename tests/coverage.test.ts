import { describe, it, expect } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FullConfig, Suite, TestCase } from "@playwright/test/reporter";
import {
  balanceCoverage,
  coverageAttachment,
  coverageSuite,
  mergeCoverage,
  type CoverageBatch,
} from "./e2e/coverage.ts";
import CoverageReporter from "./e2e/coverage-reporter.ts";

function batch(batchIndex: number): CoverageBatch {
  return {
    snapshotId: "snapshot",
    batchIndex,
    batchCount: 2,
    entries: 3,
    tabs: 10,
    textFragments: 100,
    errors: [],
    missing: [],
  };
}

function suite(batches: CoverageBatch[], statuses = ["passed", "passed"]) {
  const tests = batches.map((data, index) => ({
    titlePath: () => ["chromium", coverageSuite, `batch ${index}`],
    expectedStatus: "passed",
    results: [
      {
        status: statuses[index],
        attachments: [
          {
            name: coverageAttachment,
            body: Buffer.from(JSON.stringify(data)),
          },
        ],
      },
    ],
  }));
  return {
    suites: [{ project: () => ({ name: "chromium" }), allTests: () => tests }],
  } as unknown as Suite;
}

describe("全量渲染批次", () => {
  it("每个词条恰好分配一次，按负载均衡而非按分类分组", () => {
    const entries = [8, 7, 6, 5, 4, 3, 2, 1].map((weight, item) => ({
      item,
      weight,
    }));
    const original = structuredClone(entries);
    const batches = balanceCoverage(entries, 2);
    expect(batches).toHaveLength(2);
    expect(batches.flat().sort((a, b) => a - b)).toEqual(
      entries.map((entry) => entry.item),
    );
    expect(
      batches.map((items) =>
        items.reduce((sum, item) => sum + entries[item].weight, 0),
      ),
    ).toEqual([18, 18]);
    expect(balanceCoverage(entries, 2)).toEqual(batches);
    expect(entries).toEqual(original);
  });

  it("小快照不生成空批次，大快照最多 16 批", () => {
    expect(balanceCoverage([])).toEqual([]);
    expect(balanceCoverage([{ item: "only", weight: 1 }])).toEqual([["only"]]);
    expect(
      balanceCoverage(
        Array.from({ length: 415 }, (_, item) => ({ item, weight: 1 })),
      ),
    ).toHaveLength(16);
  });

  it("完整结果保持原覆盖报告格式，缺失、重复或异快照不能汇总", () => {
    expect(mergeCoverage([batch(1), batch(0)])).toEqual({
      snapshotId: "snapshot",
      entries: 6,
      tabs: 20,
      textFragments: 200,
      errors: [],
      missing: [],
    });
    for (const incomplete of [
      [],
      [batch(0)],
      [batch(0), batch(0)],
      [batch(0), { ...batch(1), snapshotId: "other" }],
      [batch(0), { ...batch(1), batchCount: 3 }],
      [batch(0), { ...batch(1), batchIndex: 2 }],
      [batch(0), { ...batch(1), errors: ["page error"] }],
      [batch(0), { ...batch(1), missing: ["404"] }],
    ])
      expect(mergeCoverage(incomplete)).toBeUndefined();
  });
});

describe("全量覆盖报告汇总", () => {
  async function withReporter(
    run: (reporter: CoverageReporter, path: string) => Promise<void>,
  ) {
    const outputDir = await mkdtemp(join(tmpdir(), "mirror-coverage-"));
    try {
      await run(
        new CoverageReporter({ outputDir }),
        join(outputDir, "coverage-chromium.json"),
      );
    } finally {
      await rm(outputDir, { recursive: true, force: true });
    }
  }

  it("在主进程汇总附件并覆盖旧报告，重试只计算最终结果", async () => {
    await withReporter(async (reporter, path) => {
      await writeFile(path, "old snapshot");
      const selected = suite([batch(0), batch(1)]);
      selected.suites[0].allTests()[0].results.unshift({
        status: "failed",
        attachments: [],
      } as unknown as TestCase["results"][number]);
      reporter.onBegin({} as FullConfig, selected);
      reporter.onTestBegin();
      await expect(readFile(path)).rejects.toMatchObject({ code: "ENOENT" });
      expect(await reporter.onEnd()).toBeUndefined();
      expect(JSON.parse(await readFile(path, "utf8"))).toEqual(
        mergeCoverage([batch(0), batch(1)]),
      );
    });
  });

  it.each(["failed", "skipped", "timedOut", "interrupted"])(
    "%s 的批次不能保留或生成全量报告",
    async (status) => {
      await withReporter(async (reporter, path) => {
        await writeFile(path, "stale coverage");
        reporter.onBegin(
          {} as FullConfig,
          suite([batch(0), batch(1)], ["passed", status]),
        );
        reporter.onTestEnd();
        await reporter.onEnd();
        await expect(readFile(path)).rejects.toMatchObject({ code: "ENOENT" });
      });
    },
  );

  it("只运行部分批次不生成全量报告，--list 不清理已有报告", async () => {
    await withReporter(async (reporter, path) => {
      await writeFile(path, "existing coverage");
      reporter.onBegin({} as FullConfig, suite([batch(0)]));
      await reporter.onEnd();
      expect(await readFile(path, "utf8")).toBe("existing coverage");
      reporter.onBegin({} as FullConfig, suite([batch(0)]));
      reporter.onTestBegin();
      await reporter.onEnd();
      await expect(readFile(path)).rejects.toMatchObject({ code: "ENOENT" });
    });
  });
});
