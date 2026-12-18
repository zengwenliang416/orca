import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { PluginThemeRegistration } from '../../../shared/plugins/artifacts/plugin-theme-artifact'

export type InstalledThemeId = `plugin:${string}`

function isInstalledThemeId(value: string | null | undefined): value is InstalledThemeId {
  return value?.startsWith('plugin:') === true
}

/** The installed theme whose background a runtime color theme keeps: the theme selected in the
 *  colors' mode, or, when that is already this owner's runtime theme, the one it kept before. */
export function keptBackgroundSource(input: {
  pluginKey: string
  base: 'dark' | 'light'
  settings: GlobalSettings
  previous: string | undefined
}): InstalledThemeId | undefined {
  const selected =
    input.base === 'dark' ? input.settings.pluginAppThemeDark : input.settings.pluginAppThemeLight
  if (selected === `plugin:${input.pluginKey}/runtime-${input.base}`) {
    return isInstalledThemeId(input.previous) ? input.previous : undefined
  }
  return isInstalledThemeId(selected) ? selected : undefined
}

/** Lends the source theme's registered background, and its glass unless the runtime theme sets its own, to a
 *  runtime theme. Only listed installed themes of the same mode lend one, so a disabled or removed source leaves
 *  no background. */
export function withKeptBackground(
  theme: PluginThemeRegistration,
  source: string | undefined,
  installed: readonly PluginThemeRegistration[]
): PluginThemeRegistration {
  const lender = source
    ? installed.find((entry) => entry.id === source && entry.base === theme.base)
    : undefined
  if (!lender?.background) {
    return theme
  }
  const glass = theme.glass ?? lender.glass
  return {
    ...theme,
    background: lender.background,
    ...(glass ? { glass } : {}),
    revision: `${theme.revision}:${lender.revision}`.slice(0, 128)
  }
}
