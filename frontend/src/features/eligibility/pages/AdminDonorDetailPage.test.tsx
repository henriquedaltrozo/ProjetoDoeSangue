import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as eligibilityApi from '@/features/eligibility/api/eligibility.api'
import type { DonorResponseDto } from '@/shared/types'
import { AdminDonorDetailPage } from './AdminDonorDetailPage'

vi.mock('@/features/eligibility/api/eligibility.api')
const scheduling = vi.hoisted(() => ({ open: undefined as unknown, cancel: vi.fn() }))
vi.mock('@/features/scheduling', () => ({
  myAppointments: vi.fn(),
  useDonorOpenAppointment: () => scheduling.open,
  useStaffCancel: () => ({ mutate: scheduling.cancel, isPending: false, error: null }),
}))

const donor = {
  id: 'donor-1',
  completeName: 'Maria Doadora',
  cpf: '12345678909',
  birthDate: '1995-04-12',
  sex: 'F',
  phone: '11999998888',
  email: 'maria@example.com',
  weightKg: 65,
  healthDataConsentAt: '2026-01-01T12:00:00.000Z',
  bloodType: 'O-',
  lastDonationAt: null,
  permanentUnfit: false,
  permanentUnfitnessReason: null,
} as DonorResponseDto

function renderPage(entries: string[]) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
        <Routes>
          <Route path="/admin" element={<div>Tela de agendamentos</div>} />
          <Route path="/admin/donors" element={<div>Lista de doadores</div>} />
          <Route path="/admin/donors/:id" element={<AdminDonorDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AdminDonorDetailPage - botão Voltar', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(eligibilityApi.findDonor).mockResolvedValue(donor)
    vi.mocked(eligibilityApi.listUnfitness).mockResolvedValue([])
    vi.mocked(eligibilityApi.listAudit).mockResolvedValue([])
  })

  it('volta para a tela de onde o admin veio (ex.: agendamentos)', async () => {
    renderPage(['/admin', '/admin/donors/donor-1'])

    await userEvent.click(await screen.findByRole('button', { name: '← Voltar' }))

    expect(screen.getByText('Tela de agendamentos')).toBeInTheDocument()
  })

  it('vai para a lista de doadores quando a página foi aberta direto pelo endereço', async () => {
    renderPage(['/admin/donors/donor-1'])

    await userEvent.click(await screen.findByRole('button', { name: '← Voltar' }))

    expect(screen.getByText('Lista de doadores')).toBeInTheDocument()
  })
})

describe('AdminDonorDetailPage - agendamento em aberto e conta excluída', () => {
  const check = (result: 'ELIGIBLE' | 'PERMANENT_UNFIT') =>
    vi.mocked(eligibilityApi.assessNow).mockResolvedValue({
      donorId: 'donor-1',
      result,
      reasons: [],
      notices: [],
      nextEligibilityDate: null,
    } as never)

  beforeEach(() => {
    vi.resetAllMocks()
    scheduling.open = { id: 'appointment-1', status: 'CONFIRMED', dateTime: '2026-12-15T13:00:00.000Z' }
    vi.mocked(eligibilityApi.findDonor).mockResolvedValue({ ...donor, active: true })
    vi.mocked(eligibilityApi.listUnfitness).mockResolvedValue([])
  })

  it('inapto no dia do agendamento: avisa e cancela depois de confirmar', async () => {
    check('PERMANENT_UNFIT')
    renderPage(['/admin/donors/donor-1'])

    expect(await screen.findByText(/Agendamento em aberto num dia/)).toBeInTheDocument()
    expect(eligibilityApi.assessNow).toHaveBeenCalledWith('donor-1', '2026-12-15')
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar agendamento' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }))
    expect(scheduling.cancel).toHaveBeenCalledWith('appointment-1')
  })

  it('apto no dia do agendamento: não avisa', async () => {
    check('ELIGIBLE')
    renderPage(['/admin/donors/donor-1'])

    expect(await screen.findByText('Pode doar hoje')).toBeInTheDocument()
    expect(screen.queryByText(/Agendamento em aberto num dia/)).not.toBeInTheDocument()
  })

  it('conta excluída: mostra o aviso, não avalia e não oferece ações', async () => {
    vi.mocked(eligibilityApi.findDonor).mockResolvedValue({ ...donor, active: false, birthDate: '' })
    renderPage(['/admin/donors/donor-1'])

    expect(await screen.findByText('Conta excluída')).toBeInTheDocument()
    expect(screen.getByText('Removida (conta excluída)')).toBeInTheDocument()
    expect(eligibilityApi.assessNow).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Registrar inaptidão' })).not.toBeInTheDocument()
  })
})
