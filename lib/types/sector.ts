import type { SectorTrialCounter } from "./trial";

/** A top-level entry of the "Sektör" sidebar group; its screens are its tabs. */
type SectorSection = {
  /** Lower-case letters, digits and `-`; unique within the sector. */
  readonly id: string;
  readonly label: string;
};

/** One screen of a sector package, shown as a tab of its section. */
type SectorScreen<Component = unknown> = {
  /** Lower-case letters, digits and `-`; unique within the program. */
  readonly id: string;
  /** The tab's label. */
  readonly label: string;
  /** The section it belongs to; may be left out when the sector has one section. */
  readonly section?: string;
  /** What the engine renders for it (a React component in a renderer). */
  readonly component: Component;
  /** The permission key the user needs to see it (`@handijitcom/access`); none: everyone. */
  readonly permission?: string;
};

/** A section with its screens, in the order the sector gave them. */
type ResolvedSection<Component = unknown> = SectorSection & {
  readonly screens: readonly SectorScreen<Component>[];
};

type SettingBase = {
  /** Lower-case letters, digits and `_`; unique within the sector. */
  readonly key: string;
  readonly label: string;
  /** One sentence under the label. */
  readonly description?: string;
};

/** One setting a sector package adds to Settings, under its own "Sektör" group. */
type SectorSetting =
  | (SettingBase & { readonly kind: "boolean"; readonly default: boolean })
  | (SettingBase & {
      readonly kind: "number";
      readonly default: number;
      readonly min?: number;
      readonly max?: number;
      /** Whole numbers only. */
      readonly integer?: boolean;
    })
  | (SettingBase & {
      readonly kind: "text";
      readonly default: string;
      readonly maxLength?: number;
    })
  | (SettingBase & {
      readonly kind: "choice";
      readonly default: string;
      readonly choices: readonly {
        readonly value: string;
        readonly label: string;
      }[];
    });

/** A value of a sector setting. */
type SectorSettingValue = boolean | number | string;

/**
 * Something registered at a registration point: a report, a tour stop, an import kind. An item
 * an add-on contributes names it in `addon` (`e-fatura`, `sms`): its code ships in every
 * release, and `composeSector` attaches it only when `isAddonEnabled` says the license has
 * that add-on (data contract §13).
 */
type RegistrationItem = {
  readonly id: string;
  /** The add-on it belongs to; none: part of the engine or the sector, always attached. */
  readonly addon?: string;
};

/** An engine's registration points by name, each with the items registered there. */
type RegistrationPoints = Readonly<Record<string, readonly RegistrationItem[]>>;

/** What a sector package declares (`defineSector`). */
type SectorSpec<
  Component = unknown,
  Points extends RegistrationPoints = RegistrationPoints,
> = {
  /** The sector's slug: lower-case letters and digits (`lastik`); its tables are `paket_<id>_…`. */
  readonly id: string;
  /** The sector's name (`Lastikçi`); the label of its one section when it declares none. */
  readonly label: string;
  /** Its top-level entries in the "Sektör" group; default one, named after the sector. */
  readonly sections?: readonly SectorSection[];
  readonly screens?: readonly SectorScreen<Component>[];
  readonly settings?: readonly SectorSetting[];
  /** The engine's words it says otherwise (`{ "product": "Lastik" }`). */
  readonly terms?: Readonly<Record<string, string>>;
  /** The engine's sidebar sections it leaves out (by item id). */
  readonly hide?: readonly string[];
  /** The engine's sidebar sections it renames (item id → label). */
  readonly rename?: Readonly<Record<string, string>>;
  /** What it registers at the engine's registration points. */
  readonly points?: { readonly [K in keyof Points]?: Points[K] };
  /**
   * The trial counters it adds to the engine's, each with how it is counted (SKT's `parti` over
   * `stock_lot`) or counted in main (`source: "main"`, Barkodlu's `okutma_cihazi`).
   */
  readonly trialCounters?: readonly SectorTrialCounter[];
};

/** A checked, frozen sector package. */
type Sector<
  Component = unknown,
  Points extends RegistrationPoints = RegistrationPoints,
> = {
  readonly id: string;
  readonly label: string;
  /** `paket_<id>_`, the prefix of its tables (data contract §2). */
  readonly prefix: string;
  readonly sections: readonly ResolvedSection<Component>[];
  readonly screens: readonly SectorScreen<Component>[];
  readonly settings: readonly SectorSetting[];
  readonly terms: Readonly<Record<string, string>>;
  readonly hide: readonly string[];
  readonly rename: Readonly<Record<string, string>>;
  readonly points: { readonly [K in keyof Points]?: Points[K] };
  /** Its trial counters, checked, each with its `source`. */
  readonly trialCounters: readonly SectorTrialCounter[];
};

/** A sidebar section as `@handijitcom/app-kit`'s shell draws it (its `NavItemBase` fits). */
type NavItemLike = { readonly id: string; readonly label: string };

/** A sidebar group as `@handijitcom/app-kit`'s shell draws it (its `NavGroupBase` fits). */
type NavGroupLike<Item extends NavItemLike = NavItemLike> = {
  readonly id: string;
  readonly label?: string;
  readonly items: readonly Item[];
};

/** The settings group of a sector package. */
type SectorSettingsGroup = {
  readonly id: string;
  readonly label: string;
  readonly items: readonly SectorSetting[];
};

export type {
  NavGroupLike,
  NavItemLike,
  RegistrationItem,
  RegistrationPoints,
  ResolvedSection,
  Sector,
  SectorScreen,
  SectorSection,
  SectorSetting,
  SectorSettingValue,
  SectorSettingsGroup,
  SectorSpec,
};
