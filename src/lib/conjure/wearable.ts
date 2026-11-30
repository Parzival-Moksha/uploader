// A conjured model may be worn as a body when rigging (or an animation on top of a rig) made it
// (POST /api/conjure/[id]/wearable turns it into a VRM; the Text to 3D Level 2 and Pic to 3D windows offer "Wear it").
export function isWearableAsset(asset: { status?: string; glbPath?: string; action?: string } | null | undefined): boolean {
  return Boolean(asset && asset.status === 'ready' && asset.glbPath && (asset.action === 'rig' || asset.action === 'animate'))
}
