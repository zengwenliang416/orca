import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyCodexLookDefaults } from '../../../shared/pets/codex-pet-sprite-defaults'
import { PetImportError } from '../../../shared/pets/pet-import-failure-copy'
import { applyCodexPetDefaults } from './pet-bundle'
import { buildBundleSprite } from './pet-bundle-sprite-metadata'

vi.mock('electron', () => ({ nativeImage: {} }))

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

/** A WebP whose VP8X header declares the size; the importer reads only the header. */
function webpSheet(width: number, height: number): string {
  const vp8x = Buffer.alloc(18)
  vp8x.write('VP8X', 0, 'ascii')
  vp8x.writeUInt32LE(10, 4)
  vp8x.writeUIntLE(width - 1, 12, 3)
  vp8x.writeUIntLE(height - 1, 15, 3)
  const riff = Buffer.alloc(12)
  riff.write('RIFF', 0, 'ascii')
  riff.writeUInt32LE(4 + vp8x.byteLength, 4)
  riff.write('WEBP', 8, 'ascii')
  const dir = mkdtempSync(join(tmpdir(), 'orca-pet-sheet-'))
  tempDirs.push(dir)
  const path = join(dir, 'spritesheet.webp')
  writeFileSync(path, Buffer.concat([riff, vp8x]))
  return path
}

describe('Codex v2 sheets', () => {
  it('carries the 16 look directions on an 8×11 v2 import', async () => {
    const sprite = await buildBundleSprite(
      applyCodexPetDefaults({ spriteVersionNumber: 2 }),
      webpSheet(1536, 2288)
    )
    expect(sprite?.lookDirections).toEqual({ firstRow: 9, count: 16 })
    expect(sprite?.rows).toBe(11)
  })

  it('refuses a v2 sheet that is not 8×11, and reads no look rows without the version', async () => {
    const refusal = buildBundleSprite(
      applyCodexPetDefaults({ spriteVersionNumber: 2 }),
      webpSheet(1536, 1872)
    )
    await expect(refusal).rejects.toBeInstanceOf(PetImportError)
    await expect(refusal).rejects.toMatchObject({
      failure: { errorCode: 'sheetV2GridMismatch' }
    })
    const v1 = await buildBundleSprite(applyCodexPetDefaults({}), webpSheet(1536, 2288))
    expect(v1?.lookDirections).toBeUndefined()
  })

  it('gives a v2 sheet imported before look rows were read its look directions at render time', async () => {
    const saved = await buildBundleSprite(applyCodexPetDefaults({}), webpSheet(1536, 2288))
    expect(applyCodexLookDefaults(saved!).lookDirections).toEqual({ firstRow: 9, count: 16 })
    const nineRows = await buildBundleSprite(applyCodexPetDefaults({}), webpSheet(1536, 1872))
    expect(applyCodexLookDefaults(nineRows!).lookDirections).toBeUndefined()
  })
})
