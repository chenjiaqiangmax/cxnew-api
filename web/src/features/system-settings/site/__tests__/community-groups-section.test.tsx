import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { SettingsPageProvider } from '../../components/settings-page-context'
import {
  CommunityGroupsSection,
  type CommunityGroupsFormValues,
} from '../community-groups-section'

/**
 * Covers the admin form behind the top-navigation community entries: invalid
 * saves are blocked before any request, a valid save submits data fields
 * before the switches (the backend rejects enabling before prerequisites
 * exist), uploading and clearing the QR code behave, and the 7-day expiry
 * hint stays visible because admins rotate the WeChat QR code weekly.
 */

const emptyDefaults: CommunityGroupsFormValues = {
  community_group_setting: {
    qq_group_enabled: false,
    qq_group_number: '',
    qq_group_share_url: '',
    wechat_group_enabled: false,
    wechat_group_qr_code: '',
  },
}

function Fixture(props: { defaults?: CommunityGroupsFormValues }) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  return (
    <>
      <div ref={setContainer} />
      <SettingsPageProvider actionsContainer={container}>
        <CommunityGroupsSection
          defaultValues={props.defaults ?? emptyDefaults}
        />
      </SettingsPageProvider>
    </>
  )
}

function renderSection(defaults?: CommunityGroupsFormValues) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => <Fixture defaults={defaults} />,
    }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true } })
})

describe('CommunityGroupsSection', () => {
  test('enabling QQ without number or URL shows field errors and sends nothing', async () => {
    const user = userEvent.setup()
    renderSection()
    await screen.findByRole('textbox', { name: 'QQ group number' })
    await user.click(
      screen.getByRole('switch', { name: 'Show QQ group entry' })
    )
    await user.click(screen.getByRole('button', { name: 'Save Changes' }))
    expect(
      await screen.findByText('QQ group number is required')
    ).toBeInTheDocument()
    expect(
      screen.getByText('QQ group share URL is required')
    ).toBeInTheDocument()
    expect(api.put).not.toHaveBeenCalled()
  })

  test('enabling WeChat without a QR code shows a field error and sends nothing', async () => {
    const user = userEvent.setup()
    renderSection()
    await screen.findByRole('textbox', { name: 'QQ group number' })
    await user.click(
      screen.getByRole('switch', { name: 'Show WeChat group entry' })
    )
    await user.click(screen.getByRole('button', { name: 'Save Changes' }))
    expect(
      await screen.findByText('WeChat group QR code is required')
    ).toBeInTheDocument()
    expect(api.put).not.toHaveBeenCalled()
  })

  test('an invalid share URL is rejected before saving', async () => {
    const user = userEvent.setup()
    renderSection()
    await screen.findByRole('textbox', { name: 'QQ group number' })
    await user.type(screen.getByRole('textbox', { name: 'QQ group number' }), '123456789')
    await user.type(
      screen.getByRole('textbox', { name: 'QQ group share URL' }),
      'not-a-url'
    )
    await user.click(screen.getByRole('button', { name: 'Save Changes' }))
    expect(
      await screen.findByText(
        'QQ group share URL must be an absolute http:// or https:// URL'
      )
    ).toBeInTheDocument()
    expect(api.put).not.toHaveBeenCalled()
  })

  test('a valid save submits data fields before the enabled switches', async () => {
    const user = userEvent.setup()
    const order: string[] = []
    vi.spyOn(api, 'put').mockImplementation(async (_url, body) => {
      order.push((body as { key: string }).key)
      return { data: { success: true } }
    })
    renderSection()

    await screen.findByRole('textbox', { name: 'QQ group number' })
    await user.type(
      screen.getByRole('textbox', { name: 'QQ group number' }),
      '123456789'
    )
    await user.type(
      screen.getByRole('textbox', { name: 'QQ group share URL' }),
      'https://qm.qq.com/q/abc'
    )
    await user.click(
      screen.getByRole('switch', { name: 'Show QQ group entry' })
    )
    await user.click(screen.getByRole('button', { name: 'Save Changes' }))

    await waitFor(() => expect(order).toHaveLength(3))
    expect(order).toEqual([
      'community_group_setting.qq_group_number',
      'community_group_setting.qq_group_share_url',
      'community_group_setting.qq_group_enabled',
    ])
  })

  test('uploading a QR code previews it, and clearing empties the value', async () => {
    const user = userEvent.setup()
    renderSection({
      community_group_setting: {
        ...emptyDefaults.community_group_setting,
        qq_group_number: '123456789',
        qq_group_share_url: 'https://qm.qq.com/q/abc',
      },
    })

    expect(await screen.findByText('No QR code uploaded')).toBeInTheDocument()
    const fileInput = document.querySelector<HTMLInputElement>(
      'input[type="file"]'
    )
    expect(fileInput).not.toBeNull()
    const file = new File(['qr'], 'qr.png', { type: 'image/png' })
    fireEvent.change(fileInput as HTMLInputElement, {
      target: { files: [file] },
    })

    const preview = await screen.findByAltText('WeChat group QR code')
    expect(preview.getAttribute('src')).toMatch(/^data:image\/png;base64,/)
    expect(
      screen.getByRole('button', { name: 'Replace QR code' })
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.queryByAltText('WeChat group QR code')).toBeNull()
    expect(screen.getByText('No QR code uploaded')).toBeInTheDocument()
  })

  test('shows the 7-day QR expiry hint', async () => {
    renderSection()
    expect(
      await screen.findByText(
        'WeChat group QR codes expire after 7 days. Re-upload a new QR code when it expires.'
      )
    ).toBeInTheDocument()
  })
})
