import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SiQq } from 'react-icons/si'

import { IconWeChat } from '@/assets/brand-icons'
import { Dialog } from '@/components/dialog'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useStatus } from '@/hooks/use-status'
import { parseCommunityGroups } from '@/lib/community-groups'
import { cn } from '@/lib/utils'

type CommunityGroupEntriesProps = {
  /** Extra class names for the entry group wrapper (e.g. responsive visibility). */
  className?: string
}

/**
 * QQ group and WeChat group entries for the top navigation.
 *
 * Each entry is one group: the platform icon followed by its label (the QQ
 * group number, or the WeChat group QR code label). The two platforms join
 * differently, so their interactions differ on purpose: QQ is a real link to
 * the configured share URL (hovering shows the full group number label), while
 * WeChat only has a phone-scannable QR code, so clicking opens a dialog with
 * the uploaded image. Each entry renders nothing unless it is enabled and
 * fully configured, so no dead button ever appears.
 */
export function CommunityGroupEntries(props: CommunityGroupEntriesProps = {}) {
  const { t } = useTranslation()
  const { status } = useStatus()
  const [wechatOpen, setWechatOpen] = useState(false)
  const groups = useMemo(() => parseCommunityGroups(status), [status])

  if (!groups.qq && !groups.wechat) return null

  return (
    <>
      <div className={cn('flex items-center gap-1.5', props.className)}>
        {groups.qq && (
          <TooltipProvider delay={200}>
            <Tooltip>
              <TooltipTrigger
                render={
                  <a
                    href={groups.qq.shareUrl}
                    target='_blank'
                    rel='noopener noreferrer'
                    aria-label={t('QQ group: {{number}}', {
                      number: groups.qq.number,
                    })}
                    className={buttonVariants({
                      variant: 'ghost',
                      className:
                        'text-muted-foreground hover:text-foreground h-8 min-w-0 gap-1.5 px-1.5 text-sm font-normal xl:px-2',
                    })}
                  />
                }
              >
                <SiQq className='size-4 shrink-0' aria-hidden='true' />
                <span className='hidden max-w-[7rem] truncate lg:inline'>
                  {t('QQ group')}
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {t('QQ group: {{number}}', { number: groups.qq.number })}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}
        {groups.wechat && (
          <Button
            type='button'
            variant='ghost'
            aria-label={t('WeChat group QR code')}
            className='text-muted-foreground hover:text-foreground h-8 min-w-0 gap-1.5 px-1.5 text-sm font-normal xl:px-2'
            onClick={() => setWechatOpen(true)}
          >
            <IconWeChat className='size-4 shrink-0' aria-hidden='true' />
            <span className='hidden max-w-[7.5rem] truncate lg:inline xl:hidden'>
              {t('WeChat group')}
            </span>
            <span className='hidden max-w-[7.5rem] truncate xl:inline'>
              {t('WeChat group QR code')}
            </span>
          </Button>
        )}
      </div>
      {groups.wechat && (
        <Dialog
          open={wechatOpen}
          onOpenChange={setWechatOpen}
          title={t('WeChat group')}
          description={t('Scan the QR code to join the WeChat group')}
          contentClassName='sm:max-w-sm'
          contentHeight='auto'
        >
          <img
            src={groups.wechat.qrCodeUrl}
            alt={t('WeChat group QR code')}
            className='mx-auto size-60 rounded-lg border object-contain'
          />
        </Dialog>
      )}
    </>
  )
}
