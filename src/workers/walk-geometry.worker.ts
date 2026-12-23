import { buildWalkTree, type WalkPart } from '../lib/forge/walk-geometry'

self.onmessage = ({ data }: MessageEvent<WalkPart[]>) => {
  try {
    const tree = buildWalkTree(data)
    self.postMessage(tree, { transfer: [tree.positions.buffer, tree.packed.index.buffer, ...tree.packed.roots] as ArrayBuffer[] })
  } catch {
    self.postMessage(null)
  }
}
