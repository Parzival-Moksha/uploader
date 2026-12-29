import { buildWalkTree, type WalkPart } from '../lib/forge/walk-geometry'

self.onmessage = ({ data }: MessageEvent<WalkPart[]>) => {
  try {
    const tree = buildWalkTree(data)
    const transfer = [tree.positions.buffer, tree.packed.index.buffer, ...tree.packed.roots] as ArrayBuffer[]
    if (tree.walkOnly) transfer.push(tree.walkOnly.buffer as ArrayBuffer)
    self.postMessage(tree, { transfer })
  } catch {
    self.postMessage(null)
  }
}
