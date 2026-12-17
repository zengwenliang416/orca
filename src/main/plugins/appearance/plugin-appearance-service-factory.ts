import type { PluginService } from '../plugin-service'
import { getPluginsDataDir } from '../discovery/plugin-discovery'
import {
  PluginAppearanceService,
  type PluginAppearanceSettingsStore
} from './plugin-appearance-service'

/** Wires the appearance service to the desktop settings store and plugin approvals. */
export function createPluginAppearanceService(
  settings: PluginAppearanceSettingsStore,
  userDataPath: string,
  plugins: () => PluginService | null
): PluginAppearanceService {
  return new PluginAppearanceService({
    pluginsDataDir: getPluginsDataDir(userDataPath),
    settings,
    approved: (key) => plugins()?.findApprovedPlugin(key, true) ?? null,
    changed: () => plugins()?.notifyAppearanceChanged(),
    warn: (key, message) => plugins()?.captureLog(key)('warn', message),
    installedAppThemes: () => plugins()?.contentPacks.themes.staticList() ?? []
  })
}
