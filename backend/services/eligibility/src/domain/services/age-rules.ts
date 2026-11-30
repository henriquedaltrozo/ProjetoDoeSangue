import { MEDICAL_CLEARANCE_VALIDITY_MONTHS } from '../rules/eligibility-rules.constants';
import { addDays, addMonths } from './dates';

/**
 * Já doou alguma vez: declarado pelo doador ou com uma doação conhecida. A idade em que doou não
 * importa: o limite do art. 39, § 3º, é só da primeira doação.
 */
export function hasDonatedEver(donor: {
  hasDonated: boolean | null;
  lastDonationAt: string | null;
  donationDates: string[];
}): boolean {
  return (
    donor.hasDonated === true || donor.lastDonationAt !== null || donor.donationDates.length > 0
  );
}

/** Último dia (AAAA-MM-DD) em que vale a avaliação médica registrada em `clearanceAt`. */
export function medicalClearanceValidUntil(clearanceAt: string): string {
  return addDays(addMonths(clearanceAt, MEDICAL_CLEARANCE_VALIDITY_MONTHS), -1);
}

/** A avaliação médica existe e ainda vale no dia informado. */
export function isMedicalClearanceValid(clearanceAt: string | null, dayISO: string): boolean {
  return clearanceAt !== null && dayISO <= medicalClearanceValidUntil(clearanceAt);
}
