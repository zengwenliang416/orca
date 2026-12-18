import { useEffect, useState } from 'react'

/** Rows of fully transparent pixels under the drawing in an RGBA buffer, so feet can stand on an edge. */
export function transparentBottomRows(
  rgba: ArrayLike<number>,
  width: number,
  height: number
): number {
  for (let row = height - 1; row >= 0; row--) {
    for (let x = 0; x < width; x++) {
      if (rgba[(row * width + x) * 4 + 3] > 8) {
        return height - 1 - row
      }
    }
  }
  return height
}

/** Rows of fully transparent pixels above the drawing, so a badge can sit on the pet's head. */
export function transparentTopRows(rgba: ArrayLike<number>, width: number, height: number): number {
  for (let row = 0; row < height; row++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(row * width + x) * 4 + 3] > 8) {
        return row
      }
    }
  }
  return height
}

/** A rectangle of the source image, in the image's own pixels. */
export type PetSourceCrop = { x: number; y: number; width: number; height: number }

export type PetFootInset = {
  /** Share of the measured area's height that is transparent under the feet; 0 until measured. */
  fraction: number
  /** Share of the measured area's height that is transparent above the head; 0 until measured. */
  topFraction: number
  /** The image's own size, for an image drawn whole; null until loaded. */
  natural: { width: number; height: number } | null
  /** A still of the first frame of an image drawn whole, shown while motion is paused; null until loaded. */
  posterUrl: string | null
}

const UNMEASURED: PetFootInset = { fraction: 0, topFraction: 0, natural: null, posterUrl: null }

/** Measures, once per image and crop, how much transparent space sits under the pet's feet and above its head in
 *  `crop` (or the whole first frame), so the pet stands its feet on an edge and wears its badge on its head; a whole
 *  image also yields a still. */
export function usePetFootInset(url: string, crop: PetSourceCrop | null): PetFootInset {
  const [inset, setInset] = useState<{ key: string } & PetFootInset>({ key: '', ...UNMEASURED })
  const cx = crop?.x ?? 0
  const cy = crop?.y ?? 0
  const cw = crop?.width ?? null
  const ch = crop?.height ?? null
  const key = `${url}#${cx},${cy},${cw},${ch}`
  useEffect(() => {
    let cancelled = false
    const image = new Image()
    image.onload = () => {
      const area = {
        x: cx,
        y: cy,
        width: cw ?? image.naturalWidth,
        height: ch ?? image.naturalHeight
      }
      if (cancelled || area.width <= 0 || area.height <= 0) {
        return
      }
      const canvas = document.createElement('canvas')
      canvas.width = area.width
      canvas.height = area.height
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) {
        return
      }
      context.drawImage(
        image,
        area.x,
        area.y,
        area.width,
        area.height,
        0,
        0,
        area.width,
        area.height
      )
      let pixels: Uint8ClampedArray
      try {
        pixels = context.getImageData(0, 0, area.width, area.height).data
      } catch {
        // A cross-origin image taints the canvas; such a pet keeps its drawn box on the edge.
        return
      }
      const rows = transparentBottomRows(pixels, area.width, area.height)
      const empty = rows >= area.height
      setInset({
        key,
        fraction: empty ? 0 : rows / area.height,
        topFraction: empty ? 0 : transparentTopRows(pixels, area.width, area.height) / area.height,
        natural: { width: image.naturalWidth, height: image.naturalHeight },
        posterUrl: cw === null ? canvas.toDataURL('image/png') : null
      })
    }
    image.src = url
    return () => {
      cancelled = true
    }
  }, [key, url, cx, cy, cw, ch])
  return inset.key === key ? inset : UNMEASURED
}
