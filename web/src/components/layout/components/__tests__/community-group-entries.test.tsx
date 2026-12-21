import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { STATUS_QUERY_KEY } from '@/lib/status-query'

import { CommunityGroupEntries } from '../community-group-entries'

/**
 * Guards the top-navigation QQ and WeChat entries: QQ must stay a real link
 * that opens the configured share URL in a new tab with the group number on
 * hover, WeChat must only open the QR code dialog on click, and neither entry
 * may render when it is disabled or under-configured.
 */

const fullGroups = {
  qq_group_enabled: true,
  qq_group_number: '123456789',
  qq_group_share_url: 'https://qm.qq.com/q/abc',
  wechat_group_enabled: true,
  wechat_group_qr_code_configured: true,
  wechat_group_qr_code_url: '/api/community_group/wechat_qrcode',
}

function renderEntries(communityGroups?: Record<string, unknown>) {
  const queryClient = new QueryClient()
  queryClient.setQueryData(
    STATUS_QUERY_KEY,
    communityGroups ? { community_groups: communityGroups } : {}
  )
  return render(
    <QueryClientProvider client={queryClient}>
      <CommunityGroupEntries />
    </QueryClientProvider>
  )
}

describe('CommunityGroupEntries', () => {
  test('renders QQ entry as one group with icon and label, number stays in its name', () => {
    renderEntries(fullGroups)
    const link = screen.getByRole('link', { name: 'QQ group: 123456789' })
    expect(link).toHaveTextContent('QQ group')
    expect(link).not.toHaveTextContent('123456789')
    expect(link.querySelector('svg')).not.toBeNull()
    expect(link).toHaveAttribute('href', 'https://qm.qq.com/q/abc')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link.getAttribute('rel')?.split(' ')).toEqual(
      expect.arrayContaining(['noopener', 'noreferrer'])
    )
  })

  test('renders WeChat entry as one group with icon and QR code label', () => {
    renderEntries(fullGroups)
    const button = screen.getByRole('button', {
      name: 'WeChat group QR code',
    })
    expect(button).toHaveTextContent('WeChat group QR code')
    expect(button.querySelector('svg')).not.toBeNull()
  })

  test('keeps both entries aligned in one shared group container', () => {
    renderEntries(fullGroups)
    const link = screen.getByRole('link', { name: 'QQ group: 123456789' })
    const button = screen.getByRole('button', {
      name: 'WeChat group QR code',
    })
    const group = link.parentElement
    expect(group).toBe(button.parentElement)
    expect(group).toHaveClass('items-center')
  })

  test('hovering the QQ icon shows the group number tooltip', async () => {
    const user = userEvent.setup()
    renderEntries(fullGroups)
    const link = screen.getByRole('link', { name: 'QQ group: 123456789' })
    await user.hover(link)
    const tooltip = await waitFor(() => {
      const content = document.querySelector('[data-slot="tooltip-content"]')
      expect(content).not.toBeNull()
      return content
    })
    expect(tooltip).toHaveTextContent('QQ group: 123456789')
  })

  test('clicking the WeChat entry opens a dialog with the QR code image', async () => {
    const user = userEvent.setup()
    renderEntries(fullGroups)
    expect(screen.queryByAltText('WeChat group QR code')).toBeNull()
    await user.click(
      screen.getByRole('button', { name: 'WeChat group QR code' })
    )
    const image = await screen.findByAltText('WeChat group QR code')
    expect(image).toHaveAttribute('src', '/api/community_group/wechat_qrcode')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  test('clicking the QQ link does not open the QR dialog', () => {
    renderEntries(fullGroups)
    const link = screen.getByRole('link', { name: 'QQ group: 123456789' })
    // The link opens a real navigation in a new tab; in jsdom only the dialog
    // behaviour is observable, and the QR dialog must stay closed.
    link.addEventListener('click', (event) => event.preventDefault(), {
      once: true,
    })
    link.click()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('renders nothing when neither entry is enabled', () => {
    const { container } = renderEntries({
      ...fullGroups,
      qq_group_enabled: false,
      wechat_group_enabled: false,
    })
    expect(container).toBeEmptyDOMElement()
  })

  test('renders nothing when the status payload is missing', () => {
    const { container } = renderEntries()
    expect(container).toBeEmptyDOMElement()
  })

  test('renders only the WeChat entry when the QQ URL is invalid', () => {
    renderEntries({ ...fullGroups, qq_group_share_url: 'not-a-url' })
    expect(screen.queryByRole('link')).toBeNull()
    expect(
      screen.getByRole('button', { name: 'WeChat group QR code' })
    ).toBeInTheDocument()
  })
})
