import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { writeSecureFile } from '../../../shared/secure-storage/secure-file'
import type { PluginThemeRegistration } from '../../../shared/plugins/artifacts/plugin-theme-artifact'
import type { PluginTerminalThemeRegistration } from '../../../shared/plugins/artifacts/plugin-terminal-theme-artifact'
import type {
  PluginHostParams,
  PluginHostResult
} from '../../../shared/plugins/workers/plugin-host-api'
import type { DiscoveredPlugin, ValidDiscoveredPlugin } from '../discovery/plugin-discovery'
import { isInvalidDiscoveredPlugin } from '../discovery/plugin-discovery'
import { pluginDataDir } from '../storage/plugin-storage-store'
import {
  PluginHostCallError,
  type PluginHostCallScope
} from '../workers/host-api/plugin-host-call-scope'
import {
  PLUGIN_APPEARANCE_SELECTION_SETTINGS,
  preparePluginAppearanceColors,
  type PreparedPluginAppearance
} from './plugin-appearance-colors'
import { prepareOwnThemeSelection } from './plugin-appearance-own-theme-selection'
import { keptBackgroundSource, withKeptBackground } from './plugin-appearance-kept-background'
import {
  pluginAppearanceSnapshotSchema,
  type PluginAppearanceSnapshot
} from './plugin-appearance-snapshot'

export type PluginAppearanceSettingsStore = {
  getSettings(): GlobalSettings
  updateSettings(updates: Partial<GlobalSettings>): void
}

type Snapshot = PluginAppearanceSnapshot
type OwnedTheme = PreparedPluginAppearance & { backgroundFrom?: string }
type OwnerState = { snapshot: Snapshot; themes: OwnedTheme[] }

function assertActive(scope: PluginHostCallScope): void {
  scope.assertActive()
  if (scope.signal?.aborted) {
    throw new PluginHostCallError('cancelled', 'appearance update was cancelled')
  }
}

export class PluginAppearanceService {
  // Why random revisions: ABA settings changes must still invalidate stale conditional writes.
  private readonly owners = new Map<string, OwnerState>()
  private revision = randomBytes(32).toString('hex')
  private fingerprint: string | null = null

  constructor(
    private readonly options: {
      pluginsDataDir: string
      settings: PluginAppearanceSettingsStore
      approved: (pluginKey: string) => ValidDiscoveredPlugin | null
      changed: () => void
      warn: (pluginKey: string, message: string) => void
      installedAppThemes: () => readonly PluginThemeRegistration[]
    }
  ) {}

  /** Current conditional-update revision for the desktop appearance selection. */
  read(): PluginHostResult<'appearance.read'> {
    const settings = this.options.settings.getSettings()
    const selection = {
      theme: settings.theme,
      appDark: settings.pluginAppThemeDark,
      appLight: settings.pluginAppThemeLight,
      editorDark: settings.editorThemeDark,
      editorLight: settings.editorThemeLight,
      terminalDark: settings.terminalThemeDark,
      terminalLight: settings.terminalThemeLight,
      separate: settings.terminalUseSeparateLightTheme,
      palettes: settings.terminalPluginPalettes,
      terminalOverrides: settings.terminalColorOverrides,
      terminalOverridesLight: settings.terminalColorOverridesLight,
      resources: [...this.owners]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, value]) => [key, value.snapshot])
    }
    const fingerprint = createHash('sha256').update(JSON.stringify(selection)).digest('hex')
    if (fingerprint !== this.fingerprint) {
      this.fingerprint = fingerprint
      this.revision = randomBytes(32).toString('hex')
    }
    return { revision: this.revision }
  }

  /** Invalidates the revision when the user or another writer changes the selection. */
  settingsChanged(updates: Partial<GlobalSettings>): void {
    if (Object.keys(updates).some((key) => PLUGIN_APPEARANCE_SELECTION_SETTINGS.has(key))) {
      this.fingerprint = null
      this.revision = randomBytes(32).toString('hex')
    }
  }

  /** Validates, persists, and selects one owner's colors; restores the prior snapshot on settings failure. */
  apply(
    pluginKey: string,
    input: PluginHostParams<'appearance.apply'>,
    scope: PluginHostCallScope
  ): PluginHostResult<'appearance.apply'> {
    const { backgroundFrom: _kept, ...result } = this.publish(pluginKey, input, scope, false)
    return result
  }

  /** As `apply`, but the runtime theme keeps the background of the theme it replaces. */
  applyKeepingBackground(
    pluginKey: string,
    input: PluginHostParams<'appearance.applyKeepingBackground'>,
    scope: PluginHostCallScope
  ): PluginHostResult<'appearance.applyKeepingBackground'> {
    return this.publish(pluginKey, input, scope, true)
  }

  private publish(
    pluginKey: string,
    input: PluginHostParams<'appearance.apply'>,
    scope: PluginHostCallScope,
    keepBackground: boolean
  ): PluginHostResult<'appearance.applyKeepingBackground'> {
    assertActive(scope)
    const plugin = this.options.approved(pluginKey)
    if (!plugin) {
      throw new PluginHostCallError('consent_required', 'appearance owner is not enabled')
    }
    if (input.expectedRevision !== this.read().revision) {
      throw new PluginHostCallError(
        'conflict',
        'appearance changed; read a new revision before applying'
      )
    }
    const current = this.options.settings.getSettings()
    const prepared = preparePluginAppearanceColors(pluginKey, plugin.manifest.name, input, current)
    const previous = this.owners.get(pluginKey)
    const base = prepared.app.base
    const backgroundFrom = keepBackground
      ? keptBackgroundSource({
          pluginKey,
          base,
          settings: current,
          previous: previous?.snapshot[base]?.backgroundFrom
        })
      : undefined
    const next: Snapshot = {
      ...(previous?.snapshot ?? { schemaVersion: 1 }),
      [base]: {
        app: input.app,
        terminal: input.terminal,
        ...(backgroundFrom && { backgroundFrom })
      }
    }
    const staged = this.prepare(plugin, next)
    assertActive(scope)
    this.persist(pluginKey, next)
    this.owners.set(pluginKey, staged)
    try {
      this.options.settings.updateSettings(prepared.settings)
    } catch (error) {
      if (previous) {
        this.owners.set(pluginKey, previous)
      } else {
        this.owners.delete(pluginKey)
      }
      try {
        this.persist(pluginKey, previous?.snapshot ?? { schemaVersion: 1 })
      } catch {
        this.options.warn(
          pluginKey,
          'could not restore the prior persisted appearance after a settings failure'
        )
      }
      throw error
    }
    this.options.changed()
    this.fingerprint = null
    return {
      revision: this.read().revision,
      themeId: prepared.app.id,
      mode: prepared.app.base,
      delivery: 'published',
      backgroundFrom: backgroundFrom ?? null
    }
  }

  /** Selects the caller's own installed app themes in the named slots; mode and terminal stay. */
  selectTheme(
    pluginKey: string,
    input: PluginHostParams<'appearance.selectTheme'>,
    scope: PluginHostCallScope
  ): PluginHostResult<'appearance.selectTheme'> {
    assertActive(scope)
    const patch = prepareOwnThemeSelection(pluginKey, input, this.options.installedAppThemes())
    this.options.settings.updateSettings(patch)
    this.fingerprint = null
    return { light: input.light ?? null, dark: input.dark ?? null, delivery: 'selected' }
  }

  /** Writes Background Opacity, the setting Settings › Terminal › Window edits. */
  setBackgroundOpacity(
    input: PluginHostParams<'appearance.setBackgroundOpacity'>,
    scope: PluginHostCallScope
  ): PluginHostResult<'appearance.setBackgroundOpacity'> {
    assertActive(scope)
    this.options.settings.updateSettings({ terminalBackgroundOpacity: input.opacity })
    return { opacity: input.opacity, delivery: 'set' }
  }

  /** Writes the light/dark mode, the setting Settings › Appearance edits. */
  setThemeMode(
    input: PluginHostParams<'appearance.setThemeMode'>,
    scope: PluginHostCallScope
  ): PluginHostResult<'appearance.setThemeMode'> {
    assertActive(scope)
    this.options.settings.updateSettings({ theme: input.mode })
    return { mode: input.mode }
  }

  /** Reloads persisted snapshots at startup and drops owners that are no longer installed. */
  reconcile(discovered: readonly DiscoveredPlugin[]): void {
    const present = new Set<string>()
    for (const plugin of discovered) {
      if (isInvalidDiscoveredPlugin(plugin)) {
        continue
      }
      present.add(plugin.pluginKey)
      if (this.owners.has(plugin.pluginKey)) {
        continue
      }
      const file = this.file(plugin.pluginKey)
      try {
        if (!existsSync(file)) {
          continue
        }
        if (statSync(file).size > 256 * 1024) {
          throw new Error('appearance snapshot exceeds 256 KiB')
        }
        this.owners.set(
          plugin.pluginKey,
          this.prepare(
            plugin,
            pluginAppearanceSnapshotSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
          )
        )
      } catch (error) {
        this.options.warn(plugin.pluginKey, error instanceof Error ? error.message : String(error))
      }
    }
    for (const key of this.owners.keys()) {
      if (!present.has(key)) {
        this.owners.delete(key)
      }
    }
  }

  /** App themes owned by approved plugins; unapproved owners stay hidden and fall back to built-ins. */
  readonly overlayAppThemes = (
    entries: readonly PluginThemeRegistration[]
  ): readonly PluginThemeRegistration[] =>
    this.overlay(
      entries,
      this.active().map((theme) => withKeptBackground(theme.app, theme.backgroundFrom, entries))
    )

  /** Terminal themes owned by approved plugins; mirrors the app overlay contract. */
  readonly overlayTerminalThemes = (
    entries: readonly PluginTerminalThemeRegistration[]
  ): readonly PluginTerminalThemeRegistration[] =>
    this.overlay(
      entries,
      this.active().map((theme) => theme.terminal)
    )

  private active(): OwnedTheme[] {
    return [...this.owners].flatMap(([key, owner]) =>
      this.options.approved(key) ? owner.themes : []
    )
  }

  private overlay<T extends { id: string }>(
    entries: readonly T[],
    generated: readonly T[]
  ): readonly T[] {
    const ids = new Set(generated.map((entry) => entry.id))
    return [...entries.filter((entry) => !ids.has(entry.id)), ...generated]
  }

  private prepare(plugin: ValidDiscoveredPlugin, state: Snapshot): OwnerState {
    return {
      snapshot: state,
      themes: [state.dark, state.light].flatMap((entry) =>
        entry
          ? [
              {
                ...preparePluginAppearanceColors(
                  plugin.pluginKey,
                  plugin.manifest.name,
                  entry,
                  this.options.settings.getSettings()
                ),
                backgroundFrom: entry.backgroundFrom
              }
            ]
          : []
      )
    }
  }

  private file(pluginKey: string): string {
    return join(pluginDataDir(this.options.pluginsDataDir, pluginKey), 'appearance.json')
  }

  private persist(pluginKey: string, state: Snapshot): void {
    writeSecureFile(this.file(pluginKey), JSON.stringify(state))
  }
}
