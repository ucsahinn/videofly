import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'

/** Büyük kurucuyu belleğe almadan, daha az okuma çağrısıyla doğrula. */
export async function hashFile(file: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file, { highWaterMark: 512 * 1024 })) hash.update(chunk as Buffer)
  return hash.digest('hex')
}
