import { describe, expect, it } from "vitest";
import MiniSearch from "minisearch";
import { indexOptions, queryOptions } from "../shared/search.ts";
import type { SearchRecord } from "../shared/types.ts";
import { loadSearchIndex } from "../src/search-index.ts";

describe("中文索引加载", () => {
  it("保留名称权重、中文精确匹配、英文数字前缀和跨词 AND 的结果与分数", () => {
    const source = new MiniSearch<SearchRecord>(indexOptions);
    const documents = [
      { name: "明河", tags: "干员", body: "此身为剑 Skill 1234" },
      { name: "星移", tags: "明河", body: "档案资料 重蹈覆辙 skillful 123" },
      {
        name: "明河湾",
        tags: "装备",
        body: "若要动身，发令便是 café aérien 𠮷野",
      },
      { name: "其他", tags: "", body: "明河 物理伤害加成 SKILL 12345" },
    ].map((document, id) => ({
      id: String(id),
      itemId: String(id),
      category: "operators" as const,
      chapterId: "chapter",
      chapter: "档案",
      widgetId: "widget",
      widget: "资料",
      tabId: "tab",
      tab: "正文",
      ...document,
    }));
    source.addAll(documents);
    const serialized = JSON.parse(JSON.stringify(source));
    const original = structuredClone(serialized);
    const expected = MiniSearch.loadJS<SearchRecord>(serialized, indexOptions);
    const actual = loadSearchIndex(serialized);
    for (const query of [
      "明河",
      "明",
      "此身为剑",
      "重蹈覆辙",
      "物理伤害加成",
      "sk",
      "skill",
      "123",
      "明河 skill",
      "a",
      "c",
      "café",
      "𠮷野",
      "没有匹配的内容",
    ]) {
      // Compare ranking and exact scores as well as stored fields and links.
      const results = (engine: MiniSearch<SearchRecord>) =>
        engine.search(query, queryOptions).map((result) => {
          const { terms, queryTerms, match, ...stored } = result;
          return stored;
        });
      expect(results(actual), query).toEqual(results(expected));
    }
    expect(serialized).toEqual(original);
  });

  it("可加载空索引", () => {
    const source = new MiniSearch<SearchRecord>(indexOptions);
    const loaded = loadSearchIndex(JSON.parse(JSON.stringify(source)));
    expect(loaded.search("明河", queryOptions)).toEqual([]);
  });
});
