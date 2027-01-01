/** Kapak yapma: yerleşim, çizim ve boyut sınırı. Yalnız data: görselden çizilir, tuval kirlenmez. */
import { coverOk } from './insights'

export const COVER_W = 1280
export const COVER_H = 720
export const JPEG_LIMIT = 2 * 1024 * 1024

export const COLOURS = { white: '#ffffff', black: '#000000', yellow: '#ffc542' } as const
export type Colour = keyof typeof COLOURS
/** 0-8, soldan sağa ve yukarıdan aşağı. */
export type Position = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
export interface CoverText { lines: string[]; position: Position; size: number; colour: Colour; style: 'outline' | 'band'; mirror: boolean }

export const START_TEXT: CoverText = { lines: ['', ''], position: 6, size: 110, colour: 'white', style: 'outline', mirror: false }

/** Seçilen dosya yalnız bellekte okunur. Tarayıcı çözemiyorsa (adı .png olan başka dosya) hata döner. */
export async function readImage(file: File): Promise<string> {
  if (!coverOk(file)) throw new Error('type')
  ;(await createImageBitmap(file)).close()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/** Görselin 16:9 tuvali boşluksuz dolduran orta kesimi. */
export function coverCrop(width: number, height: number): { x: number; y: number; width: number; height: number } {
  const scale = Math.max(COVER_W / width, COVER_H / height)
  const w = COVER_W / scale
  const h = COVER_H / scale
  return { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h }
}

export const dataUrlBytes = (url: string): number => {
  const body = url.slice(url.indexOf(',') + 1)
  return Math.floor((body.length * 3) / 4) - (body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0)
}

/** Sınırın altına inene kadar kalite düşürülür; inmiyorsa null. */
export function fitJpeg(encode: (quality: number) => string, limit = JPEG_LIMIT): { url: string; bytes: number } | null {
  for (let percent = 92; percent >= 32; percent -= 10) {
    const url = encode(percent / 100)
    const bytes = dataUrlBytes(url)
    if (url.startsWith('data:image/jpeg') && bytes < limit) return { url, bytes }
  }
  return null
}

const MARGIN = 48

export function drawCover(context: CanvasRenderingContext2D, image: CanvasImageSource & { width: number; height: number }, text: CoverText, font: string): void {
  const crop = coverCrop(image.width, image.height)
  context.save()
  if (text.mirror) {
    context.translate(COVER_W, 0)
    context.scale(-1, 1)
  }
  context.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, COVER_W, COVER_H)
  context.restore()

  const lines = text.lines.map((l) => l.trim()).filter(Boolean)
  if (!lines.length) return
  const use = (size: number) => (context.font = `700 ${size}px ${font}`)
  let size = text.size
  use(size)
  // Uzun satır tuvalden taşmasın: iki satır aynı oranda küçülür.
  const widest = Math.max(...lines.map((l) => context.measureText(l).width))
  if (widest > COVER_W - 2 * MARGIN) use((size = Math.floor((size * (COVER_W - 2 * MARGIN)) / widest)))

  const column = text.position % 3
  const row = Math.floor(text.position / 3)
  const step = size * 1.24
  const block = step * lines.length
  const top = row === 0 ? MARGIN : row === 1 ? (COVER_H - block) / 2 : COVER_H - MARGIN - block
  const against = text.colour === 'black' ? COLOURS.white : COLOURS.black
  context.textBaseline = 'middle'
  context.textAlign = 'left'
  context.lineJoin = 'round'
  lines.forEach((line, i) => {
    const width = context.measureText(line).width
    const x = column === 0 ? MARGIN : column === 1 ? (COVER_W - width) / 2 : COVER_W - MARGIN - width
    const middle = top + step * (i + 0.5)
    if (text.style === 'band') {
      context.fillStyle = against
      context.fillRect(x - size * 0.18, middle - step / 2, width + size * 0.36, step)
    } else {
      context.strokeStyle = against
      context.lineWidth = size * 0.16
      context.strokeText(line, x, middle)
    }
    context.fillStyle = COLOURS[text.colour]
    context.fillText(line, x, middle)
  })
}
