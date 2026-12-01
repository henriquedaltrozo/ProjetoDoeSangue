import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as schedulingApi from '@/features/scheduling/api/scheduling.api'
import type { AdminAppointmentDto } from '@/shared/types'
import { AdminAppointmentsPage } from './AdminAppointmentsPage'

vi.mock('@/features/scheduling/api/scheduling.api')
vi.mock('@/features/eligibility', () => ({ useDonorNames: () => new Map() }))
vi.mock('@/features/auth', () => ({ useAdmins: () => ({ data: [{ id: 'admin-1', name: 'Ana Admin' }] }) }))

const now = new Date().toISOString()
const adult: AdminAppointmentDto = {
  id: 'appointment-1',
  donorId: 'donor-1',
  collectionUnitId: 'unit-1',
  campaignId: null,
  dateTime: now,
  status: 'CONFIRMED',
  assessmentEligibilityId: 'assessment-1',
  eligibilityNotices: [],
  cancellationReason: null,
  confirmedAt: now,
  checkinAt: null,
  guardianConsentCheckedAt: null,
  guardianConsentCheckedBy: null,
  completedAt: null,
  createdAt: now,
  updatedAt: now,
}
const minor: AdminAppointmentDto = { ...adult, eligibilityNotices: ['BRING_GUARDIAN_CONSENT'] }

function renderPage(appointment: AdminAppointmentDto) {
  vi.mocked(schedulingApi.listAppointments).mockResolvedValue([appointment])
  vi.mocked(schedulingApi.listAllUnits).mockResolvedValue([])
  vi.mocked(schedulingApi.checkin).mockResolvedValue(appointment)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AdminAppointmentsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AdminAppointmentsPage: check-in', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('maior de idade: faz o check-in direto', async () => {
    renderPage(adult)
    await userEvent.click(await screen.findByRole('button', { name: 'Check-in' }))
    expect(vi.mocked(schedulingApi.checkin).mock.calls[0][0]).toEqual({
      id: 'appointment-1',
      guardianConsentChecked: false,
    })
  })

  it('menor de 18: só envia o check-in depois de marcar a conferência do termo', async () => {
    renderPage(minor)
    await userEvent.click(await screen.findByRole('button', { name: 'Check-in' }))
    expect(schedulingApi.checkin).not.toHaveBeenCalled()

    const confirm = screen.getByRole('button', { name: 'Confirmar check-in' })
    expect(confirm).toBeDisabled()
    await userEvent.click(screen.getByRole('checkbox', { name: /Vi e conferi o termo/ }))
    await userEvent.click(confirm)

    expect(vi.mocked(schedulingApi.checkin).mock.calls[0][0]).toEqual({
      id: 'appointment-1',
      guardianConsentChecked: true,
    })
  })

  it('mostra quem conferiu o termo, e tira o selo de pendência', async () => {
    renderPage({
      ...minor,
      status: 'CHECKIN_PERFORMED',
      guardianConsentCheckedAt: now,
      guardianConsentCheckedBy: 'admin-1',
    })
    expect(await screen.findByText(/Termo do responsável conferido em .* por Ana Admin/)).toBeInTheDocument()
    expect(screen.queryByText('Menor de 18 - conferir termo')).not.toBeInTheDocument()
  })

  it('mostra o erro quando o backend recusa o check-in', async () => {
    renderPage(adult)
    vi.mocked(schedulingApi.checkin).mockRejectedValue(new Error('recusado'))
    await userEvent.click(await screen.findByRole('button', { name: 'Check-in' }))
    expect(await screen.findByText('Não foi possível concluir a ação neste agendamento.')).toBeInTheDocument()
  })
})
