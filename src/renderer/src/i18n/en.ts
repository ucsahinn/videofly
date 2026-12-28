import type { Dict } from './tr'

const num = (n: number): string => n.toLocaleString('en-US')

const COUNTED = { video: 'video', audio: 'track', mixed: 'item' }
const counted = (n: number, kind: keyof typeof COUNTED) => `${n} ${COUNTED[kind]}${n === 1 ? '' : 's'}`

export const en: Dict = {
  errors: {
    bot_check: { what: 'The site is asking for verification right now.', next: 'Wait a little, then retry.' },
    login_required: { what: 'This video needs a sign-in.', next: 'Connect your account and the download restarts by itself.' },
    private: { what: 'This video is private.', next: 'Connect an account that has access, then retry.' },
    geo: { what: 'This video cannot be watched in your country.', next: 'Add a proxy under Settings, Network, then retry.' },
    unavailable: { what: 'The video was removed or is not available.', next: 'Check the link in your browser.' },
    network: { what: 'Could not connect.', next: 'Check your internet, then retry.' },
    disk_full: { what: 'The disk is full.', next: 'Free up space or choose another folder, then retry.' },
    no_video: { what: 'No video found on this page.', next: 'Paste the link of the video itself.' },
    profile: { what: 'A whole profile cannot be downloaded.', next: 'Paste the link of the post you want.' },
    not_a_list: { what: 'This is a single video.', next: 'To follow, paste a channel or playlist link.' },
    file_missing: { what: 'File not found.', next: 'It may have been deleted or moved.' },
    unsupported: { what: 'This site is not supported.', next: 'Update the engine in Settings, then retry.' },
    rate_limited: { what: 'The site says there were too many requests.', next: 'Wait a few minutes, then retry.' },
    drm: { what: 'The video is copy protected (DRM).', next: 'Protected videos cannot be downloaded.' },
    not_started: { what: 'The stream has not started yet.', next: 'Retry after it starts.' },
    engine_missing: { what: 'The download engine is missing.', next: 'Update the engine under Settings, Updates.' },
    file_access: { what: 'The file could not be written or opened.', next: 'Close any program using the file, make sure you can write to the folder, then retry.' },
    unknown: { what: 'The download did not finish.', next: 'Retry; if it keeps failing, update the engine.' }
  },
  silentAudio: { what: 'No audio to save was found.', next: 'The video may be silent; try downloading it as video.' },
  analysis: {
    login: 'Connect your account and the link is read again by itself.',
    botCheck: 'Wait a moment and retry, or connect your account.',
    unknown: { what: 'The link could not be read.', next: 'Retry; if it keeps failing, update the engine.' },
    listFailed: 'Could not load the list', copyDetail: 'Copy details'
  },
  nav: { downloads: 'Downloads', subscriptions: 'Following', settings: 'Settings', main: 'Main navigation' },
  window: { minimize: 'Minimize', maximize: 'Maximize', restore: 'Restore', close: 'Close' },
  link: {
    addFailed: 'Could not add the link. Try again.',
    clipboardFailed: 'Could not read the clipboard. Paste the link into the field and try again.',
    label: 'Video link or search',
    placeholder: 'Paste a link or search YouTube',
    pasteAndGet: 'Paste and download',
    get: 'Download',
    search: 'Search',
    options: 'Options',
    clear: 'Clear the field',
    drop: 'Drop it to start downloading',
    clipboardEmpty: 'There is no link on the clipboard. Copy the video link and try again.',
    noLink: 'No link found in that text.',
    invalid: (n) => `${n} ${n === 1 ? 'link was' : 'links were'} not recognised.`,
    added: (n) => (n === 1 ? 'Added to downloads' : `${n} videos added`)
  },
  preset: {
    group: 'Download preference',
    change: (what) => `Change: ${what}`,
    kind: 'Type', video: 'Video', audio: 'Audio only',
    quality: 'Quality', qualityNote: 'If this quality is missing, you get the best one below it, or else the smallest one above.',
    compat: 'Compatibility',
    compatMax: 'Original format', compatMaxHint: 'The best picture the source has, without changing its format',
    compatUniversal: 'Plays everywhere', compatUniversalHint: 'MP4 (H.264), works on older devices too',
    audioFormat: 'Audio format',
    subtitles: 'Subtitles', noSubtitles: 'No subtitles', autoSubtitles: 'Include automatic subtitles',
    folder: 'Folder', pickFolder: 'Choose another folder', currentFolder: 'Current folder'
  },
  status: {
    analyzing: 'Reading the link…', queued: 'Waiting in line', downloading: 'Downloading', processing: 'Preparing the file…',
    paused: 'Paused', missing: 'The file was deleted from disk', done: 'Downloaded', choose: 'Waiting for your choice', error: 'Error'
  },
  warnings: { subtitles: 'Some or all of the subtitles could not be downloaded.', thumbnail: 'Cover image not added', sponsorblock: 'Sponsor segments not removed', metadata: 'Title and chapter details could not be written to the file' },
  collection: {
    playlist: (n) => `Playlist, ${num(n)} videos`,
    music: (n) => `Music list, ${num(n)} tracks`,
    channel: (n) => `Channel, ${num(n)} videos`,
    all: 'Download all', mp3: 'Download as MP3', pick: 'Choose',
    sections: { videos: 'Videos', shorts: 'Shorts', streams: 'Live streams', playlists: 'Playlists' },
    whichTabs: 'What to download', tabs: 'Channel tabs', tabFailed: 'couldn’t load',
    sorts: { listed: 'List order', newest: 'Newest', oldest: 'Oldest', views: 'Most viewed', shortest: 'Shortest', longest: 'Longest' },
    sortBy: 'Sort', quick: 'Quick select', last: (n) => `Latest ${num(n)}`, fresh: 'Not downloaded', everything: 'Select all', saved: 'Saved',
    numbered: 'Number files', album: 'Save as album',
    views: (n) => `${n} views`, listCount: (n) => `${num(n)} ${n === 1 ? 'video' : 'videos'}`,
    picked: (n) => `${num(n)} selected`,
    nothing: 'Nothing selected yet', chooseSome: 'Select videos',
    atLeast: (d) => `at least ${d}`, total: (d) => `${d} in total`,
    summary: (videos, lists, audio) =>
      [lists ? `${num(lists)} ${lists === 1 ? 'list' : 'lists'}` : '', videos ? `${num(videos)} ${audio ? (videos === 1 ? 'track' : 'tracks') : videos === 1 ? 'video' : 'videos'}` : ''].filter(Boolean).join(' and ') + ' selected',
    get: (videos, lists, audio, format) => {
      const noun = audio ? (videos === 1 ? 'track' : 'tracks') : videos === 1 ? 'video' : 'videos'
      const what = [lists ? `${num(lists)} ${lists === 1 ? 'list' : 'lists'}` : '', videos ? `${num(videos)} ${noun}` : ''].filter(Boolean).join(' and ')
      return `Download ${what}${audio && format ? ` as ${format}` : ''}`
    }, follow: 'Follow',
    search: 'Search this list', selectNone: 'Clear selection', downloaded: 'Downloaded before',
    following: 'Following', followed: 'Added to following', seeFollowing: 'Open Following',
    loading: 'Loading the list…', unnamed: 'Name not loaded yet', noMatch: 'No video matches that search.'
  },
  group: {
    progress: (done, total, audio, state, running = total) => {
      const noun = audio ? (total === 1 ? 'track' : 'tracks') : total === 1 ? 'video' : 'videos'
      if (!done && state === 'running' && running < total) return `Downloading ${running} of ${total} ${noun}`
      if (!done) return state === 'running' ? `Downloading ${total} ${noun}` : `${total} ${noun}${state === 'queued' ? ' queued' : ''}`
      return done === total ? `All ${total} ${noun} downloaded` : `${done} of ${total} ${noun} downloaded`
    },
    errors: (n) => `${n} failed`,
    expand: (title) => `Show the items in ${title}`, collapse: (title) => `Hide the items in ${title}`,
    pause: 'Pause the group', resume: 'Resume', retry: 'Retry failed', folder: 'Open folder', remove: 'Remove from list'
  },
  botCheck: { youtube: 'YouTube is asking for verification right now.', connect: 'Connecting your account makes this rarer.' },
  row: {
    pause: 'Pause', resume: 'Resume', retry: 'Retry', open: 'Open', folder: 'Show in folder', more: 'More actions',
    copyLink: 'Copy link', openInBrowser: 'Open in browser', again: 'Download again with options',
    wholeList: 'Download the whole list', diagnose: 'Check this problem', remove: 'Remove from list', deleteFile: 'Delete file', copyError: 'Copy error details',
    connect: (site) => `Connect ${site} account`,
    connectShort: (site) => `Connect ${site}`,
    copied: 'Copied', held: (site) => `${site} slowed things down, continuing shortly`, siteProfile: (site) => `${site} profile`, siteVideo: (site) => `${site} video`, siteAudio: (site) => `${site} track`, progress: (title) => `${title}, download progress`
  },
  list: {
    label: 'Downloads', count: (n, kind = 'video') => counted(n, kind), running: (n, kind = 'video') => `${counted(n, kind)} downloading`,
    search: 'Search the list', filter: 'Filter', sort: 'Sort', state: 'State', type: 'Type',
    all: 'All', active: 'In progress', done: 'Completed', failed: 'Failed', allTypes: 'Any type', video: 'Video', audio: 'Audio',
    newest: 'Newest', oldest: 'Oldest', title: 'By name', size: 'By size',
    selected: (n) => `${n} selected`, pause: 'Pause', resume: 'Resume', remove: 'Remove', deselect: 'Clear selection',
    clearDone: 'Clear completed', retryFailed: (n: number) => `Retry failed (${n})`, noMatch: 'No download matches.', reset: 'Remove the filter'
  },
  empty: {
    title: 'Download your first video',
    body: 'Copy a video link and press this shortcut in this window: Ctrl+V. The download starts right away.',
    more: 'With a playlist or channel link you choose what to download. You can also drag a link onto the window, or search YouTube from the field above.'
  },
  search: {
    heading: (q) => `YouTube results for “${q}”`, back: 'Back to downloads', loading: 'Searching…', none: 'No results. Try other words.',
    get: 'Download', added: 'Added', again: 'Download again'
  },
  toast: {
    duplicate: 'You already downloaded this video', listed: 'This video is already in the list',
    duplicates: (n: number) => `${n.toLocaleString('en-US')} links were already downloaded`, listedMany: (n: number) => `${n.toLocaleString('en-US')} links are already in the list`,
    againAll: 'Download all again', againDone: (n: number) => `Download finished ones again (${n})`,
    shortcut: 'Add Videofly to the Start menu', add: 'Add', open: 'Open', again: 'Download again', dismiss: 'Dismiss',
    clipboard: (site) => `There is a ${site} link on the clipboard`, download: 'Download', getList: 'Download the list too',
    removed: (n, kept) => `${n === 1 ? 'Entry' : `${n} entries`} removed from the list.${kept ? (kept === 1 ? ' The downloaded file stays on disk.' : ' Downloaded files stay on disk.') : ''}`,
    done: (title) => `Downloaded: ${title}`, failed: (title) => `Download failed: ${title}`
  },
  confirm: {
    cancel: 'Cancel',
    deleteTitle: (n) => (n === 1 ? 'Delete this file?' : `Delete ${n} files?`),
    deleteBody: 'The file moves to the Recycle Bin and leaves the list.',
    deleteOk: 'Delete file',
    stopTitle: (n) => (n === 1 ? 'Cancel this download?' : `Cancel ${n} downloads?`),
    removeTitle: (n) => `Remove ${n} entries from the list?`,
    removeBody: (finished, partial) =>
      [
        partial ? (partial === 1 ? '1 unfinished download is cancelled and its partial data is deleted.' : `${partial} unfinished downloads are cancelled and their partial data is deleted.`) : '',
        finished ? `${partial ? 'Finished' : 'Downloaded'} ${finished === 1 ? 'file is not deleted; it stays' : 'files are not deleted; they stay'} on disk.` : ''
      ].filter(Boolean).join(' ') || 'This only leaves the list; no file is deleted.',
    removeOk: 'Remove from list',
    stopOk: 'Cancel and remove',
    unfollowTitle: 'Stop following?',
    unfollowBody: (title) => `${title} will no longer be checked. Downloaded videos stay.`,
    unfollowOk: 'Stop following',
    disconnectTitle: (site) => `Disconnect ${site}?`,
    disconnectBody: 'The sign-in stored on this computer is deleted.',
    disconnectOk: 'Disconnect'
  },
  options: {
    title: 'Download options', loading: 'Reading the link…', close: 'Close', kind: 'Type', video: 'Video', audio: 'Audio only',
    quality: 'Quality', best: 'best', universal: 'Play on any device (MP4, H.264)', universalNote: 'H.264 usually stops at 1080p. You get the best H.264 up to the quality you pick, so a higher pick may still arrive as 1080p. Converting happens only when there is no H.264 at all.',audioFormat: 'Audio format',
    about: (size) => `about ${size}`,
    clip: 'Download only a part', start: 'Start', end: 'End', clipLength: (d) => `Selected part ${d}`,
    subtitles: 'Subtitles', auto: 'automatic', dubs: 'Extra audio languages', dubsHint: 'The original audio always stays in the file.',
    allLanguages: (n) => `All languages (${n})`, searchLanguage: 'Search languages', noLanguage: 'No matching language.',
    folder: 'Folder', change: 'Change', download: 'Download', live: 'Live stream: recording continues until it ends.',
    partOfList: 'This video is part of a list.', showList: 'Show the list'
  },
  subs: {
    operationFailed: 'The action could not be completed. Please try again.',
    title: 'Following', intro: 'Add a channel or playlist and new videos download by themselves.',
    link: 'Channel or playlist link', placeholder: 'Channel or playlist link', add: 'Follow', adding: 'Adding…',
    latest: 'Right now', latestNone: 'Skip older videos', latestN: (n) => `Get the last ${n}`,
    loginNext: 'This channel needs a sign-in.',
    retryNext: 'It will be tried again at the next check.',
    watch: 'Watch', playlist: 'Playlist', channel: (tabs) => `Channel: ${tabs}`,
    openOnly: 'New videos are only checked while Videofly is open; closing the window stops the checks.',
    openTray: 'New videos are only checked while Videofly is open; it keeps running in the tray when you close the window.',
    emptyTitle: 'Your following list is empty',
    emptyBody: 'Paste a channel or playlist link above. Videofly checks it regularly and downloads new videos.',
    checkAll: 'Check all', check: 'Check now', checking: 'Checking…', never: 'Not checked yet',
    checked: (ago) => `Checked ${ago}`, downloaded: (n) => `${n} ${n === 1 ? 'video' : 'videos'} downloaded`,
    enabled: (title) => `Following ${title}`, off: 'Off', options: (title) => `${title} settings`,
    changeFolder: 'Change folder', remove: 'Stop following', invalid: 'Enter a valid link.'
  },
  settings: {
    advanced: 'Advanced settings',
    title: 'Settings', sections: 'Settings sections',
    download: 'Downloading', quality: 'Format and quality', accounts: 'Accounts', app: 'Application', network: 'Network', update: 'Updates', diagnose: 'Diagnostics', data: 'Data',
    folder: 'Download folder', change: 'Change',
    perSite: 'A folder per site', perSiteHint: 'Creates subfolders such as YouTube and Instagram.',
    perList: 'A folder per list', perListHint: 'Playlist and channel videos are kept together.',
    concurrent: 'Downloads at once', concurrentHint: 'The rest wait in line.',
    kind: 'What to download', kindHint: 'The same choice as the sentence on the Downloads screen.',
    resolution: 'Picture quality', resolutionHint: 'If this quality is missing, you get the best one below it, or else the smallest one above.',
    compat: 'Compatibility', compatHint: 'Pick MP4 (H.264) for older devices.',
    audioFormat: 'Audio format', audioHint: 'Original is saved without conversion.',
    subs: 'Download subtitles', subsHint: 'Taken when they exist in the languages below.', subLangs: 'Subtitle languages',
    autoSubs: 'Automatic subtitles', autoSubsHint: 'If there are no hand-made subtitles, automatically generated ones are used.',
    embedSubs: 'Put subtitles inside the video', embedSubsHint: 'When off, they are saved as separate files.',
    metadata: 'Write details into the file', metadataHint: 'Title, uploader, date and chapters.',
    embedThumb: 'Put the cover inside the file', embedThumbHint: 'Players show it as artwork.',
    saveThumb: 'Also save the cover', saveThumbHint: 'Puts an image file next to the video.',
    sponsor: 'Cut sponsor segments', sponsorHint: 'Uses SponsorBlock community marks, YouTube only.',
    accountsHint: 'You sign in inside the site’s own window. Videofly never sees your password, and the session stays on this computer.',
    connected: 'Connected', connect: 'Connect', browse: 'Open site', disconnect: 'Disconnect',
    interval: 'Check interval', intervalHint: 'How often followed channels and lists are checked.',
    minutes: (n) => (n < 60 ? `${n} minutes` : n === 1440 ? 'Once a day' : n === 60 ? '1 hour' : `${n / 60} hours`),
    language: 'Language', theme: 'Appearance', themeHint: 'System follows your Windows setting.',
    themes: { system: 'System', dark: 'Dark', light: 'Light' },
    clipboard: 'Watch the clipboard', clipboardHint: 'Offers to download video links you copy.',
    autoClipboard: 'Download without asking', autoClipboardHint: 'Links found on the clipboard download at once.',
    notifications: 'Notifications', notificationsHint: 'A Windows notification when a download finishes or fails.',
    tray: 'Stay in the tray when closed', trayHint: 'Downloads and following keep running.',
    login: 'Start with Windows', loginHint: 'Videofly opens when the computer starts.',
    startMenu: 'Add to Start menu', desktop: 'Add to desktop', added: 'Added', renew: 'Renew',
    sleep: 'Stay awake while downloading', sleepHint: 'The computer will not sleep until it is done.',
    speed: 'Speed limit (KB/s)', speedHint: 'Leave empty for no limit.', unlimited: 'Unlimited',
    proxy: 'Proxy server', proxyHint: 'Empty means off. Example: socks5://127.0.0.1:1080',
    cookies: 'Cookie source', cookiesHint: 'Used to read a session if signing in here does not work.',
    cookieNone: 'Do not use', cookieFirefox: 'Firefox', cookieFile: 'From a file',
    cookiePath: 'Cookie file', noFile: 'No file chosen', pickFile: 'Choose file',
    engineName: 'Download engine', engineReady: 'Ready', engineBroken: 'Not working', updateEngine: 'Update engine', updating: 'Updating…', updated: 'Engine is up to date',
    autoUpdate: 'Update the engine automatically', autoUpdateHint: 'Updates are what fix changes on the sites.',
    links: 'Export links', linksHint: 'Writes the addresses of your downloads to a text file.', export: 'Export',
    backup: 'Back up', backupHint: 'Settings, followed items and the list in one file.', backupAction: 'Back up',
    import: 'Import', importHint: 'Loads a backup or a list of links.', importAction: 'Choose file',
    exported: 'File saved', imported: (n) => `${n} ${n === 1 ? 'link' : 'links'} added`
  },
  update: {
    never: 'Not checked yet.', current: 'Up to date.', checked: (ago) => `Up to date. Checked ${ago}.`,
    checking: 'Checking…', check: 'Check for updates',
    available: (v) => `${v} is out and not downloaded yet.`, get: 'Download',
    downloading: (v) => `Downloading ${v}…`, progress: 'Update download progress',
    ready: (v) => `Videofly ${v} is ready`, install: 'Restart and update', later: 'Later',
    resumes: 'Running downloads continue after the restart.', notes: 'What is new in this version',
    network: 'Could not check for updates. Check your internet connection and try again.',
    diskFull: 'There is no room for the update. Free up space and try again.',
    other: 'The update could not be downloaded. Try again a little later.', retry: 'Try again',
    ask: (v) => `Videofly ${v} is out. Install it?`, accept: 'Install now',
    askReady: 'Videofly closes and reopens with the new version within half a minute.',
    askDownloading: 'The new version downloads first, then Videofly closes and reopens by itself. You can keep using it meanwhile.',
    waiting: 'The new version is downloading. Videofly will then close and reopen by itself.',
    installing: 'The update is starting. Videofly will close shortly and reopen by itself within half a minute.',
    installFailed: 'The update could not start. Close and reopen Videofly, then try again.',
    auto: 'Update Videofly automatically', autoHint: 'New versions download in the background; you are asked before anything is installed.',
    settingsMark: 'Settings, update ready'
  },
  diagnose: {
    intro: 'If something is not working, start here.',
    privacy: 'The report is saved on this computer and nothing is sent; links, titles, account details and your user name are removed.',
    run: 'Check for problems', running: 'Checking…', failed: 'The check could not run. Try again.',
    allOk: 'Check finished: no problems found.', found: (n) => `Check finished: ${n} ${n === 1 ? 'thing needs' : 'things need'} your attention.`,
    results: 'Check results', status: { ok: 'Fine', warn: 'Note', fail: 'Problem' },
    save: 'Save report', copy: 'Copy report', logs: 'Open log folder', clear: 'Clear logs',
    saved: 'Report saved', copied: 'Report copied', cleared: 'Logs cleared',
    clearTitle: 'Clear the logs?', clearBody: 'The log records on this computer are deleted. Your downloads are not touched.',
    fix: { folder: 'Change folder', engine: 'Update engine', proxy: 'Open proxy setting', youtube: 'Connect YouTube', update: 'Go to updates' },
    engine: { ok: 'The download engine works', warn: 'The download engine may be out of date', fail: 'The download engine is not working', next: 'Update the engine.' },
    folder: { ok: 'The download folder can be written to', warn: 'The download folder cannot be written to', fail: 'The download folder cannot be written to', next: 'Choose another folder.' },
    disk: { ok: 'There is enough disk space', warn: 'Disk space is running low', fail: 'The disk is full', next: 'Free up space or choose a folder on another disk.' },
    internet: { ok: 'The internet connection works', warn: 'The internet connection is weak', fail: 'The internet cannot be reached', next: 'Check your connection and run the check again.' },
    youtube: { ok: 'YouTube can be reached', warn: 'There is trouble reaching YouTube', fail: 'YouTube cannot be reached', next: 'Run the check again a little later; if it persists, update the engine.' },
    youtubeCheck: { what: 'YouTube is asking for verification right now', next: 'Connect your YouTube account or wait a little.' },
    proxy: { ok: 'The proxy server works', warn: 'The proxy server is slow or unstable', fail: 'The proxy server cannot be reached', next: 'Check the address or leave it empty.' },
    update: { ok: 'Videofly is up to date', warn: 'A new Videofly version is available', fail: 'Could not check for updates', next: 'See the Updates section.' }
  },
  engine: { preparing: 'Preparing the download engine… Links wait in line.', broken: 'The download engine is not working.', fix: 'Open engine settings' }
}
