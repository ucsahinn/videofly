import type { Download } from '@shared/types'

/** İndirme satırında "Konuşmadan altyazı çıkar": biten, dosyası duran ve sesi olabilecek öğeler. */
export function canTranscribe(item: Download): boolean {
  // Görüntüsü ölçülmüş ama ses akışı olmayan dosyada çıkarılacak konuşma yoktur.
  const silent = !!item.media?.vcodec && !item.media.acodec
  return item.status === 'done' && !item.missing && !!item.filePath && !silent
}
