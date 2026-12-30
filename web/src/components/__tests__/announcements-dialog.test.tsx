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
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { getAnnouncementKey } from '@/lib/announcement-key'
import { STATUS_QUERY_KEY } from '@/lib/status-query'
import { useNotificationStore } from '@/stores/notification-store'

import {
  AnnouncementsDialog,
  AnnouncementsDialogContent,
} from '../announcements-dialog'

const withId = {
  id: 7,
  content: 'Scheduled maintenance on Friday',
  publishDate: '2026-12-29T08:00:00.000Z',
  type: 'warning',
  extra: 'Expect brief downtime',
}
const withoutId = {
  content: 'New model released without an id',
  publishDate: '2026-12-28T08:00:00.000Z',
  type: 'success',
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
  })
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

beforeEach(() => {
  window.localStorage.clear()
  window.sessionStorage.clear()
  resetNotificationStore()
})

afterEach(() => {
  cleanup()
  resetNotificationStore()
  window.localStorage.clear()
  window.sessionStorage.clear()
})

describe('AnnouncementsDialog auto-open', () => {
  test('opens automatically for unread announcements without marking them read yet', async () => {
    renderConnected()

    const dialog = await screen.findByRole('dialog', {
      name: 'System Announcements',
    })
    expect(dialog).toBeInTheDocument()
    expect(
      dialog.querySelectorAll('[data-slot="announcement-item"]')
    ).toHaveLength(2)
    expect(
      screen.getByText('Scheduled maintenance on Friday')
    ).toBeInTheDocument()
    expect(screen.getByText('New model released without an id')).toBeVisible()
    expect(screen.getByText('Expect brief downtime')).toBeVisible()
    expect(useNotificationStore.getState().readAnnouncementKeys).toEqual([])
  })

  test('clicking Got it marks all shown announcements read and closes', async () => {
    const user = userEvent.setup()
    renderConnected()
    await screen.findByRole('dialog', { name: 'System Announcements' })

    await user.click(screen.getByRole('button', { name: 'Got it' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    const keys = useNotificationStore.getState().readAnnouncementKeys
    expect(keys).toContain('id:7')
    expect(keys).toContain(getAnnouncementKey(withoutId))
    expect(keys.find((key) => key.startsWith('hash:'))).toBeDefined()
  })

  test('closing via the top-right close button also marks read', async () => {
    const user = userEvent.setup()
    renderConnected()
    const dialog = await screen.findByRole('dialog', {
      name: 'System Announcements',
    })
    const closeButton = dialog.querySelector(
      '[data-slot="dialog-close"]'
    ) as HTMLElement
    await user.click(closeButton)

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(useNotificationStore.getState().readAnnouncementKeys).toContain(
      'id:7'
    )
  })

  test('remounting while still open does not auto-open again in the same session', async () => {
    const { client, unmount } = renderConnected()
    await screen.findByRole('dialog', { name: 'System Announcements' })
    unmount()

    // Unread keys are still empty (nothing was closed), so only the session
    // signature prevents the second prompt.
    expect(useNotificationStore.getState().readAnnouncementKeys).toEqual([])
    renderConnected([withId, withoutId], client)

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('after closing, a fresh mount does not open again', async () => {
    const user = userEvent.setup()
    const { client, unmount } = renderConnected()
    await screen.findByRole('dialog', { name: 'System Announcements' })
    await user.click(screen.getByRole('button', { name: 'Got it' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    unmount()

    renderConnected([withId, withoutId], client)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('clicking Don\'t show again today stores today closure and marks read', async () => {
    const user = userEvent.setup()
    renderConnected()
    await screen.findByRole('dialog', { name: 'System Announcements' })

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
    expect(keys).toContain('id:7')
    expect(keys).toContain(getAnnouncementKey(withoutId))
  })

  test('stays closed for the rest of the day even when a new announcement arrives', async () => {
    const user = userEvent.setup()
    const { client, unmount } = renderConnected()
    await screen.findByRole('dialog', { name: 'System Announcements' })
    await user.click(
      screen.getByRole('button', { name: "Don't show again today" })
    )
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    unmount()

    const newer = {
      ...withoutId,
      content: 'Another announcement later today',
    }
    renderConnected([withId, withoutId, newer], client)

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('a closure dated another day does not block auto-open', async () => {
    useNotificationStore.setState({ closedUntilDate: 'Mon Jan 01 2024' })
    renderConnected()

    expect(
      await screen.findByRole('dialog', { name: 'System Announcements' })
    ).toBeInTheDocument()
  })

  test('does not open when announcements are disabled or all read', async () => {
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

  test('a content edit to an id-less announcement yields a new key and re-opens', () => {
    const edited = { ...withoutId, content: 'Edited content without an id' }
    expect(getAnnouncementKey(edited)).not.toBe(
      getAnnouncementKey(withoutId)
    )
    expect(getAnnouncementKey(withId)).toBe('id:7')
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

  test('scrolls long announcement content inside a fixed-height body with pinned header and footer', () => {
    const longAnnouncements = Array.from({ length: 12 }, (_, index) => ({
      id: index + 1,
      content: `Announcement ${index + 1} ${'long content '.repeat(30)}`,
      publishDate: '2026-12-29T08:00:00.000Z',
      type: 'default',
    }))
    renderContent({
      open: true,
      announcements: longAnnouncements,
      unreadAnnouncements: longAnnouncements,
    })
    const dialog = screen.getByRole('dialog', { name: 'System Announcements' })

    expect(dialog).toHaveClass(
      'max-h-[min(86dvh,var(--dialog-available-height))]',
      'overflow-hidden',
      'sm:max-w-xl',
      'max-sm:w-[calc(100vw-1.5rem)]',
      'max-sm:max-w-[calc(100vw-1.5rem)]',
      'dark:shadow-black/50'
    )
    expect(
      dialog.style.getPropertyValue('--dialog-content-height')
    ).toContain('min(56dvh, 460px)')

    const scrollArea = dialog.querySelector(
      '.h-\\[var\\(--dialog-content-height\\)\\]'
    )
    expect(scrollArea).not.toBeNull()
    expect(scrollArea).toHaveClass('overflow-y-auto', 'overscroll-contain')

    const footer = dialog.querySelector('[data-slot="dialog-footer"]')
    expect(footer).not.toBeNull()
    expect(footer).toHaveClass('flex-shrink-0')
    expect(footer).toHaveClass('bg-muted/30', 'border-t')

    const header = dialog.querySelector('[data-slot="dialog-header"]')
    expect(header).not.toBeNull()
    expect(header).toHaveClass('flex-shrink-0')
    expect(header).toHaveClass('border-b')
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
