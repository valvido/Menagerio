import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import '../../index.css'
import { ThemeProvider } from '..'
import { Gallery } from './Gallery'

// Dev-only page (ui.html): every primitive, for reviewers and screen builders.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MemoryRouter initialEntries={['/cases']}>
      <ThemeProvider>
        <Gallery />
      </ThemeProvider>
    </MemoryRouter>
  </StrictMode>,
)
