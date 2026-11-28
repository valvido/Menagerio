// The language adapter with Gemini: one small request per translation,
// shortening or summary. On any failure, or when it is slow, the fallback
// answers, so a call never waits on a broken model.
import { GoogleGenAI, ThinkingLevel } from '@google/genai'
import type { Language } from '../index.ts'

type Options = { apiKey: string; model: string; fallback: Language; timeoutMs?: number }

export function geminiLanguage(options: Options): Language {
  const ai = new GoogleGenAI({ apiKey: options.apiKey })
  const ask = async (instruction: string, input: string, json: boolean): Promise<string> => {
    const response = await ai.models.generateContent({
      model: options.model,
      contents: [{ role: 'user', parts: [{ text: input }] }],
      config: {
        abortSignal: AbortSignal.timeout(options.timeoutMs ?? 8_000),
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction: instruction,
        temperature: 0.2,
        ...(json ? { responseMimeType: 'application/json' } : {}),
      },
    })
    const text = response.text?.trim()
    if (!text) throw new Error('empty answer')
    return text
  }
  const failed = (what: string, error: unknown) => console.error(`gemini ${what} failed, using the phrasebook: ${(error as Error).message}`)

  return {
    name: `gemini:${options.model}`,
    async translate(text, to) {
      try {
        const answer = JSON.parse(
          await ask(
            `You translate what people say on a phone call between a guest of Arbio (furnished apartments) and Arbio's guest team. ` +
              `Translate the user's text into the language with ISO 639-1 code "${to}". Keep the tone, names, times and numbers. ` +
              `Answer JSON: {"text": the translation, "from": the ISO 639-1 code of the language the text was in}.`,
            text,
            true,
          ),
        ) as { text?: unknown; from?: unknown }
        if (typeof answer.text !== 'string' || !answer.text.trim()) throw new Error('no translation')
        const from = typeof answer.from === 'string' && /^[a-z]{2,3}$/.test(answer.from) ? answer.from : 'en'
        return { text: answer.text.trim(), from }
      } catch (error) {
        failed('translate', error)
        return options.fallback.translate(text, to)
      }
    },
    async shorten(text) {
      try {
        return await ask('Make this sentence for a colleague to say on the phone shorter: one sentence, same facts and times, same language. Answer with the sentence only.', text, false)
      } catch (error) {
        failed('shorten', error)
        return options.fallback.shorten(text)
      }
    },
    async rewrite(text, how) {
      try {
        return await ask(
          `Rewrite this message from Arbio's guest team to a guest staying in one of its furnished apartments. ` +
            (how === 'shorter'
              ? 'Make it shorter: fewer words, every fact, time, name and number kept. '
              : 'Make it warmer: kind and personal, plain words, no exaggeration, every fact, time, name and number kept. ') +
            'Keep the language it is written in. Answer with the message only.',
          text,
          false,
        )
      } catch (error) {
        failed('rewrite', error)
        return options.fallback.rewrite(text, how)
      }
    },
    async summarize(call) {
      try {
        return await ask(
          'Summarise this phone call for the case timeline of Arbio\'s guest team, in English: two or three short sentences, ' +
            'what the guest needed, what the colleague promised or did, and anything still open. No greeting, no headings.',
          JSON.stringify(call),
          false,
        )
      } catch (error) {
        failed('summarize', error)
        return options.fallback.summarize(call)
      }
    },
  }
}
