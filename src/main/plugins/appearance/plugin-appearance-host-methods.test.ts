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

it(
  'switches the light/dark mode only for appearance:write callers and only to a known mode',
  async () => {
    const host = await startHost()
    expect(pluginHostMethodsFor('worker')).toContain('appearance.setThemeMode')
    host.state.settings = { ...host.state.settings, theme: 'dark' }
    const before = host.state.settings
    const reader = await host.install('reader', ['storage:own'])
    expect(await host.call(reader, 'appearance.setThemeMode', { mode: 'light' })).toMatchObject({
      ok: false,
      code: 'capability_denied'
    })
    const writer = await host.install('writer', ['appearance:write'])
    for (const params of [{ mode: 'auto' }, { mode: 'light', extra: true }, {}]) {
      expect(await host.call(writer, 'appearance.setThemeMode', params)).toMatchObject({
        ok: false,
        code: 'invalid_params'
      })
    }
    expect(host.state.settings).toBe(before)
    for (const mode of ['light', 'system', 'dark'] as const) {
      expect(await host.call(writer, 'appearance.setThemeMode', { mode })).toMatchObject({
        ok: true,
        value: { mode }
      })
      expect(host.state.settings).toEqual({ ...before, theme: mode })
    }
  },
  // Why: the first host call lazily imports the whole host-call runtime, which a cold transform cache makes slow.
  60_000
)

it(
  "selects only the caller's own installed app themes, each in its own mode",
  async () => {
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
  },
  // Why: the first host call lazily imports the whole host-call runtime, which a cold transform cache makes slow.
  60_000
)

it(
  'keeps the selected theme background under runtime colors, and apply still refuses a background',
  async () => {
    const host = await startHost()
    const app = (extra: Record<string, unknown> = {}) =>
      JSON.stringify({
        base: 'dark',
        tokens: { '--background': '#101218', '--foreground': '#eeeeee', '--primary': '#ff8fd8' },
        ...extra
      })
    const terminal = JSON.stringify({
      schemaVersion: 1,
      mode: 'dark',
      terminal: { background: '#101218', foreground: '#eeeeee', red: '#ff7777' }
    })
    await host.install(
      'pack',
      ['storage:own'],
      { themes: [{ id: 'night', title: 'Night', path: 'night.json' }] },
      {
        'night.json': app({
          background: { path: 'night.webp', opacity: 0.9 },
          glass: { blur: 8, tint: 0.7 }
        }),
        'night.webp': 'x'
      }
    )
    const owner = await host.install('colors', ['appearance:write'])
    const sourceId = 'plugin:samples.pack/night'
    const runtimeId = 'plugin:samples.colors/runtime-dark'
    host.state.settings = { ...host.state.settings, theme: 'dark', pluginAppThemeDark: sourceId }
    const listed = (id: string) => host.themes().find((theme) => theme.id === id)
    const sourceBackground = listed(sourceId)?.background
    expect(sourceBackground?.url).toMatch(/^orca-plugin-image:/)
    const publish = (method: string, appArtifact = app()) =>
      host.call(owner, method, {
        expectedRevision: host.appearance.read().revision,
        app: appArtifact,
        terminal
      })

    const refused = {
      ok: false,
      code: 'invalid_params',
      error: 'runtime backgrounds are not supported'
    }
    const withBackground = app({ background: { path: 'night.webp' } })
    const before = host.state.settings
    expect(await publish('appearance.apply', withBackground)).toMatchObject(refused)
    expect(await publish('appearance.applyKeepingBackground', withBackground)).toMatchObject(
      refused
    )
    expect(host.state.settings).toBe(before)

    for (let round = 0; round < 2; round++) {
      expect(await publish('appearance.applyKeepingBackground')).toMatchObject({
        ok: true,
        value: { themeId: runtimeId, mode: 'dark', backgroundFrom: sourceId }
      })
      expect(host.state.settings.pluginAppThemeDark).toBe(runtimeId)
      expect(listed(runtimeId)?.tokens['--primary']).toBe('#ff8fd8')
      expect(listed(runtimeId)?.background).toEqual(sourceBackground)
      expect(listed(runtimeId)?.glass).toEqual({ blur: 8, tint: 0.7 })
    }

    expect(
      await publish('appearance.applyKeepingBackground', app({ glass: { blur: 4, tint: 0.5 } }))
    ).toMatchObject({ ok: true, value: { backgroundFrom: sourceId } })
    expect(listed(runtimeId)?.background).toEqual(sourceBackground)
    expect(listed(runtimeId)?.glass).toEqual({ blur: 4, tint: 0.5 })

    expect(await publish('appearance.apply')).toMatchObject({
      ok: true,
      value: { themeId: runtimeId }
    })
    expect(listed(runtimeId)?.background).toBeUndefined()
  },
  // Why: the first host call lazily imports the whole host-call runtime, which a cold transform cache makes slow.
  60_000
)
