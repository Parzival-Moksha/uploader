// Raw file data written out as letters never fills a thread (the owner, 10 Dec: one picture written as base64 stood
// 50 pages tall in Wizard's). The engine turns what it knows into the real picture (pictures.js picturesOutOfText);
// this is for whatever still comes through: a size in words, in place of the letters.

/** This many letters in one unbroken run is file data, not something to read. */
export const RAW_DATA_MIN = 4000

const LETTERS = `[A-Za-z0-9+/=_-]{${RAW_DATA_MIN},}`
// A whole data link with its brackets ("[@image](data:image/png;base64,...)"), or a bare run with or without its
// "data:..." start. A run is only tried where one begins, so a long text costs one pass.
const RAW = new RegExp(`!?\\[[^\\]\\n]{0,80}\\]\\(data:([a-z]+)[^,\\s)]{0,80},${LETTERS}\\)|(?:data:([a-z]+)[^,\\s)]{0,80},)?(?<![A-Za-z0-9+/=_-])${LETTERS}`, 'g')

/** The text with each long run of raw file data said in words. A ![...](data:image/...) too: the thread draws no data link. */
export function withoutRawData(text: string): string {
  if (text.length < RAW_DATA_MIN) return text
  return text.replace(RAW, (all: string, linked?: string, bare?: string) => {
    const kind = linked || bare
    const size = all.length >= 1024 * 1024 ? `${(all.length / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(all.length / 1024)} KB`
    return `[${kind === 'image' ? 'a picture' : 'file data'} written out as text, ${size}, not shown]`
  })
}
