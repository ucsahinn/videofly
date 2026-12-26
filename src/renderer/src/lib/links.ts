const WITH_SCHEME = /^https?:\/\/[^\s/$.?#].[^\s]*$/i
// Şemasız yazımda yalnız www. ile başlayanlar ya da yolu olan alan adları bağlantı sayılır.
const BARE = /^(www\.[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?|([a-z0-9-]+\.)+[a-z]{2,}\/\S+)$/i

export function extractLinks(text: string): string[] {
  const found: string[] = []
  for (const raw of text.split(/[\s<>"]+/)) {
    const token = raw.replace(/^[('[]+/, '').replace(/[)\]'.,;!]+$/, '')
    const link = WITH_SCHEME.test(token) ? token : BARE.test(token) ? `https://${token}` : null
    if (link && !found.includes(link)) found.push(link)
  }
  return found
}
