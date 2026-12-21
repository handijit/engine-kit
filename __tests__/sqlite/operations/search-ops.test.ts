import { describe, expect, test } from "vitest";

import type { SearchHit } from "../../../lib/index";
import { searchOps } from "../../../lib/sqlite";
import { openOperationWorld, valueOf } from "../../support/operations";

const hits = (kind: string, count: number): SearchHit[] =>
  Array.from({ length: count }, (_, index) => ({
    kind,
    id: String(index),
    title: `${kind} ${String(index)}`,
  }));

describe("searchOps", () => {
  test("should join the hits of the modules that are on, cut per source", () => {
    const { world } = openOperationWorld({ off: ["asset"] });
    const asked: [string, number][] = [];
    const ops = searchOps(world, {
      sources: [
        {
          module: "party",
          find: (text, limit) => {
            asked.push([text, limit]);
            return hits("account", 9);
          },
        },
        { module: "asset", find: () => hits("object", 1) },
        { module: "catalog", find: () => hits("product", 1) },
      ],
      perSource: 2,
    });
    expect(
      valueOf<SearchHit[]>(ops["shell.search"]?.({ text: " ayşe " })).map(
        (hit) => hit.title
      )
    ).toEqual(["account 0", "account 1", "product 0"]);
    expect(asked).toEqual([["ayşe", 2]]);
    for (const input of [
      undefined,
      {},
      { text: " " },
      { text: "a".repeat(101) },
    ])
      expect(ops["shell.search"]?.(input)).toMatchObject({
        code: "INVALID",
        fields: [{ field: "text" }],
      });
  });

  test("should send a scanned code to the first route that knows it", () => {
    const { world } = openOperationWorld({ off: ["voucher"] });
    const [receipt, product] = [hits("receipt", 1)[0], hits("product", 1)[0]];
    const ops = searchOps(world, {
      sources: [],
      scan: [
        { module: "voucher", find: () => hits("voucher", 1)[0] ?? null },
        {
          module: "billing",
          find: (code) =>
            code.startsWith("F") ? (receipt as SearchHit) : null,
        },
        {
          module: "catalog",
          find: (code) => (code === "869" ? (product as SearchHit) : null),
        },
      ],
    });
    const scan = (code: string) => valueOf(ops["shell.scan.route"]?.({ code }));
    expect(scan("F12")).toEqual(receipt);
    expect(scan(" 869 ")).toEqual(product);
    expect(scan("yok")).toBeNull();
    const bare = searchOps(world, {
      sources: [],
      channels: { scan: "scan.route" },
    });
    expect(valueOf(bare["scan.route"]?.({ code: "1" }))).toBeNull();
  });
});
