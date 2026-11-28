import { useEffect, useState } from 'react'

type ServerState = 'checking' | 'up' | 'down'

// Placeholder until the role screens from the design land.
export default function App() {
  const [server, setServer] = useState<ServerState>('checking')

  useEffect(() => {
    fetch('/api/health')
      .then((res) => setServer(res.ok ? 'up' : 'down'))
      .catch(() => setServer('down'))
  }, [])

  return (
    <main style={{ padding: 32 }}>
      <h1>Menagerio</h1>
      <p>Server: {server}</p>
    </main>
  )
}
