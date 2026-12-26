// build/icon.svg dosyasından icon.png (512) ve çok boyutlu icon.ico üretir; 24 piksele kadar icon-small.svg kullanılır.
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const dir = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'build')
const svg = await readFile(join(dir, 'icon.svg'), 'utf8')
const small = await readFile(join(dir, 'icon-small.svg'), 'utf8')
const browser = await chromium.launch({ channel: 'msedge' })

async function render(size) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${size <= 24 ? small : svg}`)
  const png = await page.screenshot({ omitBackground: true })
  await page.close()
  return png
}

const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
const images = []
for (const size of sizes) images.push(await render(size))
await writeFile(join(dir, 'icon.png'), await render(512))
await browser.close()

const header = Buffer.alloc(6 + 16 * sizes.length)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(sizes.length, 4)
let offset = header.length
sizes.forEach((size, i) => {
  const at = 6 + 16 * i
  header.writeUInt8(size % 256, at)
  header.writeUInt8(size % 256, at + 1)
  header.writeUInt16LE(1, at + 4)
  header.writeUInt16LE(32, at + 6)
  header.writeUInt32LE(images[i].length, at + 8)
  header.writeUInt32LE(offset, at + 12)
  offset += images[i].length
})
await writeFile(join(dir, 'icon.ico'), Buffer.concat([header, ...images]))
console.log(`icon.png ve icon.ico (${sizes.join(', ')}) yazıldı`)
