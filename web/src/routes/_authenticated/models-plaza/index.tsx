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
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useCallback } from 'react'
import z from 'zod'

import { ModelsPlaza } from '@/features/models-plaza'

const modelsPlazaSearchSchema = z.object({
  v: z.string().optional(),
  g: z.string().optional(),
})

export const Route = createFileRoute('/_authenticated/models-plaza/')({
  component: RouteComponent,
  validateSearch: modelsPlazaSearchSchema,
})

function RouteComponent() {
  const search = Route.useSearch()
  const navigate = useNavigate()

  const handleSelectionChange = useCallback(
    (vendor: string, group: string) => {
      void navigate({
        to: '/models-plaza',
        search: (prev) => ({ ...prev, v: vendor, g: group }),
        replace: true,
      })
    },
    [navigate]
  )

  return (
    <ModelsPlaza
      initialVendor={search.v}
      initialGroup={search.g}
      onSelectionChange={handleSelectionChange}
    />
  )
}
