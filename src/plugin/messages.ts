import type { Fix, Issue } from "../core/doctor";
import type { AppError } from "../core/errors";
import type { ColorScheme } from "../core/model";
import type { ImportPlan } from "../core/parser";
import type { FontKey } from "../core/schema";
import type { ThemeInfo } from "../core/themes";
import type { Locale } from "../i18n/locale";

export type Command =
  | { type: "refresh" }
  | { type: "install-system"; system: string }
  | { type: "migrate-system"; system: string }
  | { type: "create-theme"; plan: ImportPlan }
  | { type: "update-theme"; id: string; values: Record<string, string>; scheme?: ColorScheme }
  | { type: "update-theme-meta"; id: string; prefersDark?: boolean; depth?: 0 | 1; noise?: 0 | 1; fonts?: Partial<Record<FontKey, string>> }
  | { type: "add-theme-mode"; id: string; scheme: ColorScheme; values: Record<string, string> }
  | { type: "remove-theme-mode"; id: string; scheme: ColorScheme }
  | { type: "set-theme-scheme"; id: string; scheme: ColorScheme }
  | { type: "rename-theme"; id: string; name: string }
  | { type: "set-default"; id: string }
  | { type: "delete-theme"; id: string }
  | { type: "apply-fixes"; fixes: Fix[] }
  | { type: "set-locale"; locale: Locale }
  | { type: "notify"; message: string; error?: boolean };

export type ToUi =
  | { type: "state"; state: PluginState }
  | { type: "fatal"; error: AppError }
  | { type: "result"; requestId: number; ok: boolean; error?: AppError; data?: unknown };

export interface FixReport {
  done: number;
  failed: AppError[];
}

export interface PluginState {
  systemId: string | null;
  schemaVersion: number;
  locale: Locale | null;
  themes: ThemeInfo[];
  issues: Issue[];
}

export interface Envelope {
  requestId: number;
  command: Command;
}
