// Updated by the lazy asset loader. Do not import the atlas bundle to sample it.
export const atlasCache = { count: 0, bytes: 0 }

// Observe existing renderers only. Weak keys do not extend the lifetime of a detached canvas.
const readings = new WeakMap<HTMLCanvasElement, () => { active: number; count: number; bytes: number }>()

export function trackSpine(canvas: HTMLCanvasElement, context: { restorables: { restore(): void }[] }, active: () => number) {
  readings.set(canvas, () => {
    let count = 0, bytes = 0
    for (const resource of context.restorables) {
      const image = (resource as { getImage?: () => HTMLImageElement }).getImage?.()
      if (!image) continue
      count++
      bytes += image.naturalWidth * image.naturalHeight * 4
    }
    return { active: active(), count, bytes }
  })
}

export function spineStats(root: HTMLElement) {
  let contexts = 0, textures = 0, bytes = 0, active = 0
  for (const canvas of root.querySelectorAll('canvas')) {
    const read = readings.get(canvas)
    if (!read) continue
    const value = read()
    contexts++
    active += value.active
    textures += value.count
    bytes += value.bytes
  }
  return { contexts, textures, bytes, active }
}
