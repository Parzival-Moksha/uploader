'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { DONE_PAGE_MAX, DONE_PAGE_SIZE } from '@/lib/village/mission-done'

export interface DonePageResponse<T> {
  missions?: T[]
  total?: number
  offset?: number
  limit?: number
  hasMore?: boolean
  version?: string
  error?: string
}

export interface DoneMissionsState<T extends { file: string }> {
  items: T[]
  total: number
  hasMore: boolean
  loading: boolean
  error: string
  initialized: boolean
  loadMore: () => Promise<void>
  refreshLoaded: () => Promise<void>
  syncTotal: (nextTotal: number) => void
  reset: () => void
}

/**
 * Shared 35-at-a-time lazy loader for Mindcraft's DONE section (Carbon and Silicon).
 * Fetches nothing until the DONE section scrolls into view (loadMore), deduplicates across
 * live completions, and discards stale responses when order or refresh generation changes.
 */
export function useDoneMissions<T extends { file: string }>(
  endpoint: string,
  order: 'newest' | 'oldest' = 'newest',
  pageSize = DONE_PAGE_SIZE,
): DoneMissionsState<T> {
  const [items, setItems] = useState<T[]>([])
  const [total, setTotal] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [initialized, setInitialized] = useState(false)

  const generationRef = useRef(0)
  const inFlightRef = useRef(false)
  const nextOffsetRef = useRef(0)
  const initializedRef = useRef(false)
  const hasMoreRef = useRef(false)
  const loadedCountRef = useRef(0)
  const snapshotTotalRef = useRef<number | null>(null)
  const snapshotVersionRef = useRef<string | null>(null)
  const loadedFilesRef = useRef<Set<string>>(new Set())

  const reset = useCallback(() => {
    generationRef.current += 1
    inFlightRef.current = false
    nextOffsetRef.current = 0
    initializedRef.current = false
    hasMoreRef.current = false
    loadedCountRef.current = 0
    snapshotTotalRef.current = null
    snapshotVersionRef.current = null
    loadedFilesRef.current = new Set()
    setItems([])
    setHasMore(false)
    setLoading(false)
    setError('')
    setInitialized(false)
  }, [])

  // Reset pagination whenever endpoint or sort order changes.
  useEffect(() => {
    reset()
  }, [endpoint, order, reset])

  const syncTotal = useCallback((nextTotal: number) => {
    const safe = Number.isFinite(nextTotal) && nextTotal >= 0 ? Math.floor(nextTotal) : 0
    setTotal(safe)
    if (!initializedRef.current) {
      hasMoreRef.current = safe > 0
      setHasMore(safe > 0)
    }
  }, [])

  /**
   * Fetch a coherent `0..targetCount` prefix in `<= DONE_PAGE_MAX` chunks.
   * If total, server version, or a repeated file indicates the ordered set shifted between chunks,
   * discard the partial snapshot and retry from offset 0 (up to 3 attempts). Returns `null` if
   * cancelled or if concurrent churn persists across every attempt.
   */
  const fetchCoherentRange = useCallback(async (
    targetCount: number,
    gen: number,
    throwOnHttpError: boolean,
  ): Promise<{
    items: T[]
    total: number
    offset: number
    hasMore: boolean
    version: string | null
    files: Set<string>
  } | null> => {
    const maxAttempts = 3
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const merged: T[] = []
      const seen = new Set<string>()
      let offset = 0
      let firstTotal: number | null = null
      let firstVersion: string | null = null
      let nextTotal = 0
      let lastHasMore = false
      let drifted = false

      while (offset < targetCount) {
        const chunkLimit = Math.min(DONE_PAGE_MAX, targetCount - offset)
        const qs = new URLSearchParams({ done: '1', offset: String(offset), limit: String(chunkLimit) })
        if (order === 'oldest') qs.set('order', 'oldest')
        const response = await fetch(`${endpoint}?${qs.toString()}`, { cache: 'no-store' })
        const data = await response.json() as DonePageResponse<T>
        if (!response.ok) {
          if (throwOnHttpError) throw new Error(data.error || `HTTP ${response.status}`)
          return null
        }
        if (gen !== generationRef.current) return null

        const batch = Array.isArray(data.missions) ? data.missions : []
        const chunkTotal = typeof data.total === 'number' ? data.total : null
        const chunkVersion = typeof data.version === 'string' ? data.version : null

        if (offset === 0) {
          firstTotal = chunkTotal
          firstVersion = chunkVersion
        } else {
          if (firstTotal !== null && chunkTotal !== null && chunkTotal !== firstTotal) {
            drifted = true
            break
          }
          if (firstVersion !== null && chunkVersion !== null && chunkVersion !== firstVersion) {
            drifted = true
            break
          }
        }

        nextTotal = chunkTotal ?? offset + batch.length
        lastHasMore = typeof data.hasMore === 'boolean' ? data.hasMore : offset + batch.length < nextTotal

        for (const item of batch) {
          if (seen.has(item.file)) {
            drifted = true
            break
          }
          seen.add(item.file)
          merged.push(item)
        }
        if (drifted) break

        offset += batch.length
        if (batch.length === 0 || !lastHasMore || batch.length < chunkLimit) break
      }

      if (gen !== generationRef.current) return null
      if (drifted) continue

      return {
        items: merged,
        total: nextTotal,
        offset,
        hasMore: lastHasMore,
        version: firstVersion,
        files: seen,
      }
    }
    return null
  }, [endpoint, order])

  const commitSnapshot = useCallback((snapshot: {
    items: T[]
    total: number
    offset: number
    hasMore: boolean
    version: string | null
    files: Set<string>
  }) => {
    nextOffsetRef.current = snapshot.offset
    loadedCountRef.current = snapshot.items.length
    hasMoreRef.current = snapshot.hasMore
    initializedRef.current = true
    snapshotTotalRef.current = snapshot.total
    snapshotVersionRef.current = snapshot.version
    loadedFilesRef.current = snapshot.files
    setItems(snapshot.items)
    setTotal(snapshot.total)
    setHasMore(snapshot.hasMore)
    setError('')
    setInitialized(true)
  }, [])

  const loadMore = useCallback(async () => {
    if (inFlightRef.current) return
    if (initializedRef.current && !hasMoreRef.current) return
    inFlightRef.current = true
    const gen = generationRef.current
    const offset = nextOffsetRef.current
    setLoading(true)
    setError('')
    try {
      const qs = new URLSearchParams({ done: '1', offset: String(offset), limit: String(pageSize) })
      if (order === 'oldest') qs.set('order', 'oldest')
      const response = await fetch(`${endpoint}?${qs.toString()}`, { cache: 'no-store' })
      const data = await response.json() as DonePageResponse<T>
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`)
      if (gen !== generationRef.current) return

      const batch = Array.isArray(data.missions) ? data.missions : []
      const chunkTotal = typeof data.total === 'number' ? data.total : null
      const chunkVersion = typeof data.version === 'string' ? data.version : null
      const nextTotal = chunkTotal ?? offset + batch.length
      const nextOffset = offset + batch.length
      const nextHasMore = typeof data.hasMore === 'boolean' ? data.hasMore : nextOffset < nextTotal

      if (offset === 0) {
        const files = new Set(batch.map(m => m.file))
        commitSnapshot({ items: batch, total: nextTotal, offset: nextOffset, hasMore: nextHasMore, version: chunkVersion, files })
        return
      }

      // If the ordered set changed since the previous page (version, total, or repeated file),
      // reconcile cleanly from offset 0 so removed rows disappear and shifted rows are never skipped.
      const versionDrifted = snapshotVersionRef.current !== null && chunkVersion !== null && chunkVersion !== snapshotVersionRef.current
      const totalDrifted = snapshotTotalRef.current !== null && chunkTotal !== null && chunkTotal !== snapshotTotalRef.current
      const dupDrifted = batch.some(item => loadedFilesRef.current.has(item.file))
      if (versionDrifted || totalDrifted || dupDrifted) {
        const reconciled = await fetchCoherentRange(offset + pageSize, gen, true)
        if (gen !== generationRef.current) return
        if (reconciled) {
          commitSnapshot(reconciled)
        } else {
          setError('finished list kept changing while loading')
        }
        return
      }

      const nextFiles = new Set(loadedFilesRef.current)
      for (const item of batch) nextFiles.add(item.file)
      nextOffsetRef.current = nextOffset
      initializedRef.current = true
      hasMoreRef.current = nextHasMore
      snapshotTotalRef.current = nextTotal
      if (chunkVersion !== null) snapshotVersionRef.current = chunkVersion
      loadedFilesRef.current = nextFiles
      setTotal(nextTotal)
      setHasMore(nextHasMore)
      setInitialized(true)
      setItems(prev => {
        const merged = [...prev, ...batch]
        loadedCountRef.current = merged.length
        return merged
      })
    } catch (problem) {
      if (gen === generationRef.current) {
        setError(problem instanceof Error ? problem.message : String(problem))
      }
    } finally {
      if (gen === generationRef.current) {
        inFlightRef.current = false
        setLoading(false)
      }
    }
  }, [endpoint, order, pageSize, commitSnapshot, fetchCoherentRange])

  const refreshLoaded = useCallback(async () => {
    // Never trigger a DONE fetch on Mindcraft open or background poll if the user has not scrolled into DONE yet.
    if (!initializedRef.current || inFlightRef.current) return
    inFlightRef.current = true
    const gen = generationRef.current
    const targetCount = Math.max(pageSize, loadedCountRef.current)
    try {
      const snapshot = await fetchCoherentRange(targetCount, gen, false)
      if (snapshot && gen === generationRef.current) {
        commitSnapshot(snapshot)
      }
    } catch {
      // Retain last loaded DONE items on transient poll error
    } finally {
      if (gen === generationRef.current) inFlightRef.current = false
    }
  }, [pageSize, commitSnapshot, fetchCoherentRange])

  return { items, total, hasMore, loading, error, initialized, loadMore, refreshLoaded, syncTotal, reset }
}
