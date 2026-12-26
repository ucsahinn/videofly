import { describe, expect, it } from 'vitest'
import { errorDetail, mapError } from '../../src/main/engine/errors'

const cases: [string, string][] = [
  ['ERROR: [Instagram] X: Instagram sent an empty media response. Check if this post is accessible in your browser without being logged-in. If it is not, then use --cookies-from-browser', 'login_required'],
  ['ERROR: [vimeo] X: The web client only works when logged-in. Use --cookies', 'login_required'],
  ['ERROR: [youtube] X: Sign in to confirm your age. This video may be inappropriate', 'login_required'],
  ['ERROR: [TikTok] X: Your IP address is blocked from accessing this post', 'geo'],
  ['ERROR: [youtube] X: The uploader has not made this video available in your country', 'geo'],
  ['ERROR: [twitter] 1: No video could be found in this tweet', 'no_video'],
  ['ERROR: [youtube] X: Private video. Sign in if you have been granted access', 'private'],
  ['ERROR: [youtube] X: Video unavailable', 'unavailable'],
  ['ERROR: Unable to download webpage: HTTP Error 404: Not Found', 'unavailable'],
  ['ERROR: [youtube] X: Premieres in 3 hours', 'not_started'],
  ['ERROR: Unable to download webpage: HTTP Error 429: Too Many Requests', 'rate_limited'],
  ['ERROR: [generic] Unable to download webpage: <urlopen error [Errno 11001] getaddrinfo failed>', 'network'],
  ['ERROR: unable to write data: [Errno 28] No space left on device', 'disk_full'],
  ['ERROR: unable to open for writing: [Errno 13] Permission denied: x', 'file_access'],
  ['ERROR: [x] This video is DRM protected', 'drm'],
  ['ERROR: Unsupported URL: https://example.com/', 'unsupported'],
  ['ERROR: something odd', 'unknown']
]

describe('mapError', () => {
  it.each(cases)('%s => %s', (stderr, code) => expect(mapError(stderr).code).toBe(code))

  it('son ERROR satırı, ANSI ve gizli değerler olmadan', () => {
    const stderr = 'ERROR: eski\n\u001b[0;31mERROR:\u001b[0m HTTP https://a.com/v?token=abc123 auth_token=deadbeef\nWARNING: son'
    const detail = errorDetail(stderr)
    expect(detail).toBe('ERROR: HTTP https://a.com/v auth_token=[gizli]')
    expect(errorDetail('ERROR: Cookie: sessionid=42; x=1')).not.toContain('42')
  })
})
