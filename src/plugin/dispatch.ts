import { diagnose } from "../core/doctor";
import { SCHEMA_VERSION } from "../core/schema";
import { readThemes } from "../core/themes";
import type { Locale } from "../i18n/locale";
import type { Command, PluginState } from "./messages";
import type { Repository } from "./repository";

export interface DispatchHost {
  repo: Repository;
  setLocale(locale: Locale): Promise<void> | void;
  notify(message: string, error?: boolean): void;
}

export async function buildPluginState(repo: Repository, locale: Locale | null): Promise<PluginState> {
  const snapshot = await repo.snapshot();
  const systemCol = snapshot.collections.find((c) => c.meta.kind === "system");
  return {
    systemId: systemCol?.meta.system ?? null,
    schemaVersion: SCHEMA_VERSION,
    locale,
    themes: readThemes(snapshot),
    issues: diagnose(snapshot),
  };
}

export async function dispatchCommand(host: DispatchHost, command: Command): Promise<unknown> {
  switch (command.type) {
    case "refresh":
      return;
    case "install-system":
      return host.repo.installSystem(command.system);
    case "migrate-system":
      return host.repo.migrateSystem(command.system);
    case "create-theme":
      return host.repo.createTheme(command.plan);
    case "update-theme":
      return host.repo.updateTheme(command.id, command.values, command.scheme);
    case "update-theme-meta":
      return host.repo.updateThemeMeta(command.id, {
        prefersDark: command.prefersDark,
        depth: command.depth,
        noise: command.noise,
        fonts: command.fonts,
      });
    case "add-theme-mode":
      return host.repo.addThemeMode(command.id, command.scheme, command.values);
    case "remove-theme-mode":
      return host.repo.removeThemeMode(command.id, command.scheme);
    case "set-theme-scheme":
      return host.repo.setThemeScheme(command.id, command.scheme);
    case "rename-theme":
      return host.repo.renameTheme(command.id, command.name);
    case "set-default":
      return host.repo.setDefault(command.id);
    case "delete-theme":
      return host.repo.deleteTheme(command.id);
    case "apply-fixes":
      return host.repo.applyFixes(command.fixes);
    case "set-locale":
      await host.setLocale(command.locale);
      return;
    case "notify":
      host.notify(command.message, !!command.error);
      return;
  }
}
