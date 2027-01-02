import { Download } from 'lucide-react'
import { useEffect, useState } from 'react'
import { lengthPatterns, medianViews, recentUploads, titlePatterns } from '@shared/insights'
import type { ChannelResearch, ResearchVideo } from '@shared/types'
import { Menu } from '../../components/Menu'
import { useLang, useT } from '../../i18n'
import { useSavedText } from '../../i18n/savedChannels'
import { filterVideos, NO_RESULT_FILTER, type ResultFilter } from '../../lib/discover'
import { hashtags, mostUsed, postMedians, type Used } from '../../lib/insights'
import { compact, fileName, multipleNumber, jsonText, percent, postCsv, sameChannel, sortVideos, toCsv, type SortKey } from '../../lib/research'
import { openTool, saveChannel, saveCsv, saveFile, showResearchStart, unwatchChannel, watchChannel } from '../../store/research'
import { channelFrom, findSaved, useSavedView } from '../../lib/savedChannels'
import { useStore } from '../../store/store'
import { channelAudit, channelTopic } from '../../lib/analysis'
import { findNiche, useNiche } from '../../store/niche'
import { Hooks } from './Hooks'
import { ChannelAudit } from './Audit'
import { Explain, Presets, VideoList } from './parts'
import { Stats, type Stat } from './Stats'
import { ViewBars } from './ViewBars'
import { ViewPanel, ViewSwitch } from './ViewSwitch'
import { Sponsors } from './Sponsors'
import { WhatWorks } from './WhatWorks'
import './report.css'

type View = 'videos' | 'works' | 'audit' | 'hooks' | 'sponsors'

/** İncele'den geri dönünce sekme, görünüm ve sıralama kaldığı yerde olsun. */
const seen = new Map<string, { tab: 'videos' | 'shorts'; view: View; sort: SortKey; filter: ResultFilter }>()

export function ChannelReport({ data }: { data: ChannelResearch }) {
  const t = useT()
  const lang = useLang()
  const k = t.research.reportStats
  const watched = useStore((s) => s.watched.find((w) => sameChannel(w.url, data.url)))
  const [tab, setTab] = useState<'videos' | 'shorts'>(seen.get(data.url)?.tab ?? (data.videos.length || !data.shorts.length ? 'videos' : 'shorts'))
  const [picked, setPicked] = useState<View>(seen.get(data.url)?.view ?? 'videos')
  const [sort, setSort] = useState<SortKey>(seen.get(data.url)?.sort ?? 'multiple')
  const [filter, setFilter] = useState(seen.get(data.url)?.filter ?? NO_RESULT_FILTER)
  useEffect(() => void seen.set(data.url, { tab, view: picked, sort, filter }), [data.url, tab, picked, sort, filter])
  const [adding, setAdding] = useState(false)
  const s = useSavedText()
  const saved = useStore((state) => findSaved(state.savedChannels, data.url))
  const tiktok = data.site === 'tiktok'
  const videos = data[tab]
  const listed = filterVideos(videos, filter, Date.now())

  const median = medianViews(videos)
  const recent = recentUploads(videos, Date.now())
  const lengths = lengthPatterns(videos)
  const best = lengths.length > 1 ? [...lengths].sort((a, b) => b.multiple - a.multiple)[0] : undefined
  // Videolar sekmesinde sözcükler "Ne tutuyor" görünümünde karşılaştırmalı durur.
  const words = tab === 'shorts' ? titlePatterns(videos, 5) : []
  const dated = videos.some((v) => v.publishedAt !== undefined)
  const posts = tiktok ? postMedians(videos) : undefined
  const count = (value: number | undefined) => (value === undefined ? undefined : compact(value, lang))
  const stats: Stat[] = [
    { name: k.views, value: count(median) },
    {
      name: k.recent(tab === 'shorts'),
      value: dated ? (recent === videos.length && videos.length >= 15 ? k.atLeast(recent) : recent) : undefined
    },
    ...(best && best.multiple >= 1.2
      ? [{ name: k.bestLength(t.research.lengths[best.key]), value: t.research.times(multipleNumber(best.multiple, lang)), note: k.sample(best.count) }]
      : []),
    ...(posts
      ? [
          { name: k.likes, value: count(posts.likes) },
          { name: k.comments, value: count(posts.comments) },
          { name: k.shares, value: count(posts.shares) },
          { name: k.saves, value: count(posts.saves) },
          { name: k.engagement, value: posts.engagement === undefined ? undefined : percent(posts.engagement, lang) }
        ]
      : [])
  ]

  // Denetim kuralları, açılış dökümü ve sponsor okuması YouTube'a özgüdür.
  const views: { key: View; name: string }[] = (
    [
      ['videos', true],
      ['works', videos.length > 0 && (tab === 'videos' || tiktok)],
      ['audit', !tiktok && videos.length > 0],
      ['hooks', !tiktok && videos.length > 1],
      ['sponsors', !tiktok && tab === 'videos' && videos.length > 0]
    ] as const
  ).flatMap(([key, applies]) => (applies ? [{ key, name: t.research.reportViews[key] }] : []))
  const view = views.some((v) => v.key === picked) ? picked : 'videos'

  const watch = async () => {
    if (adding) return
    setAdding(true)
    await watchChannel(data.url)
    setAdding(false)
  }
  const openSaved = () => {
    useSavedView.setState({ kind: 'channels' })
    openTool('saved')
    showResearchStart()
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
    <article className="report">
      <header className="report-head">
        <h2 tabIndex={-1} dir="auto">{data.title}</h2>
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
        {!tiktok && (
          <div className="report-actions">
            {watched ? (
              <button type="button" className="button is-small" onClick={() => unwatchChannel(watched.id, watched.title)}>{t.research.unwatch}</button>
            ) : (
              <button type="button" className="button is-small is-primary" aria-disabled={adding || undefined} onClick={() => void watch()}>{t.research.watch}</button>
            )}
            <button type="button" className="button is-small" onClick={() => (saved ? openSaved() : void saveChannel(channelFrom(data, watched)))}>{saved ? s.open : s.save}</button>
            {topic && <button type="button" className="button is-small" title={topic} onClick={similar}>{t.research.niche.similar}</button>}
          </div>
        )}
      </header>

      <div className="channel-summary">
        <Stats items={stats} />
        <ViewBars videos={videos} median={median} />
      </div>
      {words.length > 0 && <p className="hint">{t.research.summaryWords(words.map((p) => `“${p.key}”`).join(', '))}</p>}
      {tiktok && videos.length > 0 && <p className="hint">{t.research.tiktok.engagement}</p>}
      <Explain tiktok={tiktok} />

      <div className="report-tabs">
        {views.length > 1 && <ViewSwitch label={t.research.reportViews.label} views={views} value={view} onChange={setPicked} />}
        {view === 'videos' && videos.length > 0 && <Presets videos={videos} filter={filter} onFilter={setFilter} />}
      </div>
      {views.map(({ key }) => (
        <ViewPanel key={`${tab} ${key}`} shown={view === key}>
          {key === 'videos' ? (
            <VideoList
              presets={false}
              videos={videos}
              listed={listed}
              filter={filter}
              onFilter={setFilter}
              sort={sort}
              onSort={setSort}
              empty={t.research.noVideos}
              actions={
                <>
                  {listed.length > 0 && (
                    <Menu className="select" entries={[{ type: 'item', label: t.research.csv, onSelect: csv }, { type: 'item', label: t.research.json, onSelect: json }]}>
                      <Download size={15} aria-hidden /> {t.research.exportAs}
                    </Menu>
                  )}
                </>
              }
            />
          ) : key === 'works' ? (
            <>
              {tiktok && <PostFacts videos={videos} />}
              {tab === 'videos' && <WhatWorks data={data} />}
            </>
          ) : key === 'audit' ? (
            <ChannelAudit found={channelAudit(videos)} />
          ) : key === 'hooks' ? (
            <Hooks videos={sortVideos(videos, 'multiple').slice(0, 3)} />
          ) : (
            <Sponsors videos={videos} name={data.title} flat />
          )}
        </ViewPanel>
      ))}
    </article>
  )
}

function PostFacts({ videos }: { videos: ResearchVideo[] }) {
  const t = useT()
  const lang = useLang()
  const k = t.research.tiktok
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
    <section aria-label={`${k.sounds}, ${k.hashtags}`}>
      {list(k.sounds, mostUsed(videos, (v) => (v.sound ? [v.sound] : [])))}
      {list(k.hashtags, mostUsed(videos, (v) => hashtags(v.title)))}
      <p className="hint">{k.fromTitles}</p>
    </section>
  )
}
