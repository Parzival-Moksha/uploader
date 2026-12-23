// The checks and the rebuild of a world's model files, off the page's thread (a 19 MB file takes a while). The same code
// the room server runs. src/lib/collab/world-glb-work.ts starts it.
import { runWorldGlbJob, type WorldGlbJob } from '../lib/collab/world-glb-job'

self.onmessage = ({ data }: MessageEvent<{ id: number; job: WorldGlbJob }>) => {
  void runWorldGlbJob(data.job).then(
    answer => self.postMessage({ id: data.id, answer }, { transfer: 'bytes' in answer ? [answer.bytes.buffer as ArrayBuffer] : [] }),
    () => self.postMessage({ id: data.id, answer: { ok: false, why: 'could not be read' } }),
  )
}
