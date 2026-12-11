import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'
import { bewaarRefUitUrl } from './trainSamen'
import { bewaarHerkomstUitUrl } from './analytics/herkomst'

bewaarRefUitUrl()
bewaarHerkomstUitUrl()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
