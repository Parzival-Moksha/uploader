export function catalogFallbackThumbnail(category: string | null | undefined): string | undefined {
  switch (category) {
    case 'stylized-nature':
      return '/thumbs/catalog-fallbacks/stylized-nature.svg'
    case 'fantasy-props':
      return '/thumbs/catalog-fallbacks/fantasy-props.svg'
    case 'scifi-megakit':
      return '/thumbs/catalog-fallbacks/scifi-megakit.svg'
    default:
      return undefined
  }
}

export const FUNCTIONAL_THUMBNAIL_URL = '/thumbs/functional/functional-control.svg'

const FUNCTIONAL_THUMBNAILS = new Set(['button', 'toggle', 'slider', 'select', 'multiselect', 'text', 'output', 'google-form-altar', 'google-test-altar'])

/** The picture for one Functional object in the gallery: a template by its id, a placed object by what it is (a Forms or Test altar is a text object with the altar look).
 *  Anything without its own picture keeps the generic control. */
export function functionalThumbnail(item: { id?: string; type?: string; visualStyle?: string; testMode?: boolean }): string {
  const key = item.visualStyle === 'google-form-altar'
    ? (item.testMode || item.id === 'google-test-altar' ? 'google-test-altar' : 'google-form-altar')
    : item.id && FUNCTIONAL_THUMBNAILS.has(item.id) ? item.id : item.type
  return key && FUNCTIONAL_THUMBNAILS.has(key) ? `/thumbs/functional/${key}.svg` : FUNCTIONAL_THUMBNAIL_URL
}
