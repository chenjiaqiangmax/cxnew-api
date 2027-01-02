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
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'vitest'

import { useNotifications } from '@/hooks/use-notifications'
import { getAnnouncementKey } from '@/lib/announcement-key'
import { STATUS_QUERY_KEY } from '@/lib/status-query'
import { useNotificationStore } from '@/stores/notification-store'

import { NotificationPopover } from '../notification-popover'

const getAnimationsDescriptor = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'getAnimations'
)

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'getAnimations', {
    configurable: true,
    value: () => [],
  })
})

afterAll(() => {
  if (getAnimationsDescriptor) {
    Object.defineProperty(
      HTMLElement.prototype,
      'getAnimations',
      getAnimationsDescriptor
    )
    return
  }
  Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations')
})

function ConnectedNotificationBell() {
  const notifications = useNotifications()
  return (
    <NotificationPopover
      open={notifications.popoverOpen}
      onOpenChange={notifications.setPopoverOpen}
      unreadCount={notifications.unreadCount}
      unreadNoticeCount={notifications.unreadNoticeCount}
      unreadAnnouncementsCount={notifications.unreadAnnouncementsCount}
      unreadAnnouncementKeys={notifications.unreadAnnouncementKeys}
      activeTab={notifications.activeTab}
      onTabChange={notifications.setActiveTab}
      notice={notifications.notice}
      announcements={notifications.announcements}
      loading={notifications.loading}
      noticeLoading={notifications.noticeLoading}
      announcementsLoading={notifications.announcementsLoading}
    />
  )
}

const firstItem = {
  id: 11,
  content: 'Gateway cluster upgraded',
  publishDate: '2026-01-20T10:00:00.000Z',
  type: 'ongoing',
}
const secondItem = {
  id: 12,
  content: 'Legacy endpoint deprecation',
  publishDate: '2026-01-19T10:00:00.000Z',
  type: 'warning',
}

function renderBell(options: {
  notice?: string
  announcements?: Record<string, unknown>[]
}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  client.setQueryData(STATUS_QUERY_KEY, {
    announcements_enabled: true,
    announcements: options.announcements ?? [firstItem, secondItem],
  })
  client.setQueryData(['notice'], {
    success: true,
    data: options.notice ?? '',
  })

  return render(
    <QueryClientProvider client={client}>
      <ConnectedNotificationBell />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  window.localStorage.clear()
  useNotificationStore.setState({
    lastReadNotice: '',
    readAnnouncementKeys: [],
    closedUntilDate: null,
  })
})

afterEach(() => {
  cleanup()
  useNotificationStore.setState({
    lastReadNotice: '',
    readAnnouncementKeys: [],
    closedUntilDate: null,
  })
  window.localStorage.clear()
})

describe('NotificationPopover and useNotifications integration', () => {
  test('opens directly on the Timeline tab when only announcements are unread, clears the bell badge, and highlights newly read rows until closed', async () => {
    const user = userEvent.setup()
    useNotificationStore.setState({
      readAnnouncementKeys: [getAnnouncementKey(secondItem)],
    })
    renderBell({ notice: '' })

    const trigger = screen.getByRole('button', { name: 'Notifications' })
    expect(trigger).toHaveTextContent('1')

    await user.click(trigger)

    const timelineTab = await screen.findByRole('tab', { name: /Timeline/ })
    expect(timelineTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('Gateway cluster upgraded')).toBeVisible()
    expect(screen.getByText('Ongoing')).toBeVisible()
    expect(screen.getByText('Unread')).toBeVisible()

    // Opening the Timeline tab marks announcements read immediately so the bell badge clears.
    await waitFor(() => {
      expect(trigger).not.toHaveTextContent('1')
    })

    const rows = document.querySelectorAll(
      '[data-slot="timeline-announcement-item"]'
    )
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveAttribute('data-unread', 'true')
    expect(rows[1]).toHaveAttribute('data-unread', 'false')

    // Closing and reopening clears the transient unread highlight.
    await user.click(screen.getByRole('button', { name: 'Close' }))
    await user.click(trigger)

    await screen.findByText('Gateway cluster upgraded')
    expect(screen.queryByText('Unread')).not.toBeInTheDocument()
  })

  test('lands on Notice first when Notice is unread, while showing the remaining Timeline unread badge until switched', async () => {
    const user = userEvent.setup()
    renderBell({ notice: 'Important site-wide notice' })

    const trigger = screen.getByRole('button', { name: 'Notifications' })
    expect(trigger).toHaveTextContent('3')

    await user.click(trigger)

    const noticeTab = await screen.findByRole('tab', { name: /Notice/ })
    expect(noticeTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('Important site-wide notice')).toBeVisible()

    // Notice was marked read (3 -> 2), while Timeline still shows 2 unread.
    expect(trigger).toHaveTextContent('2')
    expect(
      document.querySelector('[data-slot="announcements-tab-unread-count"]')
    ).toHaveTextContent('2')

    await user.click(screen.getByRole('tab', { name: /Timeline/ }))

    await waitFor(() => {
      expect(trigger).not.toHaveTextContent('2')
    })
    expect(
      document.querySelector('[data-slot="announcements-tab-unread-count"]')
    ).toBeNull()
  })

  test('ignores future-scheduled announcements in bell unread count and timeline list', async () => {
    const user = userEvent.setup()
    const scheduled = {
      id: 88,
      content: 'Future maintenance window',
      publishDate: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
      type: 'warning',
    }
    renderBell({ notice: '', announcements: [firstItem, scheduled] })

    const trigger = screen.getByRole('button', { name: 'Notifications' })
    expect(trigger).toHaveTextContent('1')

    await user.click(trigger)
    await screen.findByText('Gateway cluster upgraded')
    expect(
      screen.queryByText('Future maintenance window')
    ).not.toBeInTheDocument()
  })
})
