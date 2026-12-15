export const carbonCoverUrl = (name: string) => `/api/village/missions/picture?kind=carbon&name=${encodeURIComponent(name)}`

export function carbonCoverCandidates(file: string, picture = '') {
  const generated = file.replace(/\.md$/i, '') + '.png'
  return [...new Set([picture.trim(), generated].filter(Boolean))].map(full => ({
    full,
    // A WebP override must not borrow a generated PNG's same-stem JPEG.
    preview: /\.png$/i.test(full) ? full.replace(/\.png$/i, '.jpg') : /\.jpe?g$/i.test(full) ? full : full + '.preview.jpg',
  }))
}

export function carbonCoverPicture(picture: string, markdown: string) {
  const head = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n\s*\n/, 1)[0]
  return picture.trim() || /^picture:[ \t]*([^\n]+)$/im.exec(head)?.[1]?.trim() || ''
}
