import { isHttpUrl } from '@/lib/content-format'

/**
 * Parses the public `community_groups` block from `/api/status` into the two
 * top-navigation entries. Every branch is defensive: a missing or malformed
 * payload hides both entries rather than throwing or rendering a dead button.
 */

export type QQGroupEntry = {
  number: string
  shareUrl: string
}

export type WeChatGroupEntry = {
  qrCodeUrl: string
}

export type CommunityGroups = {
  qq: QQGroupEntry | null
  wechat: WeChatGroupEntry | null
}

const WECHAT_QR_CODE_URL_PREFIX = '/api/community_group/wechat_qrcode'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  return typeof value === 'string' ? value : ''
}

/**
 * The QR code URL is rendered as an `<img src>`; only accept the dedicated
 * endpoint path so a corrupted status payload can never inject another URL.
 */
export function isWeChatQRCodeUrl(value: string): boolean {
  return value === WECHAT_QR_CODE_URL_PREFIX
}

export function parseCommunityGroups(status: unknown): CommunityGroups {
  const empty: CommunityGroups = { qq: null, wechat: null }
  if (!isRecord(status)) return empty
  const raw = status.community_groups
  // `useStatus` may hand over the unwrapped data object or one that still
  // carries the API envelope; accept the first shape that has the block.
  let groups: Record<string, unknown> | null = null
  if (isRecord(raw)) {
    groups = raw
  } else if (isRecord(status.data) && isRecord(status.data.community_groups)) {
    groups = status.data.community_groups
  }
  if (!groups) return empty

  const qqNumber = readString(groups, 'qq_group_number').trim()
  const qqShareUrl = readString(groups, 'qq_group_share_url').trim()
  const qqEnabled = groups.qq_group_enabled === true
  const qq: QQGroupEntry | null =
    qqEnabled &&
    qqNumber !== '' &&
    isHttpUrl(qqShareUrl) &&
    new URL(qqShareUrl).hostname !== ''
      ? { number: qqNumber, shareUrl: qqShareUrl }
      : null

  const qrCodeUrl = readString(groups, 'wechat_group_qr_code_url').trim()
  const wechatEnabled = groups.wechat_group_enabled === true
  const qrConfigured = groups.wechat_group_qr_code_configured === true
  const wechat: WeChatGroupEntry | null =
    wechatEnabled && qrConfigured && isWeChatQRCodeUrl(qrCodeUrl)
      ? { qrCodeUrl }
      : null

  return { qq, wechat }
}
