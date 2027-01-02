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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { useNotifications } from '@/hooks/use-notifications'
import {
  getAnnouncementKey,
  sortAnnouncementsByPublishDateDesc,
} from '@/lib/announcement-key'
import * as api from '@/lib/api'
import { clearAuthenticatedClientState } from '@/lib/auth-session'
import { STATUS_QUERY_KEY, STATUS_STORAGE_KEY } from '@/lib/status-query'
import {
  MAX_READ_ANNOUNCEMENT_KEYS,
  useNotificationStore,
} from '@/stores/notification-store'

import {
  AnnouncementsDialog,
  AnnouncementsDialogContent,
} from '../announcements-dialog'

const withId = {
  id: 7,
  content: 'Scheduled maintenance on Friday',
  publishDate: '2026-01-29T08:00:00.000Z',
  type: 'warning',
  extra: 'Expect brief downtime',
}
const withoutId = {
  content: 'New model released without an id',
  publishDate: '2026-01-28T08:00:00.000Z',
  type: 'success',
}
const oldest = {
  id: 9,
  content: 'Older security advisory',
  publishDate: '2026-01-27T08:00:00.000Z',
  type: 'default',
}

function resetNotificationStore() {
  useNotificationStore.setState({
    lastReadNotice: '',
    readAnnouncementKeys: [],
    closedUntilDate: null,
  })
}

function renderConnected(
  announcements: Record<string, unknown>[] = [withId, withoutId],
  client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }),
  extra?: ReactNode
) {
  client.setQueryData(STATUS_QUERY_KEY, {
    announcements_enabled: true,
    announcements,
  })
  client.setQueryData(['notice'], { success: true, data: '' })
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <AnnouncementsDialog />
        {extra}
      </QueryClientProvider>
    ),
  }
}

function renderContent(
  props: Partial<React.ComponentProps<typeof AnnouncementsDialogContent>> = {}
) {
  const announcements = props.announcements ?? []
  return render(
    <AnnouncementsDialogContent
      open
      onOpenChange={() => undefined}
      loading={false}
      announcements={announcements}
      unreadAnnouncements={props.unreadAnnouncements ?? announcements}
      onDismissToday={() => undefined}
      {...props}
    />
  )
}

function UnreadProbe() {
  const notifications = useNotifications()
  return (
    <span data-testid='unread-probe'>{notifications.unreadCount}</span>
  )
}

/**
 * Simulates a scrollable dialog body in jsdom: each announcement item is
 * `itemHeight` tall, the viewport is `viewportHeight` tall, and item rects
 * shift by the scroll container's `scrollTop`.
 */
function mockOverflowLayout(
  itemHeight = 100,
  viewportHeight = 100
): void {
  const originalRect = Element.prototype.getBoundingClientRect

  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(
    function (this: Element) {
      if (this.classList.contains('overflow-y-auto')) {
        return (
          this.querySelectorAll('[data-slot="announcement-item"]').length *
          itemHeight
        )
      }
      return 0
    }
  )
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(
    function (this: Element) {
      if (this.classList.contains('overflow-y-auto')) return viewportHeight
      return 0
    }
  )
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      if (this.classList.contains('overflow-y-auto')) {
        return new DOMRect(0, 0, 400, viewportHeight)
      }
      if (this.getAttribute('data-slot') === 'announcement-item') {
        const parent = this.parentElement
        const siblings = parent
          ? [...parent.querySelectorAll('[data-slot="announcement-item"]')]
          : []
        const index = Math.max(0, siblings.indexOf(this))
        const scrollEl = this.closest('.overflow-y-auto') as HTMLElement | null
        const scrollTop = scrollEl?.scrollTop ?? 0
        return new DOMRect(
          0,
          index * itemHeight - scrollTop,
          400,
          itemHeight
        )
      }
      return originalRect.call(this)
    }
  )
}

function scrollDialogTo(dialog: HTMLElement, scrollTop: number): void {
  const scrollEl = dialog.querySelector('.overflow-y-auto') as HTMLElement
  Object.defineProperty(scrollEl, 'scrollTop', {
    configurable: true,
    writable: true,
    value: scrollTop,
  })
  fireEvent.scroll(scrollEl)
}

beforeEach(() => {
  window.localStorage.clear()
  window.sessionStorage.clear()
  resetNotificationStore()
})

afterEach(() => {
  vi.restoreAllMocks()
  cleanup()
  resetNotificationStore()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

describe('AnnouncementsDialog auto-open and read tracking', () => {
  test('opens automatically in reverse chronological order and marks only initially visible announcements read', async () => {
    mockOverflowLayout()
    renderConnected([withoutId, withId, oldest])

    const dialog = await screen.findByRole('dialog', {
      name: /System Announcements/,
    })
    const items = [
      ...dialog.querySelectorAll('[data-slot="announcement-item"]'),
    ]
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveTextContent('Scheduled maintenance on Friday')
    expect(items[1]).toHaveTextContent('New model released without an id')
    expect(items[2]).toHaveTextContent('Older security advisory')
    expect(screen.getByText('Warning')).toBeVisible()
    expect(screen.getByText('Success')).toBeVisible()
    expect(screen.getByText('Expect brief downtime')).toBeVisible()

    await waitFor(() => {
      expect(useNotificationStore.getState().readAnnouncementKeys).toContain(
        getAnnouncementKey(withId)
      )
    })
    const keys = useNotificationStore.getState().readAnnouncementKeys
    expect(keys).not.toContain(getAnnouncementKey(withoutId))
    expect(keys).not.toContain(getAnnouncementKey(oldest))
    await waitFor(() => {
      expect(
        dialog.querySelector('[data-slot="announcement-unread-count"]')
      ).toHaveTextContent('2')
    })
  })

  test('when no announcement content overflows, all rendered announcements are treated as seen and marked read', async () => {
    renderConnected([withId, withoutId])

    await screen.findByRole('dialog', {
      name: /System Announcements/,
    })
    await waitFor(() => {
      const keys = useNotificationStore.getState().readAnnouncementKeys
      expect(keys).toContain(getAnnouncementKey(withId))
      expect(keys).toContain(getAnnouncementKey(withoutId))
    })
    await waitFor(() => {
      expect(
        document.querySelector('[data-slot="announcement-unread-count"]')
      ).toBeNull()
    })
  })

  test('clicking Got it closes and leaves off-screen announcements unread', async () => {
    mockOverflowLayout()
    const user = userEvent.setup()
    renderConnected()

    await screen.findByRole('dialog', {
      name: /System Announcements/,
    })
    await waitFor(() => {
      expect(useNotificationStore.getState().readAnnouncementKeys).toContain(
        getAnnouncementKey(withId)
      )
    })

    await user.click(screen.getByRole('button', { name: 'Got it' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    const keys = useNotificationStore.getState().readAnnouncementKeys
    expect(keys).toContain(getAnnouncementKey(withId))
    expect(keys).not.toContain(getAnnouncementKey(withoutId))
  })

  test('closing via the top-right close button does not mark off-screen announcements read', async () => {
    mockOverflowLayout()
    const user = userEvent.setup()
    renderConnected()
    const dialog = await screen.findByRole('dialog', {
      name: /System Announcements/,
    })
    await waitFor(() => {
      expect(useNotificationStore.getState().readAnnouncementKeys).toContain(
        getAnnouncementKey(withId)
      )
    })
    const closeButton = dialog.querySelector(
      '[data-slot="dialog-close"]'
    ) as HTMLElement
    await user.click(closeButton)

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    const keys = useNotificationStore.getState().readAnnouncementKeys
    expect(keys).toContain(getAnnouncementKey(withId))
    expect(keys).not.toContain(getAnnouncementKey(withoutId))
  })

  test('closing via Escape does not mark off-screen announcements read', async () => {
    mockOverflowLayout()
    const user = userEvent.setup()
    renderConnected()
    await screen.findByRole('dialog', { name: /System Announcements/ })
    await waitFor(() => {
      expect(useNotificationStore.getState().readAnnouncementKeys).toContain(
        getAnnouncementKey(withId)
      )
    })

    await user.keyboard('{Escape}')

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    const keys = useNotificationStore.getState().readAnnouncementKeys
    expect(keys).toContain(getAnnouncementKey(withId))
    expect(keys).not.toContain(getAnnouncementKey(withoutId))
  })

  test('marks announcements read only as each scrolls into the visible viewport area', async () => {
    mockOverflowLayout()
    renderConnected([withId, withoutId, oldest])

    const dialog = await screen.findByRole('dialog', {
      name: /System Announcements/,
    })
    await waitFor(() => {
      expect(useNotificationStore.getState().readAnnouncementKeys).toContain(
        getAnnouncementKey(withId)
      )
    })
    expect(useNotificationStore.getState().readAnnouncementKeys).not.toContain(
      getAnnouncementKey(withoutId)
    )
    expect(useNotificationStore.getState().readAnnouncementKeys).not.toContain(
      getAnnouncementKey(oldest)
    )

    scrollDialogTo(dialog, 100)
    await waitFor(() => {
      expect(useNotificationStore.getState().readAnnouncementKeys).toContain(
        getAnnouncementKey(withoutId)
      )
    })
    expect(useNotificationStore.getState().readAnnouncementKeys).not.toContain(
      getAnnouncementKey(oldest)
    )

    scrollDialogTo(dialog, 200)
    await waitFor(() => {
      expect(useNotificationStore.getState().readAnnouncementKeys).toContain(
        getAnnouncementKey(oldest)
      )
    })
  })

  test('updates the dialog unread badge and notification unread count in real time as items are seen', async () => {
    mockOverflowLayout()
    renderConnected([withId, withoutId, oldest], undefined, <UnreadProbe />)

    const dialog = await screen.findByRole('dialog', {
      name: /System Announcements/,
    })
    await waitFor(() => {
      expect(screen.getByTestId('unread-probe')).toHaveTextContent('2')
    })
    expect(
      dialog.querySelector('[data-slot="announcement-unread-count"]')
    ).toHaveTextContent('2')

    scrollDialogTo(dialog, 100)
    await waitFor(() => {
      expect(screen.getByTestId('unread-probe')).toHaveTextContent('1')
    })
    expect(
      dialog.querySelector('[data-slot="announcement-unread-count"]')
    ).toHaveTextContent('1')

    scrollDialogTo(dialog, 200)
    await waitFor(() => {
      expect(screen.getByTestId('unread-probe')).toHaveTextContent('0')
    })
    expect(
      dialog.querySelector('[data-slot="announcement-unread-count"]')
    ).toBeNull()
  })

  test('editing an existing announcement with the same id yields a new key and re-opens', async () => {
    useNotificationStore.setState({
      readAnnouncementKeys: [getAnnouncementKey(withId)],
    })
    const { unmount } = renderConnected([withId])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    unmount()

    const editedSameId = {
      ...withId,
      content: 'Scheduled maintenance moved to Saturday',
    }
    expect(getAnnouncementKey(editedSameId)).not.toBe(
      getAnnouncementKey(withId)
    )
    expect(getAnnouncementKey(editedSameId)).toMatch(/^id:7:/)

    renderConnected([editedSameId])
    const dialog = await screen.findByRole('dialog', {
      name: /System Announcements/,
    })
    expect(dialog).toBeInTheDocument()
    expect(
      screen.getByText('Scheduled maintenance moved to Saturday')
    ).toBeVisible()
  })

  test('a content edit to an id-less announcement also yields a new key', () => {
    const edited = { ...withoutId, content: 'Edited content without an id' }
    expect(getAnnouncementKey(edited)).not.toBe(
      getAnnouncementKey(withoutId)
    )
  })

  test('filters out announcements scheduled in the future so they do not prompt early', () => {
    const futureAnnouncement = {
      id: 99,
      content: 'Scheduled for tomorrow',
      publishDate: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      type: 'ongoing',
    }
    renderConnected([futureAnnouncement])

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('waits for fresh status instead of prompting from stale localStorage placeholderData', async () => {
    window.localStorage.setItem(
      STATUS_STORAGE_KEY,
      JSON.stringify({
        announcements_enabled: true,
        announcements: [withId],
      })
    )

    let resolveStatus!: (value: Record<string, unknown>) => void
    vi.spyOn(api, 'getStatus').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveStatus = resolve as (value: Record<string, unknown>) => void
        }) as ReturnType<typeof api.getStatus>
    )

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    client.setQueryData(['notice'], { success: true, data: '' })

    render(
      <QueryClientProvider client={client}>
        <AnnouncementsDialog />
      </QueryClientProvider>
    )

    // Stale cached snapshot is exposed as placeholderData while in-flight; must not open.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await act(async () => {
      resolveStatus({
        announcements_enabled: true,
        announcements: [],
      })
    })

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('does not block auto-open while the separate notice endpoint is still pending', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    client.setQueryData(STATUS_QUERY_KEY, {
      announcements_enabled: true,
      announcements: [withId],
    })
    client.setQueryDefaults(['notice'], {
      queryFn: () => new Promise(() => undefined),
    })

    render(
      <QueryClientProvider client={client}>
        <AnnouncementsDialog />
      </QueryClientProvider>
    )

    expect(
      await screen.findByRole('dialog', { name: /System Announcements/ })
    ).toBeInTheDocument()
  })

  test('remounting while still open does not auto-open again in the same session, until sign-out clears the marker', async () => {
    mockOverflowLayout()
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const first = renderConnected([withId, withoutId], client)
    await screen.findByRole('dialog', { name: /System Announcements/ })
    await waitFor(() => {
      expect(useNotificationStore.getState().readAnnouncementKeys).toContain(
        getAnnouncementKey(withId)
      )
    })
    expect(useNotificationStore.getState().readAnnouncementKeys).not.toContain(
      getAnnouncementKey(withoutId)
    )
    first.unmount()

    const second = renderConnected([withId, withoutId], client)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    second.unmount()

    clearAuthenticatedClientState(client, false)
    renderConnected([withId, withoutId], client)
    expect(
      await screen.findByRole('dialog', { name: /System Announcements/ })
    ).toBeInTheDocument()
    expect(
      screen.getByText('New model released without an id')
    ).toBeVisible()
  })

  test('closing with residual unread does not immediately reopen in the same mount, but a fresh mount prompts again for the remainder', async () => {
    mockOverflowLayout()
    const user = userEvent.setup()
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const first = renderConnected([withId, withoutId], client)
    await screen.findByRole('dialog', { name: /System Announcements/ })
    await waitFor(() => {
      expect(useNotificationStore.getState().readAnnouncementKeys).toContain(
        getAnnouncementKey(withId)
      )
    })

    await user.click(screen.getByRole('button', { name: 'Got it' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(useNotificationStore.getState().readAnnouncementKeys).not.toContain(
      getAnnouncementKey(withoutId)
    )
    await act(async () => undefined)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    first.unmount()

    renderConnected([withId, withoutId], client)
    const dialog = await screen.findByRole('dialog', {
      name: /System Announcements/,
    })
    expect(dialog).toBeInTheDocument()
    expect(
      screen.getByText('New model released without an id')
    ).toBeVisible()
  })

  test("clicking Don't show again today stores today closure and marks only visible announcements read", async () => {
    mockOverflowLayout()
    const user = userEvent.setup()
    renderConnected()
    await screen.findByRole('dialog', { name: /System Announcements/ })
    await waitFor(() => {
      expect(useNotificationStore.getState().readAnnouncementKeys).toContain(
        getAnnouncementKey(withId)
      )
    })

    await user.click(
      screen.getByRole('button', { name: "Don't show again today" })
    )

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(useNotificationStore.getState().closedUntilDate).toBe(
      new Date().toDateString()
    )
    const keys = useNotificationStore.getState().readAnnouncementKeys
    expect(keys).toContain(getAnnouncementKey(withId))
    expect(keys).not.toContain(getAnnouncementKey(withoutId))
  })

  test('keeps the same unseen batch closed for today after remount, but a newly published announcement prompts again', async () => {
    mockOverflowLayout()
    const user = userEvent.setup()
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const first = renderConnected([withId, withoutId], client)
    await screen.findByRole('dialog', { name: /System Announcements/ })
    await waitFor(() => {
      expect(useNotificationStore.getState().readAnnouncementKeys).toContain(
        getAnnouncementKey(withId)
      )
    })
    await user.click(
      screen.getByRole('button', { name: "Don't show again today" })
    )
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    first.unmount()

    const sameBatch = renderConnected([withId, withoutId], client)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    sameBatch.unmount()

    const newer = {
      id: 10,
      content: 'Another announcement later today',
      publishDate: '2026-01-30T08:00:00.000Z',
      type: 'ongoing',
    }
    renderConnected([withId, withoutId, newer], client)
    expect(
      await screen.findByRole('dialog', { name: /System Announcements/ })
    ).toBeInTheDocument()
    expect(screen.getByText('Another announcement later today')).toBeVisible()
  })

  test("keeps the dismissed batch closed today, but editing an announcement prompts again", async () => {
    mockOverflowLayout()
    const user = userEvent.setup()
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const first = renderConnected([withId, withoutId], client)
    await screen.findByRole('dialog', { name: /System Announcements/ })
    await waitFor(() => {
      expect(useNotificationStore.getState().readAnnouncementKeys).toContain(
        getAnnouncementKey(withId)
      )
    })
    await user.click(
      screen.getByRole('button', { name: "Don't show again today" })
    )
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    first.unmount()

    const edited = {
      ...withoutId,
      content: 'New model released (updated notice)',
    }
    renderConnected([withId, edited], client)
    expect(
      await screen.findByRole('dialog', { name: /System Announcements/ })
    ).toBeInTheDocument()
    expect(
      screen.getByText('New model released (updated notice)')
    ).toBeVisible()
  })

  test('a closure dated another day does not block auto-open', async () => {
    useNotificationStore.setState({ closedUntilDate: 'Mon Jan 01 2024' })
    renderConnected()

    expect(
      await screen.findByRole('dialog', { name: /System Announcements/ })
    ).toBeInTheDocument()
  })

  test('does not open when announcements are disabled or all read', () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    client.setQueryData(STATUS_QUERY_KEY, {
      announcements_enabled: false,
      announcements: [withId],
    })
    client.setQueryData(['notice'], { success: true, data: '' })
    render(
      <QueryClientProvider client={client}>
        <AnnouncementsDialog />
      </QueryClientProvider>
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    cleanup()
    useNotificationStore.setState({
      readAnnouncementKeys: [getAnnouncementKey(withId)],
    })
    renderConnected([withId])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('keeps the snapshotted batch rendered while open even if external actions mark items read mid-read', async () => {
    mockOverflowLayout()
    renderConnected()
    const dialog = await screen.findByRole('dialog', {
      name: /System Announcements/,
    })
    expect(
      dialog.querySelectorAll('[data-slot="announcement-item"]')
    ).toHaveLength(2)

    act(() => {
      useNotificationStore.getState().markAnnouncementsRead([
        getAnnouncementKey(withId),
        getAnnouncementKey(withoutId),
      ])
    })

    expect(
      dialog.querySelectorAll('[data-slot="announcement-item"]')
    ).toHaveLength(2)
    expect(
      screen.queryByText('No unread announcements')
    ).not.toBeInTheDocument()
  })

  test('sorts unread announcements by publishDate descending (newest first) regardless of input order', async () => {
    const older = {
      id: 1,
      content: 'Older announcement',
      publishDate: '2026-01-20T08:00:00.000Z',
      type: 'default',
    }
    const newest = {
      id: 2,
      content: 'Newest announcement',
      publishDate: '2026-01-30T08:00:00.000Z',
      type: 'success',
    }
    const middle = {
      id: 3,
      content: 'Middle announcement',
      publishDate: '2026-01-25T08:00:00.000Z',
      type: 'warning',
    }
    expect(sortAnnouncementsByPublishDateDesc([older, newest, middle])).toEqual(
      [newest, middle, older]
    )

    renderConnected([older, newest, middle])
    const dialog = await screen.findByRole('dialog', {
      name: /System Announcements/,
    })
    const items = [
      ...dialog.querySelectorAll('[data-slot="announcement-item"]'),
    ]
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveTextContent('Newest announcement')
    expect(items[1]).toHaveTextContent('Middle announcement')
    expect(items[2]).toHaveTextContent('Older announcement')
  })

  test('caps persisted readAnnouncementKeys to a rolling window so localStorage cannot grow unbounded', () => {
    const batch = Array.from(
      { length: MAX_READ_ANNOUNCEMENT_KEYS + 25 },
      (_, index) => `id:${index + 1}:h`
    )
    useNotificationStore.getState().markAnnouncementsRead(batch)

    const stored = useNotificationStore.getState().readAnnouncementKeys
    expect(stored).toHaveLength(MAX_READ_ANNOUNCEMENT_KEYS)
    expect(stored[0]).toBe('id:26:h')
    expect(stored.at(-1)).toBe(`id:${MAX_READ_ANNOUNCEMENT_KEYS + 25}:h`)
  })
})

describe('AnnouncementsDialogContent states and layout', () => {
  test('shows a loading indicator while loading', () => {
    renderContent({ open: true, loading: true })
    expect(screen.getByText('Loading...')).toBeInTheDocument()
  })

  test('shows the empty announcements state when the list is empty', () => {
    renderContent({ open: true, announcements: [], unreadAnnouncements: [] })
    expect(screen.getByText('No system announcements')).toBeInTheDocument()
  })

  test('shows the no-unread state when all announcements are already read', () => {
    renderContent({
      open: true,
      announcements: [withId],
      unreadAnnouncements: [],
    })
    expect(screen.getByText('No unread announcements')).toBeInTheDocument()
  })

  test('renders semantic StatusBadge for non-default types without repeating the dialog title per row', () => {
    renderContent({
      open: true,
      announcements: [
        { id: 1, content: 'Ongoing migration', type: 'ongoing' },
        { id: 2, content: 'Incident alert', type: 'error' },
        { id: 3, content: 'Plain update', type: 'default' },
      ],
    })

    expect(screen.getByText('Ongoing')).toBeVisible()
    expect(screen.getByText('Error')).toBeVisible()
    expect(screen.queryByText('Default')).not.toBeInTheDocument()
    // "System Announcements" appears once in the dialog title, never repeated on each item.
    expect(screen.getAllByText('System Announcements')).toHaveLength(1)
  })

  test('uses auto-shrinking height with bounded outer max-height and scrollable body while keeping header and footer pinned', () => {
    const longAnnouncements = Array.from({ length: 12 }, (_, index) => ({
      id: index + 1,
      content: `Announcement ${index + 1} ${'long content '.repeat(30)}`,
      publishDate: '2026-01-29T08:00:00.000Z',
      type: 'default',
    }))
    renderContent({
      open: true,
      announcements: longAnnouncements,
      unreadAnnouncements: longAnnouncements,
    })
    const dialog = screen.getByRole('dialog', { name: /System Announcements/ })

    expect(dialog).toHaveClass(
      'max-h-[min(82dvh,38rem,var(--dialog-available-height))]',
      'overflow-hidden',
      'sm:max-w-xl',
      'max-sm:w-[calc(100vw-1.5rem)]',
      'max-sm:max-w-[calc(100vw-1.5rem)]',
      'dark:shadow-black/50'
    )
    expect(
      dialog.style.getPropertyValue('--dialog-content-height')
    ).toBe('auto')

    const scrollArea = dialog.querySelector(
      '.h-\\[var\\(--dialog-content-height\\)\\]'
    )
    expect(scrollArea).not.toBeNull()
    expect(scrollArea).toHaveClass(
      'min-h-0',
      'overflow-y-auto',
      'overscroll-contain'
    )

    const footer = dialog.querySelector('[data-slot="dialog-footer"]')
    expect(footer).not.toBeNull()
    expect(footer).toHaveClass('flex-shrink-0', 'bg-muted/30', 'border-t')

    const header = dialog.querySelector('[data-slot="dialog-header"]')
    expect(header).not.toBeNull()
    expect(header).toHaveClass('flex-shrink-0', 'border-b')
  })

  test('renders both actions with secondary outline and primary styles', () => {
    renderContent({
      open: true,
      announcements: [withId],
      unreadAnnouncements: [withId],
    })
    const dismiss = screen.getByRole('button', {
      name: "Don't show again today",
    })
    const confirm = screen.getByRole('button', { name: 'Got it' })
    expect(dismiss).toHaveClass('border-border')
    expect(dismiss).not.toHaveClass('bg-primary')
    expect(confirm).toHaveClass('bg-primary')
    expect(confirm).not.toHaveClass('border-border')
  })
})
