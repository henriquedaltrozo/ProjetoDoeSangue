import { InitialSchema1759400000000 } from './1759400000000-initial-schema';
import { AppointmentVersion1761700000000 } from './1761700000000-appointment-version';
import { AppointmentEligibilityNotices1761900000000 } from './1761900000000-appointment-eligibility-notices';
import { UnitNeighborhood1762500000000 } from './1762500000000-unit-neighborhood';
import { CampaignTwoTypes1762600000000 } from './1762600000000-campaign-two-types';
import { GuardianConsentCheck1763400000000 } from './1763400000000-guardian-consent-check';
import { EncryptCancellationReason1763500000000 } from './1763500000000-encrypt-cancellation-reason';

export const MIGRATIONS = [
  InitialSchema1759400000000,
  AppointmentVersion1761700000000,
  AppointmentEligibilityNotices1761900000000,
  UnitNeighborhood1762500000000,
  CampaignTwoTypes1762600000000,
  GuardianConsentCheck1763400000000,
  EncryptCancellationReason1763500000000,
];
