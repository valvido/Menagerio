/**
 * Anna's call in S01 (Live assist, package 15): she talks Polish. Each line
 * with its English, so a call translates without a model too (the phrasebook).
 */
export const ANNA_CALL = {
  asks: { said: 'Halo? Chciałabym porozmawiać z kimś z obsługi, z prawdziwą osobą.', english: 'Hello? I would like to talk to someone from your team, a real person.' },
  cold: {
    said: 'Ogrzewanie nadal nie działa, a nasz syn ma katar. W sypialni pod dachem jest bardzo zimno, grzejnik grzeje tylko salon.',
    english: 'The heating still does not work and our son has a runny nose. The bedroom under the roof is very cold, the heater only warms the living room.',
  },
  coming: { said: 'Szczerze mówiąc, chcę tylko wiedzieć, że ktoś naprawdę przyjedzie.', english: 'Honestly, I just want to know that someone is really coming.' },
  thanks: { said: 'Dobrze, dziękuję. Do widzenia.', english: 'All right, thank you. Goodbye.' },
} as const

/** Anna's call as phrases for the phrasebook. */
export const SCRIPTED_PHRASES = Object.values(ANNA_CALL).map((line) => ({ language: 'pl', ...line }))
