import { CONSENT_TERM_VERSION } from '@shared/domain/consent/consent-term';
import { Sex } from '@shared/domain/enums';
import { Donor } from '@src/domain/entities/donor';
import { InvalidValueError } from '@src/domain/errors';
import { FIXED_NOW, createTestDonor } from '@test/support/fixtures.fake';

/** "Hoje" é 2026-10-02 (FIXED_NOW). */
const base = {
  userId: 'u',
  completeName: 'Fulano de Tal',
  cpf: '12345678901',
  sex: Sex.F,
  email: 'f@example.com',
  weightKg: 60,
  healthDataConsent: true,
  consentTermVersion: CONSENT_TERM_VERSION,
};
const draft = (data: Partial<Parameters<typeof Donor.draft>[0]>) =>
  Donor.draft({ ...base, birthDate: '1990-01-01', ...data }, FIXED_NOW);

describe('Donor - declarações no cadastro', () => {
  it('menor de 18 precisa informar o responsável e confirmar o termo', () => {
    expect(() => draft({ birthDate: '2009-05-01' })).toThrow(InvalidValueError);
    expect(() => draft({ birthDate: '2009-05-01', guardianName: 'Maria' })).toThrow(
      InvalidValueError,
    );
    expect(
      draft({ birthDate: '2009-05-01', guardianName: '  Maria  ', guardianConsent: true }),
    ).toMatchObject({ guardianName: 'Maria', guardianConsentDeclared: true });
  });

  it('de 61 a 69 anos, precisa responder se já doou alguma vez (sim ou não)', () => {
    expect(() => draft({ birthDate: '1965-01-01' })).toThrow(/já doou sangue alguma vez/);
    expect(draft({ birthDate: '1965-01-01', hasDonated: false })).toMatchObject({
      hasDonated: false,
    });
  });

  it('com 70 anos ou mais, não declara nada: não pode doar', () => {
    expect(draft({ birthDate: '1950-01-01' })).toMatchObject({ hasDonated: null });
  });

  it('adulto entre 18 e 60 anos não precisa declarar nada', () => {
    expect(draft({ birthDate: '1965-10-03' })).toMatchObject({
      guardianName: null,
      guardianConsentDeclared: false,
      hasDonated: null,
    });
  });

  it('a última doação informada vira a última doação e entra no histórico se for dos últimos 12 meses', () => {
    expect(draft({ lastDonationDate: '2026-06-10' })).toMatchObject({
      lastDonationAt: '2026-06-10',
      donationDates: ['2026-06-10'],
    });
    expect(draft({ lastDonationDate: '2024-06-10' })).toMatchObject({
      lastDonationAt: '2024-06-10',
      donationDates: [],
    });
  });

  it('uma última doação informada responde "já doou", em qualquer idade', () => {
    expect(
      draft({ birthDate: '1962-01-01', hasDonated: false, lastDonationDate: '2020-05-01' }),
    ).toMatchObject({ hasDonated: true });
    expect(
      draft({ birthDate: '1962-01-01', hasDonated: false, lastDonationDate: '2025-06-10' }),
    ).toMatchObject({ hasDonated: true });
  });

  it('recusa data de nascimento no futuro ou de mais de 120 anos', () => {
    expect(() => draft({ birthDate: '2026-10-03' })).toThrow(/futuro/);
    expect(() => draft({ birthDate: '1900-01-01' })).toThrow(/confira o ano/);
  });

  it('recusa última doação no futuro ou antes do nascimento', () => {
    expect(() => draft({ lastDonationDate: '2026-12-01' })).toThrow(InvalidValueError);
    expect(() => draft({ lastDonationDate: '1989-01-01' })).toThrow(/nascimento/);
  });
});

describe('Donor - correção das declarações', () => {
  it('o doador corrige o que declarou', () => {
    const donor = createTestDonor({ birthDate: '1962-01-01' });
    donor.updateDeclarations({ hasDonated: true });
    expect(donor.hasDonated).toBe(true);
  });

  it('confirmar o termo exige o nome do responsável', () => {
    expect(() => createTestDonor().updateDeclarations({ guardianConsent: true })).toThrow(
      InvalidValueError,
    );
  });

  it('uma doação registrada fica guardada como "já doou", em qualquer idade', () => {
    const young = createTestDonor({ birthDate: '1967-01-01' });
    young.registerDonationCompleted('2026-09-01', '2026-10-02');
    expect(young.hasDonated).toBe(true);

    const older = createTestDonor({ birthDate: '1960-01-01', hasDonated: null });
    older.registerDonationCompleted('2026-09-01', '2026-10-02');
    expect(older.hasDonated).toBe(true);
  });

  it('a anonimização apaga o nome do responsável legal', () => {
    const donor = createTestDonor({ guardianName: 'Maria', guardianConsentDeclared: true });
    donor.anonymize();
    expect(donor.guardianName).toBeNull();
  });
});
