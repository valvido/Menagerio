/**
 * The Arbio wordmark, drawn: the flat-topped A and the light, round rbio of
 * Arbio's logo, which no web font reproduces. Takes the text colour, so it
 * follows the light and dark themes.
 */
export function Wordmark({ className }: { className?: string }) {
  return (
    <svg viewBox="55 180 1345 445" role="img" aria-label="Arbio" className={className ? `ui-wordmark-svg ${className}` : 'ui-wordmark-svg'} fill="currentColor" fillRule="evenodd">
      <path d="M60 428 L205 184 L262 184 L410 428 L410 613 L359 613 L359 466 L108 466 L108 613 L60 613 Z M120 422 L234 230 L349 422 Z" />
      <path d="M466 303 H514 V355 C540 316 572 297 607 297 C616 297 622 298 628 301 V349 C622 347 614 346 604 346 C552 346 514 383 514 440 V613 H466 Z" />
      <path d="M672 184 H721 V348 C745 315 780 296 822 296 C905 296 954 366 954 460 C954 554 905 622 820 622 C778 622 744 603 721 573 V613 H672 Z M718 459 A93 121 0 1 0 904 459 A93 121 0 1 0 718 459 Z" />
      <path d="M1001 184 H1049 V243 H1001 Z M1001 303 H1049 V613 H1001 Z" />
      <path d="M1096 459 A150 163 0 1 0 1396 459 A150 163 0 1 0 1096 459 Z M1144 459 A102 121 0 1 1 1348 459 A102 121 0 1 1 1144 459 Z" />
    </svg>
  )
}
