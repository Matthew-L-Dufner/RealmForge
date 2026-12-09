import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../renderer/index.css'
import PlayerViewApp from './PlayerViewApp'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PlayerViewApp />
  </StrictMode>
)
