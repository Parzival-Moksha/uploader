// Cut a (rigged) GLB's triangles to about a target, keeping its skin, UVs and textures (Animator's tool, 27 Nov, moved
// into the repo for the 3D spells' "Wear it": a Tripo photo character came back at 1.43 million triangles, 56 MB).
//   node scripts/slim-glb.mjs <in.glb> <out.glb> [target=80000]
// A model already under the target is written unchanged. Prints "<before> -> <after> triangles".
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { NodeIO } from '@gltf-transform/core'
import { weld, simplify, prune, dedup } from '@gltf-transform/functions'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(path.join(ROOT, 'package.json'))

/** A plain import first (meshoptimizer is a direct, pinned dependency since 28 Nov: Animator, it came only through
 *  @types/three before); for an install made before that, pnpm's store. @gltf-transform/extensions comes with functions. */
async function importIndirect(name) {
  try { return await import(name) } catch { /* not hoisted */ }
  const store = path.join(ROOT, 'node_modules', '.pnpm')
  const dir = fs.existsSync(store) ? fs.readdirSync(store).filter(entry => entry.startsWith(`${name.replace('/', '+')}@`)).sort().pop() : null
  if (!dir) throw new Error(`${name} is not installed`)
  const pkgDir = path.join(store, dir, 'node_modules', name)
  const entry = require.resolve(pkgDir)
  return import(pathToFileURL(entry).href)
}

const [input, output, targetArg] = process.argv.slice(2)
if (!input || !output) { console.error('usage: slim-glb.mjs <in.glb> <out.glb> [target]'); process.exit(1) }
const target = Math.max(1000, Number(targetArg || 80000))

const { ALL_EXTENSIONS } = await importIndirect('@gltf-transform/extensions')
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const doc = await io.read(input)
const count = () => doc.getRoot().listMeshes().flatMap(mesh => mesh.listPrimitives())
  .reduce((sum, prim) => sum + (prim.getIndices() ? prim.getIndices().getCount() : (prim.getAttribute('POSITION')?.getCount() || 0)) / 3, 0)
const before = Math.round(count())
if (before > target) {
  const { MeshoptSimplifier } = await importIndirect('meshoptimizer')
  await MeshoptSimplifier.ready
  await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: target / before, error: 0.002, lockBorder: false }), prune(), dedup())
}
await io.write(output, doc)
console.log(`${before} -> ${Math.round(count())} triangles`)
