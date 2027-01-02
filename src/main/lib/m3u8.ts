import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { safeName } from './filenames'

export interface Track { order: number; file: string; duration?: number; title: string }

const marker = (groupId: string) => `#VIDEOFLY:${groupId}`

const ORDER = '#VFTRACK:'

/** Bizim yazdığımız liste mi; öyleyse diskte duran parçaları. */
function readOwn(file: string, folder: string, groupId: string): Track[] | null {
  let lines: string[]
  try {
    lines = readFileSync(file, 'utf8').split('\n')
  } catch {
    return null
  }
  if (lines[1] !== marker(groupId)) return null
  const tracks: Track[] = []
  for (let i = 2; i + 2 < lines.length; i += 3) {
    const info = /^#EXTINF:(-?\d+),(.*)$/.exec(lines[i + 1]!)
    const path = resolve(folder, lines[i + 2]!)
    if (!lines[i]!.startsWith(ORDER) || !info || !existsSync(path)) continue
    tracks.push({ order: Number(lines[i]!.slice(ORDER.length)) || 0, file: path, duration: Number(info[1]) > 0 ? Number(info[1]) : undefined, title: info[2]! })
  }
  return tracks
}

/**
 * Grubun çalma listesini yazar; aynı adlı yabancı dosyaya dokunmaz. Listeden silinmiş ama dosyası duran
 * parçalar korunur. Parça kalmadıysa bizimki silinir. Yazılan dosyanın yolunu döndürür.
 */
export function writeM3u8(folder: string, name: string, groupId: string, tracks: Track[]): string | null {
  const base = safeName(name, 80, 'liste')
  let target: string | undefined
  let free: string | undefined
  let previous: Track[] = []
  for (let n = 1; n < 100 && !target; n++) {
    const candidate = join(folder, `${base}${n > 1 ? ` (${n})` : ''}.m3u8`)
    if (!existsSync(candidate)) {
      free ??= candidate
      continue
    }
    const own = readOwn(candidate, folder, groupId)
    if (own) {
      target = candidate
      previous = own
    }
  }
  const listed = new Set(tracks.map((t) => resolve(t.file)))
  const all = [...tracks, ...previous.filter((t) => !listed.has(t.file))].sort((a, b) => a.order - b.order)
  if (!all.length) {
    if (target) rmSync(target, { force: true })
    return null
  }
  target ??= free
  if (!target) return null
  const lines = ['#EXTM3U', marker(groupId)]
  for (const track of all) {
    const path = relative(folder, track.file)
    lines.push(`${ORDER}${track.order}`, `#EXTINF:${track.duration ? Math.round(track.duration) : -1},${track.title.replace(/\s+/g, ' ')}`)
    // '#' ile başlayan satır yorum sayılır.
    lines.push(path.startsWith('#') ? `./${path}` : path)
  }
  const temp = `${target}.vftmp`
  try {
    writeFileSync(temp, `${lines.join('\n')}\n`, 'utf8')
    renameSync(temp, target)
  } catch (e) {
    // Disk dolu ya da liste kilitli: kullanıcının klasöründe artık kalmasın.
    rmSync(temp, { force: true })
    throw e
  }
  return target
}
