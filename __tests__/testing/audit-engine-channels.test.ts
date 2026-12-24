import { engineChannels } from "@handijitcom/engine-kit";
import { operationTable } from "@handijitcom/engine-kit/sqlite";
import { auditEngineChannels } from "@handijitcom/engine-kit/testing";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const channels = engineChannels({
  operations: {
    "party.client:list": "read",
    "party.client:save": "write",
    "billing.collect": "write",
  },
  internal: ["outputs.render"],
});
const operations = {
  "party.client:list": () => null,
  "party.client:save": () => null,
  "billing.collect": () => null,
  "outputs.render": () => null,
};

describe("auditEngineChannels", () => {
  it("finds nothing when the list, the data process and the screens agree", () => {
    expect(auditEngineChannels({ channels, operations })).toEqual([]);
    expect(
      auditEngineChannels({
        channels,
        operations,
        pages: {
          "a.tsx": `call("billing.collect"); call('party.client:list');
            <Choice channel="party.client" icon="other.name" setting="billing.dueDays" />`,
        },
        names: ["billing.dueDays"],
      })
    ).toEqual([]);
  });

  it("finds a write that runs as a read, in no transaction", () => {
    const track = <T>(_label: string, work: () => T): T => work();
    const table = operationTable(
      {
        isModuleOn: () => true,
        track,
        transaction: (work) => work(),
      },
      "billing",
      {
        "billing.collect": { input: z.unknown(), run: () => null },
        "party.client:save": {
          input: z.unknown(),
          undo: "Kayıt",
          run: () => null,
        },
        "party.client:list": { input: z.unknown(), run: () => null },
      }
    );
    expect(
      auditEngineChannels({ channels, operations: { ...operations, ...table } })
    ).toEqual([
      'billing.collect: listed as a write, runs in no transaction (needs "write" or "undo")',
    ]);
  });

  it("finds an operation the list left out and a listed one nothing answers", () => {
    const { "billing.collect": moved, ...rest } = operations;
    expect(
      auditEngineChannels({
        channels,
        operations: { ...rest, "billing.debt": moved },
      })
    ).toEqual([
      "billing.debt: not in the channel list",
      "billing.collect: listed, no operation answers it",
    ]);
  });

  it("finds what a screen may not call, once a file", () => {
    expect(
      auditEngineChannels({
        channels,
        operations,
        pages: {
          "a.tsx": `call<Debt>("billing.debt"); call("billing.debt"); call(\`outputs.render\`)`,
        },
      })
    ).toEqual([
      "billing.debt: no channel of a page (a.tsx)",
      "outputs.render: no channel of a page (a.tsx)",
    ]);
  });
});
