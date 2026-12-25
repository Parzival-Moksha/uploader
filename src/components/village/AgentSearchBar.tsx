'use client'

// ░▒▓ AGENT SEARCH BAR — shared UI-kit live-filter input across all 4 Oasis themes ▓▒░
// Uses the kit's field + chip tokens so Glass, Forged, Parchment, and Rune all stay crisp on desktop and phone.
// Keeps 3D world keyboard shortcuts (WASD, E, F, T, N, K, M, Delete, Space) completely isolated while focused.

import { useRef, type KeyboardEvent } from 'react'
import { KitChip, useKitStyle } from '../ui-kit'

export interface AgentSearchBarProps {
  value: string
  onChange: (next: string) => void
  placeholder?: string
  ariaLabel?: string
  autoFocus?: boolean
  /** Optional match count summary shown beneath/beside when filtering (e.g. "3 of 64"). */
  countLabel?: string
  /** Called when the user presses Enter inside the search box (e.g. open single match). */
  onSubmit?: () => void
  /** Keep Escape from bubbling even when the query is already empty (true for non-modal drawers). */
  stopEscapeWhenEmpty?: boolean
  /** Optional data-* test hook for the container. */
  dataAttr?: string
}

export function AgentSearchBar({
  value,
  onChange,
  placeholder = 'Search agents: name, role, model, status…',
  ariaLabel = 'Search agents',
  autoFocus = false,
  countLabel,
  onSubmit,
  stopEscapeWhenEmpty = false,
  dataAttr,
}: AgentSearchBarProps) {
  const kit = useKitStyle()
  const inputRef = useRef<HTMLInputElement>(null)
  const hasValue = value.length > 0

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      if (hasValue) {
        event.preventDefault()
        event.stopPropagation()
        onChange('')
        return
      }
      event.currentTarget.blur()
      if (stopEscapeWhenEmpty) {
        event.preventDefault()
        event.stopPropagation()
      }
      return
    }
    if (event.key === 'Enter' && onSubmit) {
      event.preventDefault()
      event.stopPropagation()
      onSubmit()
      return
    }
    // Keep every typed character (WASD, E, F, T, N, K, M, Delete, Backspace, Space) inside the input.
    event.stopPropagation()
  }

  const handleKeyUp = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Escape') event.stopPropagation()
  }

  const clear = () => {
    onChange('')
    inputRef.current?.focus()
  }

  return (
    <div
      data-kit-style={kit}
      data-agent-search-bar
      {...(dataAttr ? { [dataAttr]: '' } : {})}
      className="flex flex-col gap-1"
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <div data-kit-style={kit} className="kit-field relative min-w-0 flex-1">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 opacity-60"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
          </span>
          <input
            ref={inputRef}
            type="text"
            role="searchbox"
            inputMode="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus={autoFocus}
            aria-label={ariaLabel}
            value={value}
            placeholder={placeholder}
            data-agent-search-input
            onChange={event => onChange(event.target.value)}
            onKeyDown={handleKeyDown}
            onKeyUp={handleKeyUp}
            style={{ paddingLeft: 30, paddingRight: 10 }}
          />
        </div>
        {hasValue && (
          <KitChip
            type="button"
            aria-label="Clear search"
            title="Clear search (Esc)"
            data-agent-search-clear
            onClick={clear}
          >
            ✕
          </KitChip>
        )}
      </div>
      {countLabel && (
        <div className="kit-hint px-0.5 tabular-nums" data-agent-search-count>
          {countLabel}
        </div>
      )}
    </div>
  )
}
