/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

import type { StatusVariant } from '@/components/status-badge'

/**
 * Shared announcement identity, publish-window check, semantic badge mapping
 * and auto-open session signature helpers used across the login dialog,
 * top-bar notification popover and dashboard overview panel.
 */
export type AnnouncementKeySource = {
  id?: unknown
  publishDate?: unknown
  content?: unknown
  extra?: unknown
  type?: unknown
  title?: unknown
  link?: unknown
}

export type AnnouncementBadgeMeta = {
  labelKey: 'Ongoing' | 'Success' | 'Warning' | 'Error'
  variant: StatusVariant
}

/** Allow minor client/server clock drift before treating a timestamp as scheduled in the future. */
export const PUBLISH_CLOCK_SKEW_MS = 60 * 1000

const AUTO_OPENED_SESSION_ITEM = 'announcements-dialog:auto-opened'
const DISMISSED_TODAY_STORAGE_ITEM = 'announcements-dialog:dismissed-today'

const ANNOUNCEMENT_BADGE_MAP: Record<string, AnnouncementBadgeMeta> = {
  ongoing: { labelKey: 'Ongoing', variant: 'info' },
  success: { labelKey: 'Success', variant: 'success' },
  warning: { labelKey: 'Warning', variant: 'warning' },
  error: { labelKey: 'Error', variant: 'danger' },
}

function asTrimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function hashString(input: string): string {
  let hash = 0
  if (!input) return '0'

  for (let i = 0; i < input.length; i += 1) {
    const chr = input.charCodeAt(i)
    hash = (hash << 5) - hash + chr
    hash |= 0
  }

  return hash.toString(36)
}

function buildContentHash(item: AnnouncementKeySource): string {
  const fingerprint = JSON.stringify({
    publishDate: asTrimmedString(item.publishDate),
    content: asTrimmedString(item.content),
    extra: asTrimmedString(item.extra),
    type: asTrimmedString(item.type),
    title: asTrimmedString(item.title),
    link: asTrimmedString(item.link),
  })
  return hashString(fingerprint)
}

/**
 * Generate a unique key for an announcement.
 * - Entries with a backend `id` combine the id and content hash
 *   (`id:<id>:<hash>`) so distinct rows with identical copy stay distinct while
 *   edits to an existing row still re-notify readers of the previous revision.
 * - Entries without an `id` fall back to `hash:<hash>`.
 */
export function getAnnouncementKey(item: AnnouncementKeySource): string {
  if (!item) return ''

  const contentHash = buildContentHash(item)
  if (item.id !== undefined && item.id !== null) {
    const rawId = String(item.id).trim()
    if (rawId) {
      return `id:${rawId}:${contentHash}`
    }
  }

  return `hash:${contentHash}`
}

/**
 * Return true when an announcement's `publishDate` has arrived (or is absent /
 * unparseable, so malformed legacy rows are never silently hidden).
 */
export function isAnnouncementPublished(
  item: { publishDate?: unknown } | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!item) return false
  const raw = item.publishDate
  if (raw === undefined || raw === null || raw === '') return true

  let timestamp = Number.NaN
  if (raw instanceof Date) {
    timestamp = raw.getTime()
  } else if (typeof raw === 'string' || typeof raw === 'number') {
    timestamp = new Date(raw).getTime()
  }

  if (Number.isNaN(timestamp)) return true
  return timestamp <= nowMs + PUBLISH_CLOCK_SKEW_MS
}

function parsePublishTimestamp(value: unknown): number {
  if (value instanceof Date) {
    const time = value.getTime()
    return Number.isNaN(time) ? Number.NaN : time
  }

  if (typeof value !== 'string' && typeof value !== 'number') {
    return Number.NaN
  }

  if (value === '') return Number.NaN
  const time = new Date(value).getTime()
  return Number.isNaN(time) ? Number.NaN : time
}

/**
 * Sort announcements by `publishDate` descending (newest first).
 * Entries with missing or invalid dates are placed after dated entries while
 * preserving their original relative order.
 */
export function sortAnnouncementsByPublishDateDesc<
  T extends AnnouncementKeySource,
>(items: readonly T[]): T[] {
  return items
    .map((item, index) => ({
      item,
      index,
      time: parsePublishTimestamp(item.publishDate),
    }))
    .sort((a, b) => {
      const aValid = !Number.isNaN(a.time)
      const bValid = !Number.isNaN(b.time)
      if (aValid && bValid && a.time !== b.time) return b.time - a.time
      if (aValid !== bValid) return aValid ? -1 : 1
      return a.index - b.index
    })
    .map((entry) => entry.item)
}

/**
 * Map non-default announcement types to their `StatusBadge` presentation.
 * Returns `null` for `default` (or unknown) types so regular notices stay quiet.
 */
export function getAnnouncementTypeBadge(
  type: unknown
): AnnouncementBadgeMeta | null {
  if (typeof type !== 'string') return null
  return ANNOUNCEMENT_BADGE_MAP[type] ?? null
}

export function readAutoOpenedAnnouncementKeys(): string[] {
  try {
    const raw = window.sessionStorage.getItem(AUTO_OPENED_SESSION_ITEM)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (value): value is string => typeof value === 'string' && value.length > 0
    )
  } catch {
    return []
  }
}

export function rememberAutoOpenedAnnouncementKeys(
  keys: readonly string[]
): void {
  try {
    const next = [
      ...new Set([
        ...readAutoOpenedAnnouncementKeys(),
        ...keys.filter((key) => key.length > 0),
      ]),
    ]
    window.sessionStorage.setItem(AUTO_OPENED_SESSION_ITEM, JSON.stringify(next))
  } catch {
    // Storage can be blocked in private browsing; the dialog still works.
  }
}

export function clearAutoOpenedSignature(): void {
  try {
    window.sessionStorage.removeItem(AUTO_OPENED_SESSION_ITEM)
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

/**
 * Keys of announcements suppressed by "Don't show again today" for `date`.
 * Used to keep the same batch closed for the rest of today while still
 * allowing newly published or edited announcements to prompt.
 */
export function readDismissedTodayAnnouncementKeys(date: string): string[] {
  try {
    const raw = window.localStorage.getItem(DISMISSED_TODAY_STORAGE_ITEM)
    if (!raw) return []
    const parsed = JSON.parse(raw) as { date?: unknown; keys?: unknown }
    if (parsed.date !== date || !Array.isArray(parsed.keys)) return []
    return parsed.keys.filter(
      (value): value is string => typeof value === 'string' && value.length > 0
    )
  } catch {
    return []
  }
}

export function rememberDismissedTodayAnnouncementKeys(
  date: string,
  keys: readonly string[]
): void {
  try {
    const next = [
      ...new Set([
        ...readDismissedTodayAnnouncementKeys(date),
        ...keys.filter((key) => key.length > 0),
      ]),
    ]
    window.localStorage.setItem(
      DISMISSED_TODAY_STORAGE_ITEM,
      JSON.stringify({ date, keys: next })
    )
  } catch {
    // Storage can be blocked in private browsing; the dialog still works.
  }
}
