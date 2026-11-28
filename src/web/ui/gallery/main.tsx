import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../../index.css'
import { ThemeProvider } from '..'
import { GalleryApp } from './GalleryApp'

// Dev-only page (ui.html): every primitive and layout, for reviewers and screen builders.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <GalleryApp />
    </ThemeProvider>
  </StrictMode>,
)
