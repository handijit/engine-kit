import { describe, expect, test } from "vitest";

import {
  COMPANY_CHANNELS,
  ENGINE_KIT_INTERNAL_CHANNELS,
  ENGINE_KIT_OPERATIONS,
  engineChannels,
} from "../../lib/index";
import { CATEGORY } from "../support/records";

describe("engineChannels", () => {
  test("should list a record's and an operation's channels with their access", () => {
    const channels = engineChannels({
      records: [CATEGORY],
      operations: {
        ...ENGINE_KIT_OPERATIONS,
        "billing.collect": "write",
        "dashboard.tiles": { access: "read" },
      },
      internal: ENGINE_KIT_INTERNAL_CHANNELS,
    });
    expect(channels.all).toEqual(
      expect.arrayContaining([
        "category:list",
        "category:save",
        "core.settings.get",
        "billing.collect",
      ])
    );
    expect(channels.writes).toEqual([
      "category:save",
      "category:remove",
      "category:restore",
      "category:import-preview",
      "category:import-commit",
      "category:import-undo",
      "core.company.save",
      "core.company.logo.save",
      "core.settings.save",
      "shell.firstRun.done",
      "sample.load",
      "sample.clear",
      "billing.collect",
    ]);
    expect(channels.access["dashboard.tiles"]).toBe("read");
    expect(channels.internal).toEqual([COMPANY_CHANNELS.ensure]);
    expect(channels.all).not.toContain(COMPANY_CHANNELS.ensure);
    expect(Object.isFrozen(channels)).toBe(true);
  });

  test("should be empty without anything and refuse a channel named twice", () => {
    expect(engineChannels({})).toEqual({
      all: [],
      writes: [],
      internal: [],
      access: {},
    });
    expect(() =>
      engineChannels({
        records: [CATEGORY],
        operations: { "category:list": "read" },
      })
    ).toThrow('engineChannels: "category:list" is listed twice');
    expect(() =>
      engineChannels({ operations: { a: "read" }, internal: ["a"] })
    ).toThrow(TypeError);
    expect(() => engineChannels({ internal: ["b", "b"] })).toThrow(
      'engineChannels: "b" is listed twice'
    );
  });
});
