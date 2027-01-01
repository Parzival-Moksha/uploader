import type { BooksTab } from './BooksView'

export const OPEN_BOOKS_EVENT = 'oasis:open-books'
/** Opens the receipts (or the books) from anywhere: a menu, a key, a screen in the world. */
export function openBooks(tab: BooksTab = 'receipts') { window.dispatchEvent(new CustomEvent(OPEN_BOOKS_EVENT, { detail: tab })) }
