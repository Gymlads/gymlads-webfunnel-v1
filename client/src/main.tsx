import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'
import { bewaarRefUitUrl } from './trainSamen'
import { bewaarHerkomstUitUrl } from './analytics/herkomst'
import { betaalWens } from './api'
import { bewaarCreatorUitUrl } from './creator'

bewaarRefUitUrl()
bewaarHerkomstUitUrl()
// Eigen creatorprogramma: ?cr=CODE uit gymlads.nl/c/<naam> onthouden
bewaarCreatorUitUrl()
// Testlink ?betaal=mollie|stripe|auto onthouden (de link verandert onderweg)
betaalWens()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
