import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import type { z } from 'zod'
import { useUpdateProfile } from '@/features/eligibility/hooks/useEligibility'
import { updateDeclarationsSchema } from '@/features/eligibility/schemas'
import { ageFromBirthDate, declarationsForAge } from '@/shared/lib/age'
import type { DonorResponseDto } from '@/shared/types'
import { Alert } from '@/shared/ui/Alert'
import { Button } from '@/shared/ui/Button'
import { Card } from '@/shared/ui/Card'
import { ErrorAlert } from '@/shared/ui/ErrorAlert'
import { InputField, SelectField } from '@/shared/ui/Field'
import { GuardianTermLink } from '@/shared/ui/GuardianTermLink'

type FormInput = z.input<typeof updateDeclarationsSchema>
type FormOutput = z.output<typeof updateDeclarationsSchema>

const answer = (value: boolean | null) => (value === null ? '' : value ? 'yes' : 'no')

/**
 * Declarações que o doador faz porque o sistema não tem o histórico dele: responsável legal (menores
 * de 18) e se já doou alguma vez (de 61 a 69). Só aparece quando há algo a declarar para a idade.
 */
export function DeclarationsCard({ donor }: { donor: DonorResponseDto }) {
  const required = declarationsForAge(ageFromBirthDate(donor.birthDate))
  const update = useUpdateProfile(donor.id)
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<FormInput, unknown, FormOutput>({ resolver: zodResolver(updateDeclarationsSchema) })

  useEffect(() => {
    reset({
      ...(required.guardian && {
        guardianName: donor.guardianName ?? '',
        guardianConsent: donor.guardianConsentDeclared,
      }),
      ...(required.hasDonated && { hasDonated: answer(donor.hasDonated) }),
    })
  }, [donor, reset, required.guardian, required.hasDonated])

  if (!required.guardian && !required.hasDonated) {
    return null
  }

  return (
    <div>
      <h2 className="mb-4 text-2xl font-bold text-slate-900">Minhas declarações</h2>
      <Card>
        <form className="flex flex-col gap-4" onSubmit={handleSubmit((values) => update.mutate(values))}>
          {required.guardian && (
            <>
              <InputField
                label="Nome do responsável legal"
                error={errors.guardianName?.message}
                {...register('guardianName')}
              />
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" className="mt-1" {...register('guardianConsent')} />
                <span>
                  Vou apresentar, no dia da doação, o termo de consentimento assinado pelo meu responsável legal e a
                  cópia do documento com foto dele. <GuardianTermLink />
                </span>
              </label>
            </>
          )}
          {required.hasDonated && (
            <SelectField
              label="Você já doou sangue alguma vez?"
              error={errors.hasDonated?.message}
              {...register('hasDonated')}
            >
              <option value="">Não respondido</option>
              <option value="yes">Sim</option>
              <option value="no">Não</option>
            </SelectField>
          )}

          <ErrorAlert error={update.error} fallback="Não foi possível salvar suas declarações." />
          {update.isSuccess && !isDirty && (
            <Alert variant="success" onClose={() => update.reset()}>
              Declarações salvas.
            </Alert>
          )}

          <Button type="submit" loading={update.isPending}>
            Salvar declarações
          </Button>
        </form>
      </Card>
    </div>
  )
}
