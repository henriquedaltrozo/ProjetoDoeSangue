import { useEligibilityCheck } from '@/features/eligibility/hooks/useEligibility'
import { useDonorOpenAppointment, useStaffCancel } from '@/features/scheduling'
import { businessDate, formatDateTime } from '@/shared/lib/format'
import { Alert } from '@/shared/ui/Alert'
import { ConfirmButton } from '@/shared/ui/ConfirmButton'
import { ErrorAlert } from '@/shared/ui/ErrorAlert'

/**
 * [admin] Avisa que o doador tem um agendamento em aberto num dia em que não estará apto (ex.: uma
 * inaptidão registrada depois de agendar) e permite cancelá-lo: sem isso, ele só seria barrado no
 * check-in, depois de ir à unidade. O doador recebe o e-mail de cancelamento.
 */
export function UnfitOpenAppointmentAlert({ donorId }: { donorId: string }) {
  const appointment = useDonorOpenAppointment(donorId)
  const day = appointment && businessDate(new Date(appointment.dateTime))
  const check = useEligibilityCheck(appointment ? donorId : null, day)
  const cancel = useStaffCancel()

  if (!appointment || !check.data || check.data.result === 'ELIGIBLE') {
    return <ErrorAlert error={cancel.error} fallback="Não foi possível cancelar o agendamento." />
  }
  return (
    <Alert variant="warning" title="Agendamento em aberto num dia em que o doador não estará apto">
      <p>
        A doação está marcada para {formatDateTime(appointment.dateTime)}. Cancele para o doador ser avisado por e-mail
        e não ir à unidade sem poder doar.
      </p>
      <ErrorAlert error={cancel.error} fallback="Não foi possível cancelar o agendamento." />
      <ConfirmButton
        question="Cancelar este agendamento? A vaga é liberada e o doador é avisado por e-mail."
        confirmLabel="Confirmar cancelamento"
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate(appointment.id)}
      >
        Cancelar agendamento
      </ConfirmButton>
    </Alert>
  )
}
