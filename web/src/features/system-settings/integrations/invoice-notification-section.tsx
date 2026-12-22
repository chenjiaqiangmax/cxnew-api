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
import { zodResolver } from '@hookform/resolvers/zod'
import { Send } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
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
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import { testInvoiceWebhook } from '@/features/invoices/api'
import {
  SettingsForm,
  SettingsFormGridItem,
} from '../components/settings-form-layout'
import { SettingsPageFormActions } from '../components/settings-page-context'
import { SettingsSection } from '../components/settings-section'
import { useResetForm } from '../hooks/use-reset-form'
import { useUpdateOption } from '../hooks/use-update-option'

const createSchema = (t: (key: string) => string) =>
  z.object({
    webhookUrl: z.string().refine((value) => {
      const trimmed = value.trim()
      if (!trimmed) return true
      return trimmed.startsWith('http://') || trimmed.startsWith('https://')
    }, t('WeCom webhook URL must be an absolute http:// or https:// URL')),
  })

type InvoiceFormValues = z.infer<ReturnType<typeof createSchema>>

type InvoiceNotificationSectionProps = {
  defaultValues: {
    'invoice_setting.wecom_webhook_url': string
  }
}

export function InvoiceNotificationSection(
  props: InvoiceNotificationSectionProps
) {
  const { t } = useTranslation()
  const updateOption = useUpdateOption()
  const [testing, setTesting] = useState(false)
  const schema = createSchema(t)
  const form = useForm<InvoiceFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      webhookUrl: props.defaultValues['invoice_setting.wecom_webhook_url'],
    },
  })

  useResetForm(form, {
    webhookUrl: props.defaultValues['invoice_setting.wecom_webhook_url'],
  })

  const onSubmit = async (values: InvoiceFormValues) => {
    await updateOption.mutateAsync({
      key: 'invoice_setting.wecom_webhook_url',
      value: values.webhookUrl.trim(),
    })
  }

  const handleTest = async () => {
    setTesting(true)
    try {
      const response = requireServerSuccess(await testInvoiceWebhook())
      if (response.success) {
        toast.success(t('Test message sent'))
      } else {
        handleServerError(response, t('Failed to send test message'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to send test message'))
    } finally {
      setTesting(false)
    }
  }

  return (
    <SettingsSection title={t('Invoice notification')}>
      <Form {...form}>
        <SettingsForm
          onSubmit={form.handleSubmit(onSubmit)}
          autoComplete='off'
        >
          <SettingsPageFormActions
            onSave={form.handleSubmit(onSubmit)}
            isSaving={updateOption.isPending}
            saveLabel='Save invoice notification settings'
          />
          <SettingsFormGridItem span='full'>
            <FormField
              control={form.control}
              name='webhookUrl'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('WeCom webhook URL')}</FormLabel>
                  <div className='flex flex-col gap-2 sm:flex-row'>
                    <FormControl>
                      <Input
                        type='url'
                        inputMode='url'
                        placeholder='https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...'
                        autoComplete='off'
                        {...field}
                        onChange={(event) =>
                          field.onChange(event.target.value)
                        }
                      />
                    </FormControl>
                    <Button
                      type='button'
                      variant='outline'
                      disabled={testing || updateOption.isPending}
                      onClick={handleTest}
                    >
                      <Send data-icon='inline-start' />
                      {testing ? t('Sending...') : t('Send test message')}
                    </Button>
                  </div>
                  <FormDescription>
                    {t(
                      'New invoice requests are pushed to this WeCom group bot as markdown. Leave empty to disable notifications.'
                    )}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </SettingsFormGridItem>
        </SettingsForm>
      </Form>
    </SettingsSection>
  )
}
