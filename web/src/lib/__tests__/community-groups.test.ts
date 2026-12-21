import { describe, expect, test } from 'vitest'

import { parseCommunityGroups } from '../community-groups'

const fullPayload = {
  community_groups: {
    qq_group_enabled: true,
    qq_group_number: '123456789',
    qq_group_share_url: 'https://qm.qq.com/q/abc',
    wechat_group_enabled: true,
    wechat_group_qr_code_configured: true,
    wechat_group_qr_code_url: '/api/community_group/wechat_qrcode',
  },
}

describe('parseCommunityGroups', () => {
  test('enabled and configured entries are parsed', () => {
    expect(parseCommunityGroups(fullPayload)).toEqual({
      qq: { number: '123456789', shareUrl: 'https://qm.qq.com/q/abc' },
      wechat: { qrCodeUrl: '/api/community_group/wechat_qrcode' },
    })
  })

  test('accepts the block wrapped in the API envelope', () => {
    expect(parseCommunityGroups({ data: fullPayload })).toEqual(
      parseCommunityGroups(fullPayload)
    )
  })

  test.each([
    ['missing block', {}],
    ['null status', null],
    ['non-object status', 'boom'],
    ['non-object block', { community_groups: 'boom' }],
    ['array block', { community_groups: [] }],
  ])('malformed status (%s) hides both entries', (_label, status) => {
    expect(parseCommunityGroups(status)).toEqual({ qq: null, wechat: null })
  })

  test('disabled switch hides the entry even when configured', () => {
    const result = parseCommunityGroups({
      community_groups: {
        ...fullPayload.community_groups,
        qq_group_enabled: false,
        wechat_group_enabled: false,
      },
    })
    expect(result).toEqual({ qq: null, wechat: null })
  })

  test.each([
    ['empty number', { qq_group_number: '  ' }],
    ['empty url', { qq_group_share_url: '' }],
    ['invalid url', { qq_group_share_url: 'not-a-url' }],
    ['non-http url', { qq_group_share_url: 'javascript:alert(1)' }],
    ['non-string number', { qq_group_number: 123 }],
  ])('QQ entry hidden with %s', (_label, patch) => {
    const result = parseCommunityGroups({
      community_groups: { ...fullPayload.community_groups, ...patch },
    })
    expect(result.qq).toBeNull()
  })

  test.each([
    ['not configured', { wechat_group_qr_code_configured: false }],
    ['empty url', { wechat_group_qr_code_url: '' }],
    ['foreign url', { wechat_group_qr_code_url: 'https://evil.example/qr.png' }],
  ])('WeChat entry hidden with %s', (_label, patch) => {
    const result = parseCommunityGroups({
      community_groups: { ...fullPayload.community_groups, ...patch },
    })
    expect(result.wechat).toBeNull()
  })
})
