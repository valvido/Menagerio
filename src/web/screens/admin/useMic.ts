// The colleague's mic on a call (Live assist and the night phone): each turn
// they finish is said on the call. Without a mic or a voice key, they type.
// The switching (the last press wins, even while the mic is still opening)
// is in logic/micSwitch.ts.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { voice } from '../../voice'
import { createMicSwitch, type MicState, type MicSwitch } from './logic/micSwitch'

/** The colleague's mic: each turn they finish is said on the call. Without a mic or a key, they type. */
export function useMic(onCall: boolean, onTurn: (text: string) => void) {
  const [state, setState] = useState<MicState>('off')
  const [heard, setHeard] = useState('')
  const turn = useRef(onTurn)
  useLayoutEffect(() => {
    turn.current = onTurn
  })
  // Made on first use (a click or an effect), never during render.
  const switchRef = useRef<MicSwitch | null>(null)
  const mic = () =>
    (switchRef.current ??= createMicSwitch(
      voice,
      {
        onPartial: setHeard,
        onTurn: (text) => {
          setHeard('')
          if (text.trim()) turn.current(text.trim())
        },
        onLost: () => setHeard(''),
      },
      setState,
    ))
  const stop = () => {
    mic().off()
    setHeard('')
  }
  useEffect(() => {
    if (!onCall) switchRef.current?.off()
  }, [onCall])
  useEffect(() => () => switchRef.current?.off(), [])
  // While it opens it shows as on: the next press switches it off.
  const shown: 'off' | 'on' | 'unavailable' = state === 'opening' ? 'on' : state
  return { state: shown, heard, start: () => mic().on(), stop, toggle: () => (['on', 'opening'].includes(mic().state()) ? stop() : mic().on()) }
}
