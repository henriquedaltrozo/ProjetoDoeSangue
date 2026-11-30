import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useEligibilityCheck } from '@/features/eligibility/hooks/useEligibility'
import type { EligibilityCheckResponseDto } from '@/shared/types'
import { EligibilityStatusCard } from './EligibilityStatusCard'

vi.mock('@/features/eligibility/hooks/useEligibility', () => ({ useEligibilityCheck: vi.fn() }))

function mockResult(result: Partial<EligibilityCheckResponseDto>) {
  vi.mocked(useEligibilityCheck).mockReturnValue({
    isLoading: false,
    error: null,
    data: { result: 'ELIGIBLE', reasons: [], notices: [], nextEligibilityDate: null, ...result },
  } as unknown as ReturnType<typeof useEligibilityCheck>)
}

describe('EligibilityStatusCard', () => {
  beforeEach(() => vi.mocked(useEligibilityCheck).mockReset())

  it('sem data, avalia hoje', () => {
    mockResult({ result: 'ELIGIBLE' })
    render(<EligibilityStatusCard donorId="d1" />)

    expect(useEligibilityCheck).toHaveBeenCalledWith('d1', undefined)
    expect(screen.getByText('Você pode doar hoje')).toBeInTheDocument()
  })

  it('com a data escolhida, avalia nesse dia e diz se o doador pode doar nele', () => {
    mockResult({ result: 'ELIGIBLE' })
    render(<EligibilityStatusCard donorId="d1" donationDate="2026-12-15" />)

    expect(useEligibilityCheck).toHaveBeenCalledWith('d1', '2026-12-15')
    expect(screen.getByText('Você pode doar em 15/12/2026')).toBeInTheDocument()
  })

  it('inapto no dia escolhido, sem prazo: diz que não poderá doar nessa data e mostra o motivo', () => {
    mockResult({ result: 'TEMPORARY_UNFIT', reasons: ['MEDICAL_CLEARANCE_REQUIRED'] })
    render(<EligibilityStatusCard donorId="d1" donationDate="2026-12-15" />)

    expect(screen.getByText('Você não poderá doar em 15/12/2026')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
  })
})
