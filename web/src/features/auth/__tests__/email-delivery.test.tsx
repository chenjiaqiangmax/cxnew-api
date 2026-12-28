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
// Robot-protection regression for the public email flows: the bot check must
// be required server-side, the submit button stays disabled until Cap reports
// a solve, and every submission needs a fresh one-time token. cap-widget is a
// browser custom element (its module only registers it), so the tests drive
// the widget by dispatching the same bubbling events the real widget emits.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

import { Toaster } from '@/components/ui/sonner'
import { api } from '@/lib/api'
import { STATUS_QUERY_KEY } from '@/lib/status-query'

import { ForgotPassword } from '../forgot-password'
import { SignUp } from '../sign-up'
import type { SystemStatus } from '../types'

vi.mock('cap-widget', () => ({}))

async function renderAuthPage(page: typeof SignUp, status: SystemStatus) {
  const client = new QueryClient()
  client.setQueryData(STATUS_QUERY_KEY, status)
  const router = createRouter({
    routeTree: createRootRoute({ component: page }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>
  )
  await screen.findByRole('heading', { level: 2 })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

it('hides registration and email delivery when registration is closed', async () => {
  await renderAuthPage(SignUp, {
    register_enabled: false,
    email_verification: true,
    github_oauth: true,
  })
  expect(screen.queryByRole('button', { name: 'Send code' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Create account' })).toBeNull()
  expect(screen.queryByRole('button', { name: /GitHub/ })).toBeNull()
  expect(screen.getByRole('link', { name: 'Sign in' })).toBeVisible()
})

it('keeps third-party registration available when password registration is closed', async () => {
  await renderAuthPage(SignUp, {
    register_enabled: true,
    password_register_enabled: false,
    email_verification: true,
    github_oauth: true,
  })
  expect(screen.queryByRole('button', { name: 'Send code' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Create account' })).toBeNull()
  expect(screen.getByRole('button', { name: /GitHub/ })).toBeEnabled()
})

it('allows registration without sending mail when email verification is off', async () => {
  await renderAuthPage(SignUp, { email_verification: false })
  expect(screen.queryByRole('button', { name: 'Send code' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled()
})

it('does not offer a reset email on a direct visit when password login is off', async () => {
  await renderAuthPage(ForgotPassword, { password_login_enabled: false })
  expect(screen.queryByRole('button', { name: 'Send reset email' })).toBeNull()
  expect(screen.getByRole('link', { name: 'Sign in' })).toBeVisible()
})

it('shows a conditional notice and cooldown for an accepted registration email request', async () => {
  const user = userEvent.setup()
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, message: '' },
  })
  await renderAuthPage(SignUp, { email_verification: true })
  await user.type(
    screen.getByRole('textbox', { name: /email/i }),
    'user@example.org'
  )
  await user.click(screen.getByRole('button', { name: 'Send code' }))
  expect(await screen.findByRole('button', { name: /Resend/ })).toBeDisabled()
  expect(
    await screen.findByText(/If this email is available for registration/)
  ).toBeVisible()
})

it('lets existing users request a reset when registration and Cap are off', async () => {
  const user = userEvent.setup()
  const get = vi
    .spyOn(api, 'get')
    .mockResolvedValue({ data: { success: true } })
  await renderAuthPage(ForgotPassword, {
    register_enabled: false,
    password_login_enabled: true,
    cap_check: false,
  })
  expect(screen.queryByRole('link', { name: 'Sign up' })).toBeNull()
  await user.type(
    screen.getByRole('textbox', { name: /email/i }),
    'user@example.org{Enter}'
  )
  expect(await screen.findByRole('button', { name: /Resend/ })).toBeDisabled()
  expect(await screen.findByText(/If this email is registered/)).toBeVisible()
  expect(get).toHaveBeenCalledExactlyOnceWith('/api/reset_password', {
    params: { email: 'user@example.org', turnstile: '' },
  })
})

it('blocks email and explains a missing endpoint when Cap is enabled', async () => {
  await renderAuthPage(ForgotPassword, {
    cap_check: true,
    cap_api_endpoint: '',
  })
  expect(
    screen.getByRole('button', { name: 'Send reset email' })
  ).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent(/Cap/)
})

it('enables the submit button once Cap reports a solve event', async () => {
  await renderAuthPage(ForgotPassword, {
    cap_check: true,
    cap_api_endpoint: 'https://cap.test/site-key/',
  })
  const send = screen.getByRole('button', { name: 'Send reset email' })
  expect(send).toBeDisabled()
  const widget = document.querySelector('cap-widget')
  expect(widget).not.toBeNull()
  expect(widget?.getAttribute('data-cap-api-endpoint')).toBe(
    'https://cap.test/site-key/'
  )
  act(() => {
    widget?.dispatchEvent(
      new CustomEvent('solve', { detail: { token: 'verified' } })
    )
  })
  expect(send).toBeEnabled()
})

it.each([
  { page: SignUp, name: 'Send code', path: '/api/verification' },
  {
    page: ForgotPassword,
    name: 'Send reset email',
    path: '/api/reset_password',
  },
])(
  'requires a fresh Cap token for $path after expiry or a failed request',
  async ({ page, name, path }) => {
    const user = userEvent.setup()
    const get = vi
      .spyOn(api, 'get')
      .mockResolvedValue({ data: { success: false } })
    await renderAuthPage(page, {
      email_verification: true,
      cap_check: true,
      cap_api_endpoint: 'https://cap.test/site-key/',
    })
    await user.type(
      screen.getByRole('textbox', { name: /email/i }),
      'user@example.org'
    )
    const send = screen.getByRole('button', { name })
    expect(send).toBeDisabled()
    const firstWidget = document.querySelector('cap-widget')
    act(() => {
      firstWidget?.dispatchEvent(
        new CustomEvent('solve', { detail: { token: 'expired' } })
      )
    })
    expect(send).toBeEnabled()
    act(() => {
      firstWidget?.dispatchEvent(new CustomEvent('reset', { detail: {} }))
    })
    expect(send).toBeDisabled()
    act(() => {
      firstWidget?.dispatchEvent(
        new CustomEvent('solve', { detail: { token: 'first' } })
      )
    })
    await user.click(send)
    await waitFor(() =>
      expect(get).toHaveBeenCalledWith(path, {
        params: { email: 'user@example.org', turnstile: 'first' },
      })
    )
    expect(await screen.findByRole('button', { name })).toBeDisabled()
    const nextWidget = document.querySelector('cap-widget')
    expect(nextWidget).not.toBe(firstWidget)
    act(() => {
      nextWidget?.dispatchEvent(
        new CustomEvent('solve', { detail: { token: 'second' } })
      )
    })
    await user.click(send)
    await waitFor(() =>
      expect(get).toHaveBeenLastCalledWith(path, {
        params: { email: 'user@example.org', turnstile: 'second' },
      })
    )
  }
)

