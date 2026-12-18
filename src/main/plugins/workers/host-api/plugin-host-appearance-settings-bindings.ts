import { PLUGIN_HOST_API } from '../../../../shared/plugins/workers/plugin-host-api'
import { bind, type BoundPluginHostMethod } from './plugin-host-method-bind'
import { PluginHostCallError } from './plugin-host-call-scope'

function unavailable(): never {
  throw new PluginHostCallError('unavailable', 'desktop appearance service is unavailable')
}

export const PLUGIN_APPEARANCE_SETTINGS_HANDLERS = {
  'appearance.applyKeepingBackground': bind(
    PLUGIN_HOST_API['appearance.applyKeepingBackground'],
    async (params, { services, scope, pluginId }) =>
      services.appearance
        ? services.appearance.applyKeepingBackground(pluginId, params, scope)
        : unavailable()
  ),
  'appearance.selectTheme': bind(
    PLUGIN_HOST_API['appearance.selectTheme'],
    async (params, { services, scope, pluginId }) =>
      services.appearance ? services.appearance.selectTheme(pluginId, params, scope) : unavailable()
  ),
  'appearance.setBackgroundOpacity': bind(
    PLUGIN_HOST_API['appearance.setBackgroundOpacity'],
    async (params, { services, scope }) =>
      services.appearance ? services.appearance.setBackgroundOpacity(params, scope) : unavailable()
  ),
  'appearance.setThemeMode': bind(
    PLUGIN_HOST_API['appearance.setThemeMode'],
    async (params, { services, scope }) =>
      services.appearance ? services.appearance.setThemeMode(params, scope) : unavailable()
  )
} satisfies Record<string, BoundPluginHostMethod>
