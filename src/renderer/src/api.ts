import type { VideoflyApi } from '@shared/types'

declare global {
  interface Window {
    videofly?: VideoflyApi
  }
}

let current: VideoflyApi | undefined

export function setApi(api: VideoflyApi): void {
  current = api
}

export function api(): VideoflyApi {
  if (!current) throw new Error('Videofly API yok')
  return current
}
