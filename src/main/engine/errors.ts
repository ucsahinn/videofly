import type { ErrorCode } from '@shared/types'

// Sıra önemli: özgül olan önce gelir.
const RULES: [ErrorCode, RegExp][] = [
  ['disk_full', /no space left|disk (is )?full|ENOSPC|errno 28|not enough space/i],
  ['file_access', /permission denied|EACCES|EPERM|access is denied|winerror (5|32)\b|errno 13|used by another process|unable to (open|rename|create|write)\b.*(file|for writing)/i],
  ['drm', /\bDRM\b/i],
  ['not_started', /premieres? in|live event will begin|has not (yet )?started|not yet (been )?(started|available)|is upcoming/i],
  ['rate_limited', /HTTP Error 429|too many requests/i],
  ['geo', /(not available|unavailable|blocked).{0,40}(country|region|location)|geo.?restrict|IP address is blocked|in your country/i],
  ['private', /private video|video is private|(account|post|content) is private|protected (tweets|posts)/i],
  ['login_required', /log(ged)?[ -]?in\b|sign[ -]?in\b|login|--cookies|empty media response|age.?restricted|confirm your age|members?[ -]only|join this channel|requires? (authentication|authorization)|NSFW/i],
  ['rate_limited', /rate.?limit/i],
  ['no_video', /no video (could be found|formats? found|in this)|there('s| is) no video|no media found|does not (contain|have) (a |any )?video/i],
  ['unsupported', /unsupported URL|is not a valid URL/i],
  ['unavailable', /video unavailable|has been (removed|deleted|terminated)|does not exist|no longer (available|exists)|HTTP Error (404|410)|(video|content|post|tweet) is (not available|unavailable)/i],
  ['network', /timed? ?out|getaddrinfo|temporary failure|name resolution|connection (reset|refused|aborted|broken)|remote end closed|incompleteread|network is unreachable|SSL|HTTP Error (403|5\d\d)|winerror 100\d\d|unable to download (webpage|api|json|video data)|transport ?error|proxy/i]
]

const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g

export function redact(line: string): string {
  return line
    // Vekil adresindeki kullanıcı:parola; parola '@' içerebilir.
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^/\s'"]+@/gi, '$1[gizli]@')
    .replace(/(https?:\/\/[^\s?#]+)[?#]\S*/g, '$1')
    .replace(/\b(cookie|set-cookie|authorization)\s*:.*$/gi, '$1: [gizli]')
    .replace(/\b([\w-]*(token|session|sessionid|sid|sapisid|password|secret|c_user|login_info)[\w-]*)\s*[=:]\s*[^\s;,&]+/gi, '$1=[gizli]')
}

export function errorDetail(stderr: string): string {
  const lines = stderr.replace(ANSI, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const line = lines.findLast((l) => l.startsWith('ERROR:')) ?? lines.at(-1) ?? ''
  return redact(line).slice(0, 500)
}

export function mapError(stderr: string): { code: ErrorCode; detail: string } {
  const detail = errorDetail(stderr)
  const code = RULES.find(([, pattern]) => pattern.test(detail))?.[0] ?? 'unknown'
  return { code, detail }
}

export class EngineError extends Error {
  constructor(readonly code: ErrorCode, readonly detail: string) {
    super(detail || code)
  }
}

export function toFailure(e: unknown): { code: ErrorCode; detail: string } {
  if (e instanceof EngineError) return { code: e.code, detail: e.detail }
  return mapError(e instanceof Error ? e.message : String(e))
}
