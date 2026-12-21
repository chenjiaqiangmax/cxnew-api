import { zodResolver } from '@hookform/resolvers/zod'
import { ImagePlus, Trash2 } from 'lucide-react'
import { useMemo, useRef, type ChangeEvent } from 'react'
import type { Resolver } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import * as z from 'zod'

import { Button } from '@/components/ui/button'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { isHttpUrl } from '@/lib/content-format'

import { FormDirtyIndicator } from '../components/form-dirty-indicator'
import { FormNavigationGuard } from '../components/form-navigation-guard'
import {
  SettingsForm,
  SettingsFormGrid,
  SettingsFormGridItem,
  SettingsSwitchContent,
  SettingsSwitchItem,
} from '../components/settings-form-layout'
import { SettingsPageFormActions } from '../components/settings-page-context'
import { SettingsSection } from '../components/settings-section'
import { useSettingsForm } from '../hooks/use-settings-form'
import { useUpdateOption } from '../hooks/use-update-option'

// Matches the backend's ValidateCommunityGroupOption limit (32 runes): QQ
// group numbers are short numeric IDs, and capping the input keeps the hover
// tooltip and aria-label readable.
const QQ_NUMBER_MAX_LENGTH = 32
const QR_CODE_MAX_BYTES = 1 << 20
const QR_CODE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif'
const QR_CODE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
])

export type CommunityGroupsFormValues = {
  community_group_setting: {
    qq_group_enabled: boolean
    qq_group_number: string
    qq_group_share_url: string
    wechat_group_enabled: boolean
    wechat_group_qr_code: string
  }
}

type CommunityGroupsSectionProps = {
  defaultValues: CommunityGroupsFormValues
}

function normalizedDefaults(
  values: CommunityGroupsFormValues
): CommunityGroupsFormValues {
  const group = values.community_group_setting
  return {
    community_group_setting: {
      qq_group_enabled: Boolean(group?.qq_group_enabled),
      qq_group_number: typeof group?.qq_group_number === 'string' ? group.qq_group_number : '',
      qq_group_share_url:
        typeof group?.qq_group_share_url === 'string' ? group.qq_group_share_url : '',
      wechat_group_enabled: Boolean(group?.wechat_group_enabled),
      wechat_group_qr_code:
        typeof group?.wechat_group_qr_code === 'string' ? group.wechat_group_qr_code : '',
    },
  }
}

/**
 * Admin section for the QQ group and WeChat group entries in the top
 * navigation. The two entries are configured independently because QQ joins
 * via a share URL while WeChat only joins by scanning an uploaded QR code.
 */
export function CommunityGroupsSection(props: CommunityGroupsSectionProps) {
  const { t } = useTranslation()
  const updateOption = useUpdateOption()
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const schema = useMemo(
    () =>
      z
        .object({
          community_group_setting: z.object({
            qq_group_enabled: z.boolean(),
            qq_group_number: z.string(),
            qq_group_share_url: z.string(),
            wechat_group_enabled: z.boolean(),
            wechat_group_qr_code: z.string(),
          }),
        })
        .superRefine((data, ctx) => {
          const group = data.community_group_setting
          const number = group.qq_group_number.trim()
          const shareUrl = group.qq_group_share_url.trim()

          if (number.length > QQ_NUMBER_MAX_LENGTH) {
            ctx.addIssue({
              code: 'custom',
              path: ['community_group_setting', 'qq_group_number'],
              message: t('QQ group number must be at most 32 characters'),
            })
          } else if (group.qq_group_enabled && number === '') {
            ctx.addIssue({
              code: 'custom',
              path: ['community_group_setting', 'qq_group_number'],
              message: t('QQ group number is required'),
            })
          }

          if (shareUrl !== '' && !isHttpUrl(shareUrl)) {
            ctx.addIssue({
              code: 'custom',
              path: ['community_group_setting', 'qq_group_share_url'],
              message: t(
                'QQ group share URL must be an absolute http:// or https:// URL'
              ),
            })
          } else if (group.qq_group_enabled && shareUrl === '') {
            ctx.addIssue({
              code: 'custom',
              path: ['community_group_setting', 'qq_group_share_url'],
              message: t('QQ group share URL is required'),
            })
          }

          if (group.wechat_group_enabled && group.wechat_group_qr_code === '') {
            ctx.addIssue({
              code: 'custom',
              path: ['community_group_setting', 'wechat_group_qr_code'],
              message: t('WeChat group QR code is required'),
            })
          }
        }),
    [t]
  )

  const defaults = useMemo(
    () => normalizedDefaults(props.defaultValues),
    [props.defaultValues]
  )

  const { form, handleSubmit, handleReset, isDirty, isSubmitting } =
    useSettingsForm<CommunityGroupsFormValues>({
      resolver: zodResolver(schema) as Resolver<
        CommunityGroupsFormValues,
        unknown,
        CommunityGroupsFormValues
      >,
      defaultValues: defaults,
      onSubmit: async (_data, changedFields) => {
        // The backend rejects enabling before the prerequisites exist, so
        // submit data fields first and the switches last in the same save.
        const ordered = Object.entries(changedFields).sort(([a], [b]) => {
          const aSwitch = a.endsWith('_enabled') ? 1 : 0
          const bSwitch = b.endsWith('_enabled') ? 1 : 0
          return aSwitch - bSwitch
        })
        for (const [key, value] of ordered) {
          await updateOption.mutateAsync({
            key,
            value: value as string | boolean,
          })
        }
      },
    })

  const handleQRCodeFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    if (!QR_CODE_MIME_TYPES.has(file.type)) {
      toast.error(
        t(
          'WeChat group QR code must be a valid image (PNG, JPEG, WebP, or GIF) up to 1 MB'
        )
      )
      return
    }
    if (file.size > QR_CODE_MAX_BYTES) {
      toast.error(t('The image must be 1 MB or smaller'))
      return
    }

    const reader = new FileReader()
    reader.addEventListener('load', () => {
      form.setValue(
        'community_group_setting.wechat_group_qr_code',
        typeof reader.result === 'string' ? reader.result : '',
        { shouldDirty: true, shouldValidate: true }
      )
    })
    reader.readAsDataURL(file)
  }

  return (
    <SettingsSection title={t('QQ & WeChat groups')}>
      <FormNavigationGuard when={isDirty} />

      <Form {...form}>
        <SettingsForm onSubmit={handleSubmit}>
          <SettingsPageFormActions
            onSave={handleSubmit}
            onReset={handleReset}
            isSaving={isSubmitting || updateOption.isPending}
            isResetDisabled={!isDirty}
          />
          <FormDirtyIndicator isDirty={isDirty} />
          <SettingsFormGrid>
            <SettingsFormGridItem span='full'>
              <div className='space-y-4'>
                <div className='space-y-1'>
                  <h3 className='text-sm font-semibold'>{t('QQ group')}</h3>
                  <p className='text-muted-foreground text-xs'>
                    {t(
                      'Shown as an icon in the top navigation. Hovering shows the group number; clicking opens the share URL in a new tab.'
                    )}
                  </p>
                </div>
                <FormField
                  control={form.control}
                  name='community_group_setting.qq_group_enabled'
                  render={({ field }) => (
                    <SettingsSwitchItem>
                      <SettingsSwitchContent>
                        <FormLabel>{t('Show QQ group entry')}</FormLabel>
                        <FormDescription>
                          {t(
                            'Displayed only when the QQ group number and share URL are configured.'
                          )}
                        </FormDescription>
                      </SettingsSwitchContent>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={field.onChange}
                        />
                      </FormControl>
                      <FormMessage />
                    </SettingsSwitchItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name='community_group_setting.qq_group_number'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('QQ group number')}</FormLabel>
                      <FormControl>
                        <Input
                          placeholder='123456789'
                          inputMode='numeric'
                          {...field}
                        />
                      </FormControl>
                      <FormDescription>
                        {t('QQ group number shown when hovering the QQ group icon.')}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name='community_group_setting.qq_group_share_url'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('QQ group share URL')}</FormLabel>
                      <FormControl>
                        <Input placeholder='https://qm.qq.com/q/...' {...field} />
                      </FormControl>
                      <FormDescription>
                        {t('Opens in a new tab when the QQ group icon is clicked.')}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </SettingsFormGridItem>

            <SettingsFormGridItem span='full'>
              <div className='space-y-4'>
                <div className='space-y-1'>
                  <h3 className='text-sm font-semibold'>{t('WeChat group')}</h3>
                  <p className='text-muted-foreground text-xs'>
                    {t(
                      'Shown as an icon in the top navigation. Clicking opens the uploaded QR code for scanning in WeChat.'
                    )}
                  </p>
                </div>
                <FormField
                  control={form.control}
                  name='community_group_setting.wechat_group_enabled'
                  render={({ field }) => (
                    <SettingsSwitchItem>
                      <SettingsSwitchContent>
                        <FormLabel>{t('Show WeChat group entry')}</FormLabel>
                        <FormDescription>
                          {t('Displayed only when a WeChat group QR code is uploaded.')}
                        </FormDescription>
                      </SettingsSwitchContent>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={field.onChange}
                        />
                      </FormControl>
                      <FormMessage />
                    </SettingsSwitchItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name='community_group_setting.wechat_group_qr_code'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('WeChat group QR code')}</FormLabel>
                      <div className='flex flex-wrap items-start gap-4'>
                        {field.value ? (
                          <img
                            src={field.value}
                            alt={t('WeChat group QR code')}
                            className='size-32 rounded-lg border object-contain'
                          />
                        ) : (
                          <div className='bg-muted/40 text-muted-foreground flex size-32 items-center justify-center rounded-lg border border-dashed text-xs'>
                            {t('No QR code uploaded')}
                          </div>
                        )}
                        <div className='flex flex-col gap-2'>
                          <input
                            ref={fileInputRef}
                            type='file'
                            accept={QR_CODE_ACCEPT}
                            className='hidden'
                            onChange={handleQRCodeFileChange}
                          />
                          <Button
                            type='button'
                            variant='outline'
                            size='sm'
                            onClick={() => fileInputRef.current?.click()}
                          >
                            <ImagePlus data-icon='inline-start' />
                            {field.value
                              ? t('Replace QR code')
                              : t('Upload QR code')}
                          </Button>
                          {field.value ? (
                            <Button
                              type='button'
                              variant='ghost'
                              size='sm'
                              onClick={() =>
                                form.setValue(
                                  'community_group_setting.wechat_group_qr_code',
                                  '',
                                  { shouldDirty: true, shouldValidate: true }
                                )
                              }
                            >
                              <Trash2 data-icon='inline-start' />
                              {t('Clear')}
                            </Button>
                          ) : null}
                          <p className='text-muted-foreground text-xs'>
                            {t('PNG, JPEG, WebP, or GIF, up to 1 MB.')}
                          </p>
                        </div>
                      </div>
                      <FormDescription>
                        {t(
                          'WeChat group QR codes expire after 7 days. Re-upload a new QR code when it expires.'
                        )}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </SettingsFormGridItem>
          </SettingsFormGrid>
        </SettingsForm>
      </Form>
    </SettingsSection>
  )
}
