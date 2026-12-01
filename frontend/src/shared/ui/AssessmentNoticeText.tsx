import { ASSESSMENT_NOTICE_LABEL, type AssessmentNotice } from '@/shared/types'
import { GuardianTermLink } from '@/shared/ui/GuardianTermLink'

/** Texto de um aviso da avaliação; o do termo do responsável vem com o modelo para baixar. */
export function AssessmentNoticeText({ notice }: { notice: AssessmentNotice }) {
  return (
    <>
      {ASSESSMENT_NOTICE_LABEL[notice]} {notice === 'BRING_GUARDIAN_CONSENT' && <GuardianTermLink />}
    </>
  )
}
