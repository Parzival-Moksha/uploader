// The decoder of packed (Draco) 3D models comes from our own site. drei's default is www.gstatic.com: code from another
// site running in every visitor's page, and nothing at all without the net (Hacker, 24 Dec). drei makes its one loader at
// the first model, so this is set where the scene starts, before any model is asked for.
import { useGLTF } from '@react-three/drei'

export const DRACO_DECODER_PATH = `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/vendor/draco/`

useGLTF.setDecoderPath(DRACO_DECODER_PATH)
