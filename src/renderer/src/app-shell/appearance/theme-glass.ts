import {
  PLUGIN_THEME_GLASS_BLUR,
  PLUGIN_THEME_GLASS_TINT,
  type PluginThemeGlass
} from '../../../../shared/plugins/artifacts/plugin-theme-glass'

/** Paints (or clears) the theme's glass switch and its blur and tint on the root. The surfaces turn
 *  translucent only while a theme background is painted too; see main.css and native-chat-appearance.css. */
export function applyThemeGlass(
  glass: PluginThemeGlass | undefined,
  root: HTMLElement = document.documentElement
): void {
  if (!glass) {
    root.style.removeProperty('--orca-theme-glass-blur')
    root.style.removeProperty('--orca-theme-glass-tint')
    delete root.dataset.themeGlass
    return
  }
  root.style.setProperty(
    '--orca-theme-glass-blur',
    `${glass.blur ?? PLUGIN_THEME_GLASS_BLUR.default}px`
  )
  root.style.setProperty(
    '--orca-theme-glass-tint',
    String(glass.tint ?? PLUGIN_THEME_GLASS_TINT.default)
  )
  root.dataset.themeGlass = ''
}
