import { own } from "../helpers/own.helper";

/** The part of a program's profile every engine has: its sidebar and its modules. */
type ProgramProfile = {
  /** The sidebar's items, in order (Ayarlar and Yardım are the frame's). */
  readonly menu: readonly string[];
  /** The modules the program has. */
  readonly modules: readonly string[];
};

/** Options of `checkProfile`: what the engine knows of its menu and modules. */
type CheckProfileOptions = {
  /** Who checks, as the errors name it (`defineSalonProgram`). Default `checkProfile`. */
  readonly owner?: string;
  /** The modules an engine has; one outside them is refused. Default any. */
  readonly knownModules?: readonly string[];
  /** The menu items an engine has; one outside them is refused. Default any. */
  readonly knownItems?: readonly string[];
  /** The module a module needs (`{ commission: "personnel" }`). */
  readonly moduleNeeds?: Readonly<Record<string, string>>;
  /** The module a menu item belongs to (`{ staff: "personnel" }`). */
  readonly menuModules?: Readonly<Record<string, string>>;
  /** The menu's first item, "Bugün". Default `today`. */
  readonly first?: string;
  /** The menu's last item, "Raporlar". Default `reports`. */
  readonly last?: string;
};

/**
 * Checks the part of a program's profile every engine shares: each module known, once and with
 * the module it needs; each menu item known, once and with its module; the menu opening with
 * "Bugün" and closing with "Raporlar". A mistake is a `TypeError`, so a broken profile stops the
 * program's start and its tests. The engine checks its own parts (tabs, tiles) beside it.
 */
const checkProfile = (
  { menu, modules }: ProgramProfile,
  {
    owner = "checkProfile",
    knownModules,
    knownItems,
    moduleNeeds = {},
    menuModules = {},
    first = "today",
    last = "reports",
  }: CheckProfileOptions = {}
): void => {
  const refuse = (problem: string): never => {
    throw new TypeError(`${owner}: ${problem}`);
  };
  for (const module of modules)
    if (knownModules !== undefined && !knownModules.includes(module))
      refuse(`no module "${module}"`);
  if (new Set(modules).size !== modules.length) refuse("a module twice");
  for (const module of modules) {
    const needed = own(moduleNeeds, module);
    if (needed !== undefined && !modules.includes(needed))
      refuse(`the module ${module} needs the module ${needed}`);
  }
  for (const item of menu) {
    if (knownItems !== undefined && !knownItems.includes(item))
      refuse(`no menu item "${item}"`);
    const module = own(menuModules, item);
    if (module !== undefined && !modules.includes(module))
      refuse(`the menu item ${item} needs the module ${module}`);
  }
  if (menu[0] !== first) refuse(`the first menu item is ${first}`);
  if (menu.at(-1) !== last) refuse(`the last menu item is ${last}`);
  if (new Set(menu).size !== menu.length) refuse("a menu item twice");
};

export type { CheckProfileOptions, ProgramProfile };
export { checkProfile };
