// Unpacks a model's pictures away from the page's own thread (src/lib/forge/worker-pictures.ts).
const scope = self as unknown as { onmessage: ((e: MessageEvent<{ id: number; url: string }>) => void) | null; postMessage: (message: unknown, transfer?: Transferable[]) => void }

scope.onmessage = async ({ data: { id, url } }) => {
  try {
    const blob = await (await fetch(url)).blob()
    // The same two settings as three's own picture loader under GLTFLoader.
    const picture = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
    scope.postMessage({ id, picture }, [picture])
  } catch (error) {
    scope.postMessage({ id, error: String(error) })
  }
}
export {}
