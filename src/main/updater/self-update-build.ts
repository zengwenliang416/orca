import { app } from 'electron'

/** Substituted by electron.vite.config.ts for Orca Custom; absent in tests, which keep upstream updater behavior. */
declare const ORCA_CUSTOM_BUILD: boolean | undefined

/** Orca Custom merges unreleased PRs locally; an official release would overwrite it, so it never self-updates. */
export function isSelfUpdatingBuild(): boolean {
  const isCustomBuild =
    // oxlint-disable-next-line unicorn/no-typeof-undefined -- undeclared outside electron-vite builds; a bare read throws.
    typeof ORCA_CUSTOM_BUILD !== 'undefined' && ORCA_CUSTOM_BUILD
  return app.isPackaged && !isCustomBuild
}
