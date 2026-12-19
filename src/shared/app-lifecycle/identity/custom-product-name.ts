/** Substituted in main and renderer builds by config/orca-custom-defines.cjs; absent in tests. */
declare const ORCA_CUSTOM_PRODUCT_NAME: string | undefined

/** The bundle's display name for an Orca Custom build, or null. app.name stays "Orca": it names the
 *  shared userData folder and Keychain service, so only user-facing labels use this. */
export function customProductName(): string | null {
  // oxlint-disable-next-line unicorn/no-typeof-undefined -- undeclared outside electron-vite builds; a bare read throws.
  return typeof ORCA_CUSTOM_PRODUCT_NAME !== 'undefined' ? ORCA_CUSTOM_PRODUCT_NAME : null
}

/** The name window titles show: the custom build's display name, else "Orca". */
export function productDisplayName(): string {
  return customProductName() ?? 'Orca'
}
