import { rename, rm } from 'node:fs/promises'
import { extname } from 'node:path'
import type { MediaInfo } from '@shared/types'
import { FORMAT_GUARD, type EnginePaths } from './args'
import { EngineError, mapError } from './errors'
import { run } from './run'

interface ProbeStream {
  codec_type?: string
  codec_name?: string
  width?: number
  height?: number
  avg_frame_rate?: string
  color_transfer?: string
  pix_fmt?: string
  disposition?: { attached_pic?: number }
}

export interface Probe extends MediaInfo { pixFmt?: string; duration?: number; cover?: boolean; subtitles?: boolean }

export function parseProbe(json: string, file: string): Probe {
  const data = JSON.parse(json) as { streams?: ProbeStream[]; format?: { duration?: string } }
  const streams = data.streams ?? []
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  const audio = streams.find((s) => s.codec_type === 'audio')
  const [num = 0, den = 1] = (video?.avg_frame_rate ?? '').split('/').map(Number)
  return {
    width: video?.width,
    height: video?.height,
    fps: video && num && den ? Math.round((num / den) * 100) / 100 : undefined,
    hdr: video ? /smpte2084|arib-std-b67/.test(video.color_transfer ?? '') : undefined,
    vcodec: video?.codec_name,
    acodec: audio?.codec_name,
    container: extname(file).slice(1).toLowerCase(),
    pixFmt: video?.pix_fmt,
    cover: streams.some((s) => !!s.disposition?.attached_pic),
    subtitles: streams.some((s) => s.codec_type === 'subtitle'),
    duration: Number(data.format?.duration) || undefined
  }
}

export async function probe(paths: EnginePaths, file: string, signal?: AbortSignal): Promise<Probe> {
  const args = ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', ...FORMAT_GUARD, file]
  const result = await run(paths.ffprobe, args, { signal, capture: true, timeoutMs: 60_000 })
  if (result.code !== 0) throw new EngineError('unknown', result.stderr.trim().slice(-300))
  return parseProbe(result.stdout, file)
}

export function needsUniversal(media: Probe): { video: boolean; audio: boolean; any: boolean } {
  const video = !!media.vcodec && (media.vcodec !== 'h264' || !/^yuvj?420p$/.test(media.pixFmt ?? ''))
  const audio = !!media.acodec && media.acodec !== 'aac'
  return { video, audio, any: video || audio || media.container !== 'mp4' }
}

/** H.264 + AAC MP4 üretir; uyan akışlar yeniden kodlanmaz. Yeni dosya yolunu döndürür. */
export async function toUniversal(
  paths: EnginePaths, file: string, media: Probe, signal: AbortSignal, onProgress: (fraction: number) => void
): Promise<string> {
  const need = needsUniversal(media)
  if (!need.any) return file
  const stem = file.slice(0, -extname(file).length)
  const temp = `${stem}.conv.mp4`
  const args = [
    '-y', '-v', 'error', '-nostats', '-progress', 'pipe:1', ...FORMAT_GUARD, '-i', file,
    '-map', '0:V:0?', '-map', '0:a?', '-map', '0:s?', '-map_metadata', '0', '-map_chapters', '0',
    // Kapak görseli ikinci görüntü akışı olarak aynen kopyalanır.
    ...(media.cover ? ['-map', '0:v:disp:attached_pic', '-c:v:1', 'copy', '-disposition:v:1', 'attached_pic'] : []),
    ...(need.video ? ['-c:v:0', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt:v:0', 'yuv420p'] : ['-c:v:0', 'copy']),
    ...(need.audio ? ['-c:a', 'aac', '-b:a', '320k'] : ['-c:a', 'copy']),
    '-c:s', 'mov_text', '-movflags', '+faststart', temp
  ]
  const result = await run(paths.ffmpeg, args, {
    signal,
    onStdout: (line) => {
      const us = /^out_time_us=(\d+)/.exec(line)?.[1]
      if (us && media.duration) onProgress(Math.min(1, Number(us) / 1e6 / media.duration))
    }
  })
  if (result.code !== 0) {
    await rm(temp, { force: true })
    throw new EngineError(mapError(result.stderr).code, mapError(result.stderr).detail)
  }
  const target = `${stem}.mp4`
  await rm(file, { force: true })
  await rename(temp, target)
  return target
}
