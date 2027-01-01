import { useEffect, useState } from 'react'
import { lengthPatterns, medianViews, recentUploads, titlePatterns } from '@shared/insights'
import type { ChannelResearch, ResearchVideo } from '@shared/types'
import { useLang, useT } from '../../i18n'
import { filterVideos, NO_RESULT_FILTER, type ResultFilter } from '../../lib/discover'
import { hashtags, mostUsed, postMedians, type Used } from '../../lib/insights'
import { compact, fileName, multipleNumber, jsonText, percent, postCsv, sameChannel, sortVideos, toCsv, type SortKey } from '../../lib/research'
import { saveCsv, saveFile, showResearchStart, unwatchChannel, watchChannel } from '../../store/research'
import { useStore } from '../../store/store'
import { channelAudit, channelTopic } from '../../lib/analysis'
import { findNiche, useNiche } from '../../store/niche'
import { Hooks } from './Hooks'
import { ChannelAudit } from './Audit'
import { Explain, VideoList } from './parts'
import { Sponsors } from './Sponsors'
import { WhatWorks } from './WhatWorks'

/** İncele'den geri dönünce sekme ve sıralama kaldığı yerde olsun. */
const seen = new Map<string, { tab: 'videos' | 'shorts'; sort: SortKey; filter: ResultFilter }>()

export function ChannelReport({ data }: { data: ChannelResearch }) {
  const t = useT()
  const lang = useLang()
  const watched = useStore((s) => s.watched.find((w) => sameChannel(w.url, data.url)))
  const [tab, setTab] = useState<'videos' | 'shorts'>(seen.get(data.url)?.tab ?? (data.videos.length || !data.shorts.length ? 'videos' : 'shorts'))
  const [sort, setSort] = useState<SortKey>(seen.get(data.url)?.sort ?? 'multiple')
  const [filter, setFilter] = useState(seen.get(data.url)?.filter ?? NO_RESULT_FILTER)
  useEffect(() => void seen.set(data.url, { tab, sort, filter }), [data.url, tab, sort, filter])
  const [adding, setAdding] = useState(false)
  const tiktok = data.site === 'tiktok'
  const videos = data[tab]
  const listed = filterVideos(videos, filter, Date.now())

  const median = medianViews(videos)
  const recent = recentUploads(videos, Date.now())
  const lengths = lengthPatterns(videos)
  const best = lengths.length > 1 ? [...lengths].sort((a, b) => b.multiple - a.multiple)[0] : undefined
  const titles = titlePatterns(videos, 5)
  const dated = videos.some((v) => v.publishedAt !== undefined)
  const sentences = [
    median !== undefined && t.research.summaryMedian(compact(median, lang), tab === 'shorts'),
    dated && t.research.summaryRecent(recent, recent === videos.length && videos.length >= 15, tab === 'shorts'),
    best && best.multiple >= 1.2 && t.research.summaryLength(t.research.lengths[best.key], multipleNumber(best.multiple, lang), best.count),
    // Videolar sekmesinde sözcükler aşağıdaki bölümde karşılaştırmalı durur.
    tab === 'shorts' && titles.length > 0 && t.research.summaryWords(titles.map((p) => `“${p.key}”`).join(', '))
  ].filter((s): s is string => !!s)

  const watch = async () => {
    if (adding) return
    setAdding(true)
    await watchChannel(data.url)
    setAdding(false)
  }
  const topic = channelTopic(data.videos, data.title, lang)
  const similar = () => {
    useNiche.setState({ open: true, reveal: true })
    showResearchStart()
    void findNiche(topic)
  }
  const csv = () => {
    const rows = sortVideos(listed, sort)
    void saveCsv(fileName(data.title), tiktok ? postCsv(rows, t.research.tiktok.headers, lang) : toCsv(rows, t.research.csvHeaders, lang))
  }

  const json = () => {
    const rows = sortVideos(listed, sort).map(({ thumb: _thumb, ...video }) => video)
    void saveFile(fileName(data.title, 'json'), jsonText(rows), t.research.jsonSaved)
  }

  return (
    <article>
      <div className="section-head">
        <h2 tabIndex={-1} dir="auto">{data.title}</h2>
        <div>
          {tiktok ? null : watched ? (
            <button type="button" className="button is-small" onClick={() => unwatchChannel(watched.id, watched.title)}>{t.research.unwatch}</button>
          ) : (
            <button type="button" className="button is-small is-primary" aria-disabled={adding || undefined} onClick={() => void watch()}>{t.research.watch}</button>
          )}
          {topic && !tiktok && <button type="button" className="button is-small" title={topic} onClick={similar}>{t.research.niche.similar}</button>}
          <button type="button" className="button is-small" disabled={!listed.length} onClick={csv}>{t.research.csv}</button>
          <button type="button" className="button is-small" disabled={!listed.length} onClick={json}>{t.research.json}</button>
        </div>
      </div>

      {data.shorts.length > 0 && (
        <fieldset className="segmented research-switch">
          <legend className="sr-only">{t.collection.tabs}</legend>
          {(['videos', 'shorts'] as const).map((kind) => (
            <label key={kind}>
              <input type="radio" name="channel-tab" checked={tab === kind} onChange={() => setTab(kind)} />
              <span>{t.collection.sections[kind]}</span>
            </label>
          ))}
        </fieldset>
      )}

      {sentences.length > 0 && <p className="summary">{sentences.join(' ')}</p>}
      <Explain tiktok={tiktok} />
      {tiktok && videos.length > 0 && <PostFacts videos={videos} />}
      {tab === 'videos' && videos.length > 0 && <WhatWorks data={data} />}
      {/* Denetim kuralları, açılış dökümü ve sponsor okuması YouTube'a özgüdür. */}
      {!tiktok && videos.length > 0 && <ChannelAudit found={channelAudit(videos)} />}
      {!tiktok && tab === 'videos' && <Sponsors videos={videos} name={data.title} />}
      {!tiktok && videos.length > 1 && <Hooks key={`${data.url} ${tab}`} videos={sortVideos(videos, 'multiple').slice(0, 3)} />}
      <VideoList videos={videos} listed={listed} filter={filter} onFilter={setFilter} sort={sort} onSort={setSort} empty={t.research.noVideos} />
    </article>
  )
}

function PostFacts({ videos }: { videos: ResearchVideo[] }) {
  const t = useT()
  const lang = useLang()
  const k = t.research.tiktok
  const m = postMedians(videos)
  const count = (value: number | undefined, say: (n: string) => string) => value !== undefined && say(compact(value, lang))
  const medians = [
    count(m.likes, k.likes),
    count(m.comments, k.comments),
    count(m.shares, k.shares),
    count(m.saves, k.saves),
    m.engagement !== undefined && k.rate(percent(m.engagement, lang))
  ].filter((s): s is string => !!s)
  const list = (heading: string, used: Used[]) => (
    <>
      <h4>{heading}</h4>
      {used.length ? (
        <ul className="counted">
          {used.map((item) => (
            <li key={item.name}>
              <span dir="auto">{item.name}</span>{' '}
              <span className="hint">
                {k.used(item.count)}
                {item.median !== undefined && `, ${k.median(compact(item.median, lang))}`}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">{k.none}</p>
      )}
    </>
  )
  return (
    <section aria-label={k.medians}>
      {medians.length > 0 && <p className="summary">{`${k.medians}: ${medians.join(', ')}.`}</p>}
      <p className="hint">{k.engagement}</p>
      {list(k.sounds, mostUsed(videos, (v) => (v.sound ? [v.sound] : [])))}
      {list(k.hashtags, mostUsed(videos, (v) => hashtags(v.title)))}
      <p className="hint">{k.fromTitles}</p>
    </section>
  )
}
