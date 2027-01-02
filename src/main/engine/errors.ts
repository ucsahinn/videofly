import type { ErrorCode } from '@shared/types'

// Sıra önemli: özgül olan önce gelir.
const RULES: [ErrorCode, RegExp][] = [
  ['disk_full', /no space left|disk (is )?full|ENOSPC|errno 28|not enough space/i],
  ['file_access', /permission denied|EACCES|EPERM|access is denied|winerror (5|32)\b|errno 13|used by another process|unable to (open|rename|create|write)\b.{0,300}(file|for writing)/i],
  ['drm', /\bDRM\b/i],
  ['not_started', /premieres? in|live event will begin|has not (yet )?started|not yet (been )?(started|available)|is upcoming/i],
  ['rate_limited', /HTTP Error 429|too many requests/i],
  // "Confirm your age" bu kurala girmez: o giriş ister.
  ['bot_check', /(confirm|verify) (that )?you(['’]re| are) (not a (ro)?bot|human)|not a (ro)?bot|are you (a )?(human|robot)|unusual traffic|captcha|anti-bot/i],
  ['geo', /(not available|unavailable|blocked).{0,40}(country|region|location)|geo.?restrict|IP address is blocked|in your country/i],
  ['private', /private video|video is private|(account|post|content) is private|protected (tweets|posts)/i],
  ['login_required', /log(ged)?[ -]?in\b|sign[ -]?in\b|login|--cookies|empty media response|age.?restricted|confirm your age|members?[ -]only|join this channel|requires? (authentication|authorization)|NSFW/i],
  ['rate_limited', /rate.?limit/i],
  ['no_video', /no video (could be found|formats? found|in this)|there('s| is) no video|no media found|does not (contain|have) (a |any )?video/i],
  ['unsupported', /unsupported URL|is not a valid URL/i],
  ['unavailable', /video unavailable|access forbidden|has been (removed|deleted|terminated)|does not exist|no longer (available|exists)|HTTP Error (404|410)|(video|content|post|tweet) is (not available|unavailable)/i],
  ['network', /timed? ?out|getaddrinfo|temporary failure|name resolution|connection (reset|refused|aborted|broken)|remote end closed|incompleteread|bytes read, \d+ more expected|network is unreachable|SSL|HTTP Error (403|5\d\d)|winerror 100\d\d|unable to download (webpage|api|json|video data)|transport ?error|proxy/i]
]

const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g

/** Site denetimindeki metin: önce kısaltılır, desenler de doğrusaldır (ana süreç kilitlenmesin). */
const REDACT_LIMIT = 8000

export function redact(line: string): string {
  return line.slice(0, REDACT_LIMIT)
    // Vekil adresindeki kullanıcı:parola; parola '@' içerebilir.
    .replace(/([a-z][a-z0-9+.-]{0,30}:\/\/)[^/\s'"]+@/gi, '$1[gizli]@')
    .replace(/(https?:\/\/[^\s?#]+)[?#]\S*/g, '$1')
    .replace(/\b(cookie|set-cookie|authorization)\s*:.*$/gi, '$1: [gizli]')
    .replace(/(?<![\w-])(?=[\w-]*(?:token|session|sid|password|secret|c_user|login_info))([\w-]+)\s*[=:]\s*[^\s;,&]+/gi, '$1=[gizli]')
}

export function errorDetail(stderr: string): string {
  const lines = stderr.replace(ANSI, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  let line = lines.findLast((l) => l.startsWith('ERROR:')) ?? lines.at(-1) ?? ''
  // yt-dlp nedeni 'ERROR: \r[download] Got error: ...' diye yazar: satır bölününce ERROR boş kalır, parçalı indirmede son satır da nedeni söylemez.
  if (line === 'ERROR:' || /fragment \d+ not found|write to closed file/.test(line)) {
    const cause = lines.findLast((l) => l.startsWith('[download] Got error:') && l.includes('Giving up'))
    if (cause) line = `ERROR: ${cause.slice('[download] '.length)}`
  }
  return redact(line).slice(0, 500)
}

const NO_BROWSER = {
  tr: 'Tarayıcı çerezleri okunamadı (tarayıcı kurulu değil ya da hiç açılmamış olabilir).',
  en: 'Could not read browser cookies (the browser may not be installed or was never opened).'
}
let language: () => keyof typeof NO_BROWSER = () => 'tr'
/** Kullanıcıya görünen açıklamaların dili. */
export function setErrorLanguage(current: typeof language): void {
  language = current
}

export function mapError(stderr: string): { code: ErrorCode; detail: string } {
  const detail = errorDetail(stderr)
  if (/could not (find|copy) \S+ cookies? database|failed to decrypt with DPAPI/i.test(detail)) {
    return { code: 'login_required', detail: `${NO_BROWSER[language()]} ${detail}`.slice(0, 500) }
  }
  const code = RULES.find(([, pattern]) => pattern.test(detail))?.[0] ?? 'unknown'
  return { code, detail }
}

const NO_AUDIO = /unable to obtain file audio codec|requested format is not available|does not contain any stream/i

/** Ses istenen işte bu iletiler kaynakta ses akışı olmadığını söyler ("ba/b" başka türlü boş kalmaz). */
export function mapJobError(stderr: string, kind: 'video' | 'audio'): { code: ErrorCode; detail: string } {
  const failure = mapError(stderr)
  return kind === 'audio' && NO_AUDIO.test(failure.detail) ? { ...failure, code: 'no_video' } : failure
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
