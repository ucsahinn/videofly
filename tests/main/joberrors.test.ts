import { describe, expect, it } from 'vitest'
import { mapError, mapJobError } from '../../src/main/engine/errors'

describe('iş hataları', () => {
  it('sessiz videodan ses istenince no_video döner', () => {
    for (const line of [
      'ERROR: Postprocessing: WARNING: unable to obtain file audio codec with ffprobe',
      'ERROR: [generic] sessiz: Requested format is not available. Use --list-formats for a list of available formats'
    ]) {
      expect(mapJobError(line, 'audio').code).toBe('no_video')
      expect(mapJobError(line, 'video').code).toBe('unknown')
    }
  })

  it('kurulu olmayan tarayıcının çerezi giriş hatası ve açık bir açıklama verir', () => {
    const failure = mapError('ERROR: could not find firefox cookies database in "C:\\x\\Profiles"')
    expect(failure.code).toBe('login_required')
    expect(failure.detail).toContain('Tarayıcı çerezleri okunamadı')
  })

  it('Dailymotion erişim yasağı erişilemez sayılır, HTTP 403 ağ hatası kalır', () => {
    expect(mapError('ERROR: [dailymotion] x1: Dailymotion said: Access forbidden').code).toBe('unavailable')
    expect(mapError('ERROR: unable to download video data: HTTP Error 403: Forbidden').code).toBe('network')
  })
})
