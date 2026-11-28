// The colleague's mic on a call (Live assist and the night phone): each turn
// they finish is said on the call. Without a mic or a voice key, they type.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { voice, type Listening } from '../../voice'

/** The colleague's mic: each turn they finish is said on the call. Without a mic or a key, they type. */
export function useMic(onCall: boolean, onTurn: (text: string) => void) {
  const [state, setState] = useState<'off' | 'on' | 'unavailable'>('off')
  const [heard, setHeard] = useState('')
  const listening = useRef<Listening | null>(null)
  const turn = useRef(onTurn)
  useLayoutEffect(() => {
    turn.current = onTurn
  })
  const stop = () => {
    listening.current?.stop()
    listening.current = null
    setHeard('')
    setState((s) => (s === 'unavailable' ? s : 'off'))
  }
  const start = () => {
    if (listening.current) return
    voice
      .listen({
        onPartial: setHeard,
        onTurn: (text) => {
          setHeard('')
          if (text.trim()) turn.current(text.trim())
        },
        onLost: () => stop(),
      })
      .then(
        (l) => {
          listening.current = l
          setState('on')
        },
        () => setState('unavailable'),
      )
  }
  useEffect(() => {
    if (!onCall) {
      listening.current?.stop()
      listening.current = null
    }
  }, [onCall])
  useEffect(() => () => listening.current?.stop(), [])
  return { state, heard, start, stop, toggle: () => (listening.current ? stop() : start()) }
}
