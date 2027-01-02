'use client'

// The picture on a standing board. The plane is drawn at once, so the frame is never empty.
// Near boards keep the file. Far boards wait their turn and keep a small copy.

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

import { fitPictureInBoard } from '@/lib/slide-gallery'
import { isCrossOrigin, localMediaUrl } from '@/lib/local-media-url'
import { requestSlidePicture } from '@/lib/slide-picture-queue'

const FAR_EDGE = 256

function smallCopy(image: HTMLImageElement): HTMLCanvasElement | HTMLImageElement {
  const edge = Math.max(image.width || 0, image.height || 0)
  if (!(edge > FAR_EDGE)) return image
  const scale = FAR_EDGE / edge
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round((image.width || FAR_EDGE) * scale))
  canvas.height = Math.max(1, Math.round((image.height || FAR_EDGE) * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) return image
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas
}

function textureFrom(source: HTMLImageElement | HTMLCanvasElement, width: number, height: number): THREE.Texture {
  const texture = new THREE.Texture(source)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  texture.userData.slideWidth = width
  texture.userData.slideHeight = height
  return texture
}

/** The running film of a video slide, or null while there is none. Leaving the slide stops it and lets the file go. */
function useFilm(videoUrl: string | undefined): THREE.VideoTexture | null {
  const [film, setFilm] = useState<THREE.VideoTexture | null>(null)
  useEffect(() => {
    if (!videoUrl) return
    const video = document.createElement('video')
    const src = localMediaUrl(videoUrl)
    if (isCrossOrigin(src, window.location.origin)) video.crossOrigin = 'anonymous'
    video.loop = true
    video.playsInline = true
    video.preload = 'auto'
    // Some browsers stop handing over frames of a video that is fully hidden.
    video.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.001;pointer-events:none;z-index:-1'
    let gone = false
    let texture: THREE.VideoTexture | null = null
    const firstFrame = () => {
      if (gone || texture || !video.videoWidth) return
      texture = new THREE.VideoTexture(video)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.generateMipmaps = false
      setFilm(texture)
    }
    video.addEventListener('timeupdate', firstFrame)
    document.body.appendChild(video)
    video.src = src
    // With sound when the browser allows it, without when it does not.
    video.play().catch(() => {
      if (gone) return
      video.muted = true
      video.play().catch(() => { /* the still stays */ })
    })
    return () => {
      gone = true
      video.removeEventListener('timeupdate', firstFrame)
      video.pause()
      video.removeAttribute('src')
      video.load()
      video.remove()
      texture?.dispose()
      setFilm(null)
    }
  }, [videoUrl])
  return film
}

export function SlidePicture({
  imageUrl,
  scale,
  opacity = 1,
  sharp,
  order,
  videoUrl,
  playing = false,
  onAspect,
}: {
  imageUrl: string
  scale: number
  opacity?: number
  sharp: boolean
  order: number
  /** A video slide: imageUrl is its first moment, and the film runs only while `playing`. */
  videoUrl?: string
  playing?: boolean
  onAspect?: (aspect: number) => void
}) {
  const [map, setMap] = useState<THREE.Texture | null>(null)
  const owned = useRef<THREE.Texture | null>(null)
  const shownUrl = useRef<string | null>(null)
  const shownKey = useRef<string | null>(null)
  const shown = Math.min(1, Math.max(0, opacity))
  const known = map ? Number(map.userData.slideWidth) / Number(map.userData.slideHeight) : 16 / 9
  const fitted = fitPictureInBoard(known > 0 ? known : 16 / 9, undefined, scale)
  useEffect(() => {
    const url = localMediaUrl(imageUrl)
    const key = `${url}\0${sharp ? '1' : '0'}`
    // A different slide must not keep the previous picture, including when the new load fails.
    if (owned.current && shownUrl.current !== url) {
      const previous = owned.current
      owned.current = null
      shownUrl.current = null
      shownKey.current = null
      previous.dispose()
      setMap(null)
    }
    // The same URL keeps its picture through a queue reorder. A sharpness change keeps it until the new copy arrives.
    if (owned.current && shownKey.current === key) return
    let alive = true
    const cancel = requestSlidePicture(url, sharp, order, image => {
      if (!alive) return
      if (shownUrl.current !== null && shownUrl.current !== url) return
      const widthPx = image.width || 1
      const heightPx = image.height || 1
      const source = sharp ? image : smallCopy(image)
      const texture = textureFrom(source, widthPx, heightPx)
      const previous = owned.current
      owned.current = texture
      shownUrl.current = url
      shownKey.current = key
      if (previous && previous !== texture) previous.dispose()
      setMap(texture)
      if (widthPx > 0 && heightPx > 0) onAspect?.(widthPx / heightPx)
    })
    return () => {
      alive = false
      cancel()
    }
  }, [imageUrl, onAspect, order, sharp])
  useEffect(() => () => {
    const texture = owned.current
    owned.current = null
    shownKey.current = null
    texture?.dispose()
  }, [])
  const film = useFilm(playing ? videoUrl : undefined)
  const drawn = film ?? map
  return (
    <group position={[0, fitted.h / 2, 0]}>
      <mesh>
        <planeGeometry args={[fitted.fitW, fitted.fitH]} />
        {drawn ? (
          // A film and a still need different shaders, so the material is made again for the other kind.
          <meshBasicMaterial key={film ? 'film' : 'still'} map={drawn} side={THREE.FrontSide} toneMapped={false} transparent={shown < 1} opacity={shown} depthWrite={shown >= 1} />
        ) : (
          <meshStandardMaterial color="#d9d3c7" side={THREE.FrontSide} transparent={shown < 1} opacity={shown} depthWrite={shown >= 1} roughness={0.9} />
        )}
      </mesh>
    </group>
  )
}
