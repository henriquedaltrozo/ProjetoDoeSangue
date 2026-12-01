import { GUARDIAN_TERM_URL } from '@/shared/lib/guardianTerm'

/** Link para o modelo do termo do responsável legal (menores de 18 anos), aberto em outra aba. */
export function GuardianTermLink() {
  return (
    <a href={GUARDIAN_TERM_URL} target="_blank" rel="noopener noreferrer" className="font-medium underline">
      Baixar o modelo do termo (PDF)
    </a>
  )
}
