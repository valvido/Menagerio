/** First stop for the keyboard: jumps past the navigation to the page (`<main id="main">`). */
export function SkipLink() {
  return (
    <a
      href="#main"
      className="ui-skip"
      onClick={(event) => {
        // Focus by hand: the router may own the hash, and focus must land on the page.
        const main = document.getElementById('main')
        if (!main) return
        event.preventDefault()
        main.focus()
        main.scrollIntoView?.({ block: 'start' })
      }}
    >
      Skip to content
    </a>
  )
}
