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
