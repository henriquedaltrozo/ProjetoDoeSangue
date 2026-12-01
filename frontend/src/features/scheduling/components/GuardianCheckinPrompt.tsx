import { useState } from 'react'
import { Button } from '@/shared/ui/Button'

interface GuardianCheckinPromptProps {
  onConfirm: () => void
  onCancel: () => void
}

/**
 * Check-in de menor de 18 anos: o termo é apresentado em papel, na unidade, e a equipe confirma que o
 * conferiu. Sem marcar a conferência, o check-in não é enviado (e o backend também o recusa).
 */
export function GuardianCheckinPrompt({ onConfirm, onCancel }: GuardianCheckinPromptProps) {
  const [checked, setChecked] = useState(false)
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
      <p className="text-center text-sm font-medium text-amber-900">
        Doador menor de 18 anos: o termo do responsável legal precisa ser conferido a cada doação.
      </p>
      <label className="flex items-start gap-2 text-sm text-amber-900">
        <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
        <span>
          Vi e conferi o termo de consentimento assinado pelo responsável legal e a cópia do documento dele,
          apresentados nesta doação.
        </span>
      </label>
      <div className="flex flex-wrap justify-center gap-2">
        <Button disabled={!checked} onClick={onConfirm}>
          Confirmar check-in
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Voltar
        </Button>
      </div>
    </div>
  )
}
