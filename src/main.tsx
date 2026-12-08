import { createRoot } from 'react-dom/client'
import { App } from './App'
import { acceptInvite } from './github'
import { loadCampaign } from './store'
import './styles.css'

declare global {
  interface Window { EXCALIDRAW_ASSET_PATH?: string }
}
// Load Excalidraw's fonts from this site instead of a CDN, so the app works offline.
window.EXCALIDRAW_ASSET_PATH = new URL(import.meta.env.BASE_URL, location.href).href

const invited = acceptInvite()
void navigator.storage?.persist?.() // ask the browser not to evict the campaign
await loadCampaign()
createRoot(document.getElementById('root')!).render(<App invited={invited} />)
