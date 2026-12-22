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
import { Building2, Plus } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { SectionPageLayout } from '@/components/layout'
import { Button } from '@/components/ui/button'

import { InvoiceApplyDialog } from './components/invoice-apply-dialog'
import { InvoiceTitlesDialog } from './components/invoice-titles-dialog'
import { InvoicesTable } from './components/invoices-table'

export function Invoices() {
  const { t } = useTranslation()
  const [titlesOpen, setTitlesOpen] = useState(false)
  const [applyOpen, setApplyOpen] = useState(false)

  return (
    <>
      <SectionPageLayout fixedContent>
        <SectionPageLayout.Title>{t('My Invoices')}</SectionPageLayout.Title>
        <SectionPageLayout.Actions>
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={() => setTitlesOpen(true)}
          >
            <Building2 data-icon='inline-start' />
            {t('Manage titles')}
          </Button>
          <Button
            type='button'
            size='sm'
            onClick={() => setApplyOpen(true)}
          >
            <Plus data-icon='inline-start' />
            {t('Apply for invoice')}
          </Button>
        </SectionPageLayout.Actions>
        <SectionPageLayout.Content>
          <InvoicesTable />
        </SectionPageLayout.Content>
      </SectionPageLayout>

      <InvoiceTitlesDialog open={titlesOpen} onOpenChange={setTitlesOpen} />
      <InvoiceApplyDialog
        open={applyOpen}
        onOpenChange={setApplyOpen}
        onManageTitles={() => setTitlesOpen(true)}
      />
    </>
  )
}
