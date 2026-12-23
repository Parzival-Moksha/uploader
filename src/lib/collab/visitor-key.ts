'use client'

/**
 * A link visitor's own key (the visitor spec, part 1): Ed25519, made by the browser and not exportable, kept in
 * IndexedDB so the same browser is the same visitor tomorrow; where that is blocked it lives as long as the tab.
 * A browser without Ed25519 gets null: there is no weaker way in.
 */
const DB = 'oasis-visitor'
const STORE = 'keys'
const ID = 'ed25519'
/** A storage that never answers (a blocked upgrade, a private window) must not hold up the door. */
const STORAGE_MS = 3000

export interface VisitorKey {
  /** The raw public key, base64url. */
  pk: string
  sign: (bytes: Uint8Array) => Promise<Uint8Array>
}

export function toBase64Url(bytes: Uint8Array): string {
  let text = ''
  for (const b of bytes) text += String.fromCharCode(b)
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function usable(pair: unknown): pair is CryptoKeyPair {
  const p = pair as Partial<CryptoKeyPair> | undefined
  return p?.privateKey?.type === 'private' && p.privateKey.extractable === false && p.privateKey.algorithm?.name === 'Ed25519'
    && p.publicKey?.type === 'public'
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE) }
    req.onsuccess = () => resolve(req.result)
    req.onerror = req.onblocked = () => reject(req.error ?? new Error('no storage'))
  })
}

/** The kept pair. With `fresh`, it is written unless another tab was faster: then that one's is used. */
async function keptPair(fresh?: CryptoKeyPair): Promise<CryptoKeyPair | null> {
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, fresh ? 'readwrite' : 'readonly')
      let pair: CryptoKeyPair | null = null
      const req = tx.objectStore(STORE).get(ID)
      req.onsuccess = () => {
        if (usable(req.result)) pair = req.result
        else if (fresh) { tx.objectStore(STORE).put(fresh, ID); pair = fresh }
      }
      tx.oncomplete = () => resolve(pair)
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('no storage'))
    })
  } finally { db.close() }
}

const inTime = <T>(work: Promise<T>): Promise<T | null> => Promise.race([
  work.catch(() => null),
  new Promise<null>(resolve => { setTimeout(() => resolve(null), STORAGE_MS) }),
])

async function load(): Promise<VisitorKey | null> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return null
  let pair = await inTime(keptPair())
  if (!pair) {
    let fresh: CryptoKeyPair
    try { fresh = await subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']) as CryptoKeyPair } catch { return null }
    pair = await inTime(keptPair(fresh)) ?? fresh
  }
  const { privateKey, publicKey } = pair
  try {
    const pk = toBase64Url(new Uint8Array(await subtle.exportKey('raw', publicKey)))
    return { pk, sign: async bytes => new Uint8Array(await subtle.sign({ name: 'Ed25519' }, privateKey, bytes as unknown as BufferSource)) }
  } catch { return null }
}

let loading: Promise<VisitorKey | null> | null = null
/** This browser's key, the same one for the life of the page. */
export function visitorKey(): Promise<VisitorKey | null> {
  return loading ??= load()
}

/** What the room server's verifyAssertion reads. `exp` comes from the server's own clock, so a wrong one here does not matter. */
export async function signVisitorAssertion(key: VisitorKey, claim: { nonce: string; origin: string; exp: number }): Promise<string> {
  const body = new TextEncoder().encode(JSON.stringify({ v: 1, nonce: claim.nonce, origin: claim.origin, exp: claim.exp, pk: key.pk }))
  return `${toBase64Url(body)}.${toBase64Url(await key.sign(body))}`
}
