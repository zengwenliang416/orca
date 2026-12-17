import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { getDefaultSettings } from '../../../shared/orca-profiles/constants'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { pluginHostMethodsFor } from '../../../shared/plugins/workers/plugin-host-api'
import { PluginService } from '../plugin-service'
import { installTestPlugin } from '../plugin-service.test-fixture'
import { createPluginAppearanceService } from './plugin-appearance-service-factory'

const cleanups: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) {
    await cleanup()
  }
})

async function startHost() {
  const root = await mkdtemp(join(tmpdir(), 'orca-appearance-methods-'))
  const consents: Record<string, string> = {}
  let service: PluginService | null = null
  const state: { settings: GlobalSettings } = { settings: getDefaultSettings(root) }
  cleanups.push(async () => {
    await service?.dispose()
    await rm(root, { recursive: true, force: true })
  })
  const appearance = createPluginAppearanceService(
    {
      getSettings: () => state.settings,
      updateSettings: (updates) => {
        state.settings = { ...state.settings, ...updates }
      }
    },
    root,
    () => service
  )
  service = new PluginService({
    userDataPath: root,
    hostVersion: '1.4.312',
    isPluginSystemEnabled: () => true,
    getDisabledPlugins: () => [],
    getPluginConsents: () => consents,
    getDevPluginPaths: () => [],
    appearance
  })
  service.setRuntimeDelegate({
    resolveActiveWorktreeContext: async () => null,
    listTerminals: async () => ({ terminals: [] }),
    sendTerminal: async () => ({ accepted: false }),
    dispatchPluginNotification: async () => ({ delivered: false })
  })
  await service.initialize()
  const install = async (
    id: string,
    capabilities: string[],
    contributes?: Record<string, unknown>,
    files: Record<string, string> = {}
  ) => {
    const plugin = await installTestPlugin(
      root,
      {
        id,
        manifestVersion: 2,
        execution: 'trusted-worker',
        main: 'worker.mjs',
        engines: { orca: '>=1.4.312' },
        capabilities: capabilities.map((kind) => ({ kind })),
        ...(contributes ? { contributes } : {})
      },
      { 'worker.mjs': 'export default function () {}', ...files }
    )
    consents[plugin.pluginKey] = plugin.consentFingerprint
    await service!.refresh()
    return plugin.pluginKey
  }
  const call = (pluginKey: string, method: string, params: unknown) =>
    service!.executeHostCall(pluginKey, method, params, 'worker')
  const themes = () => service!.contentPacks.themes.list()
  return { state, appearance, install, call, themes }
}

it(
  'sets Background Opacity only for appearance:write callers and only within 0..1',
  async () => {
    const host = await startHost()
    expect(pluginHostMethodsFor('worker')).toContain('appearance.setBackgroundOpacity')
    const before = host.state.settings
    const reader = await host.install('reader', ['storage:own'])
    expect(
      await host.call(reader, 'appearance.setBackgroundOpacity', { opacity: 0.4 })
    ).toMatchObject({ ok: false, code: 'capability_denied' })
    const writer = await host.install('writer', ['appearance:write'])
    for (const params of [{ opacity: 1.5 }, { opacity: -0.1 }, { opacity: '0.4' }, {}]) {
      expect(await host.call(writer, 'appearance.setBackgroundOpacity', params)).toMatchObject({
        ok: false,
        code: 'invalid_params'
      })
    }
    expect(host.state.settings).toBe(before)
    expect(
      await host.call(writer, 'appearance.setBackgroundOpacity', { opacity: 0.4 })
    ).toMatchObject({ ok: true, value: { opacity: 0.4, delivery: 'set' } })
    expect(host.state.settings).toEqual({ ...before, terminalBackgroundOpacity: 0.4 })
  },
  // Why: the first host call lazily imports the whole host-call runtime, which a cold transform cache makes slow.
  60_000
)

it("selects only the caller's own installed app themes, each in its own mode", async () => {
  const host = await startHost()
  expect(pluginHostMethodsFor('worker')).toContain('appearance.selectTheme')
  const theme = (base: string) =>
    JSON.stringify({ base, tokens: { '--background': '#101218', '--foreground': '#eeeeee' } })
  const themes = {
    themes: [
      { id: 'night', title: 'Night', path: 'night.json' },
      { id: 'day', title: 'Day', path: 'day.json' }
    ]
  }
  const files = { 'night.json': theme('dark'), 'day.json': theme('light') }
  await host.install('other', ['storage:own'], themes, files)
  const owner = await host.install('owner', ['appearance:write'], themes, files)
  const select = (params: unknown) => host.call(owner, 'appearance.selectTheme', params)
  const refused = { ok: false, code: 'invalid_params' }
  const before = host.state.settings
  for (const params of [
    {},
    { dark: 'plugin:samples.other/night' },
    { dark: 'plugin:samples.owner/missing' },
    { dark: 'plugin:samples.owner/day' },
    { light: 'plugin:samples.owner/night' },
    { dark: 'plugin:samples.owner/runtime-dark' },
    { dark: 'plugin:samples.owner/night', extra: true }
  ]) {
    expect(await select(params)).toMatchObject(refused)
  }
  expect(host.state.settings).toBe(before)

  expect(
    await select({ dark: 'plugin:samples.owner/night', light: 'plugin:samples.owner/day' })
  ).toMatchObject({
    ok: true,
    value: {
      dark: 'plugin:samples.owner/night',
      light: 'plugin:samples.owner/day',
      delivery: 'selected'
    }
  })
  expect(host.state.settings).toEqual({
    ...before,
    pluginAppThemeDark: 'plugin:samples.owner/night',
    pluginAppThemeLight: 'plugin:samples.owner/day'
  })
  expect(await select({ dark: 'plugin:samples.owner/night' })).toMatchObject({
    ok: true,
    value: { dark: 'plugin:samples.owner/night', light: null, delivery: 'selected' }
  })
  expect(host.state.settings.pluginAppThemeLight).toBe('plugin:samples.owner/day')
}, 60_000)
