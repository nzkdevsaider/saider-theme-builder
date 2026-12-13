export type ColorScheme = "light" | "dark";
export const modeLabel = (scheme: ColorScheme) => (scheme === "dark" ? "Dark" : "Light");

export type VarType = "COLOR" | "FLOAT" | "STRING" | "BOOLEAN";

export type VarValue =
  | { kind: "alias"; targetId: string }
  | { kind: "literal"; value: string | number | boolean }
  | { kind: "none" };

export interface VarSnap {
  id: string;
  name: string;
  collectionId: string;
  type: VarType;
  scopes: string[];
  value: VarValue;
  rawValue?: string;
}

export interface CollectionMeta {
  kind?: "system" | "theme";
  system?: string;
  systemVersion?: number;
  theme?: string;
  schemaVersion?: number;
  isDefault?: boolean;
  colorScheme?: ColorScheme;
  prefersDark?: boolean;
  depth?: 0 | 1;
  noise?: 0 | 1;
}

export interface CollectionSnap {
  id: string;
  name: string;
  modes: { modeId: string; name: string }[];
  meta: CollectionMeta;
  variableIds: string[];
}

export interface Snapshot {
  rootSystem: string | null;
  collections: CollectionSnap[];
  variables: Record<string, VarSnap>;
}

export const THEME_PREFIX = "Theme / ";
export const systemCollectionName = (label: string) => `Saider / ${label}`;
export const themeCollectionName = (theme: string) => THEME_PREFIX + theme;
