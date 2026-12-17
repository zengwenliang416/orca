import { expect, it } from 'vitest'
import { parsePluginAppThemeArtifact } from './plugin-theme-artifact'

const TOKENS = { '--background': '#101010', '--foreground': '#f0f0f0' }
const theme = (glass: unknown): string => JSON.stringify({ base: 'dark', tokens: TOKENS, glass })

it('keeps glass within bounds, refuses anything else when authoring, and reads it as unset when installed', () => {
  expect(
    parsePluginAppThemeArtifact(JSON.stringify({ base: 'dark', tokens: TOKENS }))
  ).not.toHaveProperty('glass')
  for (const glass of [{ blur: 0, tint: 0.6 }, { blur: 32, tint: 1 }, {}]) {
    expect(parsePluginAppThemeArtifact(theme(glass), 'strict').glass).toEqual(glass)
  }
  for (const glass of [{ tint: 0.59 }, { tint: 1.1 }, { blur: -1 }, { blur: 33 }, { opacity: 1 }]) {
    expect(() => parsePluginAppThemeArtifact(theme(glass), 'strict')).toThrow()
  }
  expect(parsePluginAppThemeArtifact(theme({ blur: 99, tint: 0.8, later: 1 })).glass).toEqual({
    tint: 0.8
  })
  expect(parsePluginAppThemeArtifact(theme('frosted')).glass).toBeUndefined()
})
