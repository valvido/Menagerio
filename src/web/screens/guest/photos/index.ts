// One photo per apartment, by listing id, shown at the top of Your stay.
// Bundled with the app: the Arbio data carries no listing photos.

const photos = import.meta.glob<string>('./LST-*.webp', { eager: true, import: 'default' })

/** The apartment's photo URL, or null when there is none (the header stays plain). */
export function apartmentPhoto(listingId: string): string | null {
  return photos[`./${listingId}.webp`] ?? null
}
