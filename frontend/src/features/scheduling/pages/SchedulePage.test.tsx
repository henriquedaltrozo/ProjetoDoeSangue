import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useEligibilityCheck } from '@/features/eligibility'
import * as schedulingApi from '@/features/scheduling/api/scheduling.api'
import { addDaysISO, businessDate } from '@/shared/lib/format'
import { useAuthStore } from '@/shared/session/auth.store'
import type { CollectionUnitDto } from '@/shared/types'
import { SchedulePage } from './SchedulePage'

vi.mock('@/features/scheduling/api/scheduling.api')
vi.mock('@/features/campaigns', () => ({ useCampaigns: () => ({ data: [], isSuccess: true }) }))
vi.mock('@/features/eligibility', () => ({
  EligibilityStatusCard: ({ donationDate }: { donationDate?: string }) => (
    <p>{donationDate ? 'situação na data' : 'situação hoje'}</p>
  ),
  useEligibilityCheck: vi.fn(),
}))

type Check = ReturnType<typeof useEligibilityCheck>
const unfit = { data: { result: 'TEMPORARY_UNFIT', nextEligibilityDate: null }, isLoading: false } as unknown as Check
const unfitUntil = {
  data: { result: 'TEMPORARY_UNFIT', nextEligibilityDate: addDaysISO(businessDate(), 20) },
  isLoading: false,
} as unknown as Check
const eligible = { data: { result: 'ELIGIBLE', nextEligibilityDate: null }, isLoading: false } as unknown as Check
const loading = { data: undefined, isLoading: true } as unknown as Check

async function renderPage(today: Check, onDate: Check) {
  vi.mocked(useEligibilityCheck).mockImplementation((_donorId, date) => (date ? onDate : today))
  vi.mocked(schedulingApi.listUnits).mockResolvedValue([
    { id: 'unit-1', name: 'Central', city: 'Ijuí', uf: 'RS', active: true, operatingHours: null } as CollectionUnitDto,
  ])
  vi.mocked(schedulingApi.myAppointments).mockResolvedValue([])
  vi.mocked(schedulingApi.checkAvailability).mockResolvedValue({ times: [] } as never)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <SchedulePage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByRole('option', { name: /Central/ })
  await userEvent.selectOptions(screen.getByLabelText('Unidade de coleta'), 'unit-1')
  return screen.getByRole('button', { name: 'Confirmar agendamento' })
}

describe('SchedulePage: elegibilidade na data escolhida', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: { donorId: 'donor-1' } as never })
  })

  it('inapto hoje e sem prazo, mas apto na data: permite agendar', async () => {
    expect(await renderPage(unfit, eligible)).toBeEnabled()
  })

  it('inapto na data escolhida: não permite', async () => {
    expect(await renderPage(eligible, unfit)).toBeDisabled()
  })

  it.each([
    ['apto hoje e na data', eligible, eligible, false],
    ['em intervalo, com a data já liberada: hoje mostra o motivo e a partir de quando', unfitUntil, eligible, false],
    ['inapto hoje e na data, sem prazo', unfit, unfit, false],
    ['apto hoje, mas não na data', eligible, unfit, true],
    ['em intervalo, e inapto na data por outro motivo', unfitUntil, unfit, true],
    ['inapto hoje sem prazo, mas apto na data', unfit, eligible, true],
  ])('%s: a situação de hoje sempre aparece', async (_case, today, onDate, showsDate) => {
    await renderPage(today, onDate)
    expect(screen.getByText('situação hoje')).toBeInTheDocument()
    expect(screen.queryByText('situação na data') !== null).toBe(showsDate)
  })

  it('espera a avaliação da data antes de permitir', async () => {
    expect(await renderPage(eligible, loading)).toBeDisabled()
  })
})
