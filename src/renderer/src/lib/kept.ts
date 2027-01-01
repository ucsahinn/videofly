import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'

const values = new Map<string, unknown>()

/** Ekran hemen ardından sökülecekse: bekleyen etki çalışmadan yazar. */
export const keepNow = (key: string, value: unknown): void => void values.set(key, value)

/** useState gibi; ekran sökülüp geri gelince değer yerinde durur. Yalnız bellektedir, uygulama kapanınca silinir. key yoksa saklanmaz. */
export function useKept<T>(key: string | undefined, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() =>
    key !== undefined && values.has(key) ? (values.get(key) as T) : typeof initial === 'function' ? (initial as () => T)() : initial
  )
  useEffect(() => {
    if (key !== undefined) values.set(key, value)
  }, [key, value])
  return [value, setValue]
}
