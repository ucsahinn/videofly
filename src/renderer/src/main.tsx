import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/onest'
import './styles/tokens.css'
import './styles/base.css'
import './styles/shell.css'
import './styles/downloads.css'
import './styles/dialogs.css'
import './styles/pages.css'
import { App } from './App'
import { setApi } from './api'
import { connect } from './store/store'

async function boot(): Promise<void> {
  let api = window.videofly
  // Koşul sabit olduğu için sahte API üretim paketine girmez.
  if (!api && import.meta.env.DEV) api = (await import('./mock')).createMockApi(location.search)
  const root = document.getElementById('root')
  if (!api || !root) return
  setApi(api)
  await connect()
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
}

void boot()
