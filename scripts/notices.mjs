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
const { engines } = JSON.parse(readFileSync('scripts/engines.lock.json', 'utf8'))
const sources = [
  'Kaynak kodlar / Source code',
  'Videofly: https://github.com/ucsahinn/videofly',
  `yt-dlp ${engines.ytdlp.version}: https://github.com/yt-dlp/yt-dlp/tree/${engines.ytdlp.version}`,
  `FFmpeg ${engines.ffmpeg.version}: https://ffmpeg.org/releases/ffmpeg-${engines.ffmpeg.version}.tar.xz, https://www.gyan.dev/ffmpeg/builds/`,
  `Deno ${engines.deno.version}: https://github.com/denoland/deno/tree/${engines.deno.version}`,
  `whisper.cpp ${engines.whisper.version} (MIT): https://github.com/ggml-org/whisper.cpp/tree/${engines.whisper.version}`,
  'Whisper model (MIT, OpenAI): https://github.com/openai/whisper, https://huggingface.co/ggerganov/whisper.cpp',
  'Microsoft Visual C++ Runtime (Microsoft Visual Studio redistributable): whisper klasöründeki / in the whisper folder msvcp140, vcruntime140, vcomp140'
].join('\n')
mkdirSync('dist', { recursive: true })
writeFileSync('dist/THIRD_PARTY_NOTICES.txt', [intro, sources, ...parts].join(`\n\n${'='.repeat(72)}\n\n`) + '\n')
