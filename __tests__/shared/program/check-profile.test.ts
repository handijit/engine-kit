import { describe, expect, test } from "vitest";

import { checkProfile } from "../../../lib/index";

const OPTIONS = {
  owner: "defineSalonProgram",
  knownModules: ["core", "personnel", "commission"],
  knownItems: ["today", "staff", "customers", "reports"],
  moduleNeeds: { commission: "personnel" },
  menuModules: { staff: "personnel" },
};

describe("checkProfile", () => {
  test("should take a whole profile, with and without what the engine knows", () => {
    expect(() =>
      checkProfile(
        {
          menu: ["today", "staff", "customers", "reports"],
          modules: ["core", "personnel", "commission"],
        },
        OPTIONS
      )
    ).not.toThrow();
    expect(() =>
      checkProfile({ menu: ["today", "reports"], modules: ["constructor"] })
    ).not.toThrow();
    expect(() =>
      checkProfile(
        { menu: ["home", "end"], modules: [] },
        { first: "home", last: "end" }
      )
    ).not.toThrow();
  });

  test.each([
    [["today", "reports"], ["x"], 'no module "x"'],
    [["today", "reports"], ["core", "core"], "a module twice"],
    [
      ["today", "reports"],
      ["commission"],
      "the module commission needs the module personnel",
    ],
    [["today", "x", "reports"], [], 'no menu item "x"'],
    [
      ["today", "staff", "reports"],
      [],
      "the menu item staff needs the module personnel",
    ],
    [["customers", "reports"], [], "the first menu item is today"],
    [["today", "customers"], [], "the last menu item is reports"],
    [["today", "customers", "customers", "reports"], [], "a menu item twice"],
  ])("should refuse the menu %j with the modules %j", (menu, modules, why) => {
    expect(() => checkProfile({ menu, modules }, OPTIONS)).toThrow(
      new TypeError(`defineSalonProgram: ${why}`)
    );
  });

  test("should name itself without an owner", () => {
    expect(() => checkProfile({ menu: [], modules: [] })).toThrow(
      "checkProfile: the first menu item is today"
    );
  });
});
