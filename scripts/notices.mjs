// Arayüzün içine derlenen paketlerin lisans metinlerini tek dosyada toplar; `npm run pack` çağırır.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const packages = [
  'react', 'react-dom', 'scheduler', 'zustand', 'lucide-react',
  '@fontsource-variable/bricolage-grotesque', '@fontsource-variable/onest'
]

const parts = packages.map((name) => {
  const { version, license } = JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8'))
  const text = readFileSync(`node_modules/${name}/LICENSE`, 'utf8').replace(/\r\n/g, '\n').trim()
  return `${name} ${version} (${license})\n\n${text}`
})

const intro = 'Videofly bu açık kaynak paketleri içerir. Motorların lisansları bin klasöründedir.\n'
  + 'Videofly includes these open source packages. Engine licenses are in the bin folder.'
mkdirSync('dist', { recursive: true })
writeFileSync('dist/THIRD_PARTY_NOTICES.txt', [intro, ...parts].join(`\n\n${'='.repeat(72)}\n\n`) + '\n')
