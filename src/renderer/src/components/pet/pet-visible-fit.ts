/** Transparent margins of a drawing, as shares of its own width and height. */
export type PetTransparentMargins = { top: number; right: number; bottom: number; left: number }

/** How to draw a pet so its opaque part is `target` px tall: the scale for the source, the drawn size, and the
 *  transparent margins (in drawn px) to hang outside the box, which is then exactly the opaque part. A very wide
 *  drawing is held to twice the target width. */
export type PetVisibleFit = {
  scale: number
  drawn: { width: number; height: number }
  crop: PetTransparentMargins
  box: { width: number; height: number }
}

const MAX_WIDTH_PER_HEIGHT = 2

export function petVisibleFit(
  source: { width: number; height: number },
  margins: PetTransparentMargins,
  target: number
): PetVisibleFit {
  const visibleWidth = source.width * Math.max(0.01, 1 - margins.left - margins.right)
  const visibleHeight = source.height * Math.max(0.01, 1 - margins.top - margins.bottom)
  const scale = Math.min(target / visibleHeight, (target * MAX_WIDTH_PER_HEIGHT) / visibleWidth)
  const drawn = { width: source.width * scale, height: source.height * scale }
  return {
    scale,
    drawn,
    crop: {
      top: margins.top * drawn.height,
      right: margins.right * drawn.width,
      bottom: margins.bottom * drawn.height,
      left: margins.left * drawn.width
    },
    box: { width: visibleWidth * scale, height: visibleHeight * scale }
  }
}
