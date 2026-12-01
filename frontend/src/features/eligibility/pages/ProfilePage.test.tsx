import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { me } from '@/features/auth'
import * as eligibilityApi from '@/features/eligibility/api/eligibility.api'
import { myAppointments } from '@/features/scheduling'
import { downloadJson } from '@/shared/lib/download'
import { useAuthStore } from '@/shared/session/auth.store'
import type {
  AppointmentDto,
  DonorResponseDto,
  EligibilityAssessmentResponseDto,
  TemporaryUnfitnessDto,
  UserResponseDto,
} from '@/shared/types'
import { ProfilePage } from './ProfilePage'

vi.mock('@/features/eligibility/api/eligibility.api')
vi.mock('@/shared/lib/download')
vi.mock('@/features/scheduling', () => ({ myAppointments: vi.fn() }))
vi.mock('@/features/auth', () => ({
  me: vi.fn(),
  useUpdateMe: () => ({ mutateAsync: vi.fn(), reset: vi.fn(), error: null }),
  useDeleteMyAccount: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}))

const account = {
  id: 'user-1',
  email: 'maria@example.com',
  name: 'Maria Doadora',
  role: 'donor',
  donorId: 'donor-1',
} as UserResponseDto

const donor = {
  id: 'donor-1',
  completeName: 'Maria Doadora',
  cpf: '12345678909',
  birthDate: '1995-04-12',
  sex: 'F',
  phone: null,
  email: 'maria@example.com',
  weightKg: 65,
  bloodType: 'O-',
  lastDonationAt: null,
  donationDates: [] as string[],
  receiveAlerts: true,
} as DonorResponseDto

const temporaryUnfitness = [{ id: 'unfitness-1' }] as TemporaryUnfitnessDto[]
const eligibilityAssessments = [{ id: 'assessment-1' }] as EligibilityAssessmentResponseDto[]
const appointments = [{ id: 'appointment-1' }] as AppointmentDto[]

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const clickExport = async () => userEvent.click(await screen.findByRole('button', { name: 'Exportar meus dados' }))

describe('ProfilePage - exportação dos dados (LGPD)', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    useAuthStore.setState({ user: account })
    vi.mocked(eligibilityApi.myProfile).mockResolvedValue(donor)
    vi.mocked(eligibilityApi.exportData).mockResolvedValue({ donor, temporaryUnfitness, eligibilityAssessments })
    vi.mocked(me).mockResolvedValue(account)
    vi.mocked(myAppointments).mockResolvedValue(appointments)
  })

  afterEach(() => {
    useAuthStore.setState({ user: null })
  })

  it('baixa um único arquivo com a conta, o cadastro, as inaptidões, as avaliações e os agendamentos', async () => {
    renderPage()

    await clickExport()

    await vi.waitFor(() => expect(downloadJson).toHaveBeenCalledTimes(1))
    expect(eligibilityApi.exportData).toHaveBeenCalledWith('donor-1')
    expect(downloadJson).toHaveBeenCalledWith(
      {
        exportedAt: expect.any(String),
        myAccount: account,
        donor,
        temporaryUnfitness,
        eligibilityAssessments,
        appointments,
      },
      expect.stringMatching(/^meus-dados-\d{4}-\d{2}-\d{2}\.json$/),
    )
  })

  it.each([
    ['da conta', () => vi.mocked(me).mockRejectedValue(new Error('falha'))],
    ['do cadastro', () => vi.mocked(eligibilityApi.exportData).mockRejectedValue(new Error('falha'))],
    ['dos agendamentos', () => vi.mocked(myAppointments).mockRejectedValue(new Error('falha'))],
  ])('se a consulta %s falha, mostra o erro e não baixa um arquivo incompleto', async (_source, fail) => {
    fail()
    renderPage()

    await clickExport()

    expect(await screen.findByText('Não foi possível exportar seus dados.')).toBeInTheDocument()
    expect(downloadJson).not.toHaveBeenCalled()
  })
})
