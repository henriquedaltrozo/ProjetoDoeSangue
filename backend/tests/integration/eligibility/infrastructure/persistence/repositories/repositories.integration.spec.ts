import { CONSENT_TERM_VERSION } from '@shared/domain/consent/consent-term';
import {
  AssessmentSource,
  BloodType,
  EligibilityResult,
  IneligibilityReason,
  Role,
  Sex,
  AssessmentNotice,
} from '@shared/domain/enums';
import { UnfitnessCategory } from '@src/domain/enums';
import { bloodTypeIndex, cpfIndex, nameWordIndexes } from '@shared/infrastructure/persistence';
import { ConsentTermAndLegalBasis1763200000000 } from '@src/infrastructure/persistence/migrations/1763200000000-consent-term-and-legal-basis';
import { EncryptDonorIdentity1763100000000 } from '@src/infrastructure/persistence/migrations/1763100000000-encrypt-donor-identity';
import { EncryptHealthData1763300000000 } from '@src/infrastructure/persistence/migrations/1763300000000-encrypt-health-data';
import { RenameHasDonated1763600000000 } from '@src/infrastructure/persistence/migrations/1763600000000-rename-has-donated';
import {
  createTestDatabase,
  pendingSchemaChanges,
  TestDatabase,
} from '@shared/testing/test-database';
import { AccessAudit, AuditAction } from '@src/domain/entities/access-audit';
import { Donor } from '@src/domain/entities/donor';
import { TemporaryUnfitness } from '@src/domain/entities/temporary-unfitness';
import { MIGRATIONS } from '@src/infrastructure/persistence/migrations';
import { AccessAuditOrmEntity } from '@src/infrastructure/persistence/orm-entities/access-audit.orm-entity';
import { EligibilityAssessmentOrmEntity } from '@src/infrastructure/persistence/orm-entities/assessment-eligibility.orm-entity';
import { DonorOrmEntity } from '@src/infrastructure/persistence/orm-entities/donor.orm-entity';
import { TemporaryUnfitnessOrmEntity } from '@src/infrastructure/persistence/orm-entities/temporary-unfitness.orm-entity';
import { AssessmentTypeOrmRepository } from '@src/infrastructure/persistence/repositories/assessment.typeorm-repository';
import { AuditTypeOrmRepository } from '@src/infrastructure/persistence/repositories/audit.typeorm-repository';
import { DonorTypeOrmRepository } from '@src/infrastructure/persistence/repositories/donor.typeorm-repository';
import { UnfitnessTypeOrmRepository } from '@src/infrastructure/persistence/repositories/unfitness.typeorm-repository';
import { ConflictError } from '@src/application/errors';

/** Integração com Postgres real (migrations de produção aplicadas em um banco descartável). */
describe('repositórios de eligibility (Postgres)', () => {
  let db: TestDatabase;
  let donors: DonorTypeOrmRepository;
  let unfitness: UnfitnessTypeOrmRepository;
  let assessments: AssessmentTypeOrmRepository;
  let audit: AuditTypeOrmRepository;

  beforeAll(async () => {
    db = await createTestDatabase({
      schema: 'eligibility',
      entities: [
        DonorOrmEntity,
        TemporaryUnfitnessOrmEntity,
        EligibilityAssessmentOrmEntity,
        AccessAuditOrmEntity,
      ],
      migrations: MIGRATIONS,
    });
    const ds = db.dataSource;
    donors = new DonorTypeOrmRepository(ds.getRepository(DonorOrmEntity));
    unfitness = new UnfitnessTypeOrmRepository(ds.getRepository(TemporaryUnfitnessOrmEntity));
    assessments = new AssessmentTypeOrmRepository(ds.getRepository(EligibilityAssessmentOrmEntity));
    audit = new AuditTypeOrmRepository(ds.getRepository(AccessAuditOrmEntity));
  });

  afterAll(() => db?.destroy());
  beforeEach(() => db.truncate());

  const NOBODY = '00000000-0000-4000-8000-00000000ffff';
  let seq = 0;
  const newDonor = (overrides: { name?: string; cpf?: string } = {}) => {
    seq += 1;
    return donors.create(
      Donor.draft(
        {
          userId: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
          completeName: overrides.name ?? 'Maria da Silva',
          cpf: overrides.cpf ?? String(10000000000 + seq),
          birthDate: '1995-05-05',
          sex: Sex.F,
          email: `maria${seq}@example.com`,
          weightKg: 62.5,
          healthDataConsent: true,
          consentTermVersion: CONSENT_TERM_VERSION,
        },
        new Date(),
      ),
    );
  };

  describe('doadores', () => {
    it('concorrência otimista: gravar uma leitura antiga falha e não desfaz a outra gravação', async () => {
      const donor = await newDonor();
      const readByProfile = await donors.findById(donor.id);
      const readByDonation = await donors.findById(donor.id);

      readByDonation?.registerDonationCompleted('2026-09-01', '2026-10-02');
      const saved = await donors.save(readByDonation as Donor);
      expect(saved.version).toBe(donor.version + 1);

      readByProfile?.updateProfile({ phone: '81777776666' }, new Date());
      await expect(donors.save(readByProfile as Donor)).rejects.toBeInstanceOf(ConflictError);
      expect((await donors.findById(donor.id))?.lastDonationAt).toBe('2026-09-01');
    });

    it('cria e devolve os valores em texto puro, mas guarda os dados pessoais e de saúde cifrados', async () => {
      const donor = await newDonor({ name: 'José da Silva', cpf: '52998224725' });

      const loaded = await donors.findById(donor.id);
      expect(loaded?.weightKg).toBe(62.5);
      expect(loaded?.completeName).toBe('José da Silva');
      expect(loaded?.cpf).toBe('52998224725');
      expect(loaded?.birthDate).toBe('1995-05-05');
      expect(loaded?.email).toBe(`maria${seq}@example.com`);
      expect(loaded?.healthDataConsentAt).toBeInstanceOf(Date);
      expect(loaded?.consentTermVersion).toBe(CONSENT_TERM_VERSION);
      expect(loaded?.healthDataLegalBasis).toBe('LGPD_ART_11_I');
      expect(loaded?.personalDataLegalBasis).toBe('LGPD_ART_7_I');

      const [raw] = await db.dataSource.query('SELECT * FROM eligibility.donors WHERE id = $1', [
        donor.id,
      ]);
      for (const column of [
        'weightKg',
        'completeName',
        'cpf',
        'birthDate',
        'email',
        'sex',
        'donationDates',
        'permanentUnfit',
        'guardianConsentDeclared',
        'regularDonorDeclared',
      ]) {
        expect(String(raw[column])).toMatch(/^gcm:/);
      }
      const row = JSON.stringify(raw);
      for (const clear of ['62.5', 'José', 'Silva', '52998224725', '1995-05-05', 'example.com']) {
        expect(row).not.toContain(clear);
      }
      expect(raw.cpfIndex).toBe(cpfIndex('52998224725'));
      expect(raw.nameIndexes).toEqual(nameWordIndexes('José da Silva'));
    });

    it('persiste atualização de contato e tipo sanguíneo (cifrado) e a anonimização', async () => {
      const donor = await newDonor();
      donor.updateProfile({ phone: '81888887777', bloodType: BloodType.O_NEGATIVE }, new Date());
      await donors.save(donor);

      const updated = await donors.findById(donor.id);
      expect(updated?.phone).toBe('81888887777');
      expect(updated?.bloodType).toBe(BloodType.O_NEGATIVE);
      expect(await donors.listAcceptingAlerts(BloodType.O_NEGATIVE)).toHaveLength(1);
      expect(await donors.listAcceptingAlerts(BloodType.A_POSITIVE)).toHaveLength(0);

      updated?.anonymize();
      await donors.save(updated as Donor);
      const anonymized = await donors.findById(donor.id);
      expect(anonymized?.active).toBe(false);
      expect(anonymized?.completeName).toBe('Doador anonimizado');
      expect(await donors.listAcceptingAlerts()).toHaveLength(0);
    });

    it('encontra por CPF (com ou sem máscara) ou userId e garante unicidade do CPF', async () => {
      const donor = await newDonor({ cpf: '99988877766' });

      expect((await donors.findByCpfOrUserId('99988877766', NOBODY))?.id).toBe(donor.id);
      expect((await donors.findByCpfOrUserId('999.888.777-66', NOBODY))?.id).toBe(donor.id);
      expect((await donors.findByUserId(donor.userId))?.id).toBe(donor.id);
      await expect(newDonor({ cpf: '99988877766' })).rejects.toBeInstanceOf(ConflictError);
    });

    it('busca por CPF completo ou por palavras inteiras do nome (cifrados), mais recentes primeiro', async () => {
      await newDonor({ name: 'Ana Souza', cpf: '11111111111' });
      await newDonor({ name: 'Bruno 100% Lima', cpf: '22222222222' });
      await newDonor({ name: 'José da Silva', cpf: '33333333333' });

      const names = async (search: string | undefined, limit = 10, offset = 0) =>
        (await donors.find(search, limit, offset)).items.map((d) => d.completeName);
      expect(await names('souza')).toEqual(['Ana Souza']);
      expect(await names('JOSE')).toEqual(['José da Silva']);
      expect(await names('silva jose')).toEqual(['José da Silva']);
      expect(await names('silva ana')).toEqual([]);
      expect(await names('sou')).toEqual([]);
      expect(await names('%')).toEqual([]);
      expect(await names('222.222.222-22')).toEqual(['Bruno 100% Lima']);
      expect(await names('22222222222')).toEqual(['Bruno 100% Lima']);
      expect(await names('22222')).toEqual([]);
      expect(await names(undefined, 2)).toEqual(['José da Silva', 'Bruno 100% Lima']);
      expect(await names(undefined, 2, 2)).toEqual(['Ana Souza']);

      expect((await donors.find(undefined, 2)).total).toBe(3);
      const ana = (await donors.find('souza', 10)).items[0];
      ana.anonymize();
      await donors.save(ana);
      expect(await names('souza')).toEqual([]);
      expect((await donors.find(undefined, 10)).total).toBe(2);
    });
  });

  it('as migrations criam exatamente o schema das entidades', async () => {
    expect(await pendingSchemaChanges(db.dataSource)).toEqual([]);
  });

  describe('migration que cifra os dados identificantes', () => {
    it('volta para o formato em claro (down) e cifra de novo (up) sem perder nem duplicar dados', async () => {
      const donor = await newDonor({ name: 'José da Silva', cpf: '52998224725' });
      const runner = db.dataSource.createQueryRunner();
      try {
        await new EncryptDonorIdentity1763100000000().down(runner);
        const [legacy] = await db.dataSource.query(
          'SELECT "completeName", cpf, "birthDate"::text AS "birthDate", email FROM eligibility.donors WHERE id = $1',
          [donor.id],
        );
        expect(legacy).toEqual({
          completeName: 'José da Silva',
          cpf: '52998224725',
          birthDate: '1995-05-05',
          email: `maria${seq}@example.com`,
        });

        await new EncryptDonorIdentity1763100000000().up(runner);
      } finally {
        await runner.release();
      }
      const [raw] = await db.dataSource.query('SELECT * FROM eligibility.donors WHERE id = $1', [
        donor.id,
      ]);
      expect(String(raw.cpf)).toMatch(/^gcm:/);
      expect(raw.cpfIndex).toBe(cpfIndex('52998224725'));
      expect(raw.nameIndexes).toEqual(nameWordIndexes('José da Silva'));
      expect((await donors.findByCpfOrUserId('52998224725', NOBODY))?.completeName).toBe(
        'José da Silva',
      );
      expect((await donors.find('silva', 10)).items.map((d) => d.id)).toEqual([donor.id]);
      expect(await pendingSchemaChanges(db.dataSource)).toEqual([]);
    });
  });

  describe('migration da versão do termo e da base legal', () => {
    it('remove as colunas (down) e as recria vazias (up), sem tocar no resto do cadastro', async () => {
      const donor = await newDonor({ name: 'José da Silva', cpf: '52998224725' });
      const runner = db.dataSource.createQueryRunner();
      try {
        await new ConsentTermAndLegalBasis1763200000000().down(runner);
        const columns = await db.dataSource.query(
          `SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'eligibility' AND table_name = 'donors'
              AND column_name IN ('consentTermVersion', 'healthDataLegalBasis', 'personalDataLegalBasis')`,
        );
        expect(columns).toEqual([]);
        await new ConsentTermAndLegalBasis1763200000000().up(runner);
      } finally {
        await runner.release();
      }
      const [raw] = await db.dataSource.query('SELECT * FROM eligibility.donors WHERE id = $1', [
        donor.id,
      ]);
      expect(raw.consentTermVersion).toBeNull();
      expect(raw.healthDataLegalBasis).toBeNull();
      expect(raw.personalDataLegalBasis).toBeNull();
      expect(String(raw.cpf)).toMatch(/^gcm:/);
      expect(await pendingSchemaChanges(db.dataSource)).toEqual([]);
    });
  });

  describe('migration que cifra os dados de saúde', () => {
    it('volta para o formato em claro (down) e cifra de novo (up) sem perder dados', async () => {
      const donor = await newDonor();
      donor.updateProfile({ bloodType: BloodType.O_NEGATIVE }, new Date());
      donor.registerDonationCompleted('2026-09-01', '2026-10-02');
      await donors.save(donor);
      const answeredNo = await newDonor();
      answeredNo.updateDeclarations({ hasDonated: false });
      await donors.save(answeredNo);
      const period = await unfitness.create(
        TemporaryUnfitness.draft({
          donorId: donor.id,
          reason: 'Tatuagem',
          category: UnfitnessCategory.CLINIC,
          startDate: '2026-09-01',
          expectedEndDate: '2026-12-01',
        }),
      );
      await assessments.create({
        donorId: donor.id,
        appointmentId: null,
        result: EligibilityResult.TEMPORARY_UNFIT,
        reasons: [IneligibilityReason.INSUFFICIENT_WEIGHT],
        nextEligibilityDate: '2026-12-01',
        origin: AssessmentSource.DONOR_QUERY,
      });

      const runner = db.dataSource.createQueryRunner();
      try {
        await new RenameHasDonated1763600000000().down(runner);
        await new EncryptHealthData1763300000000().down(runner);
        const [legacyDonor] = await db.dataSource.query(
          `SELECT sex::text AS sex, "lastDonationAt"::text AS "lastDonationAt", "donationDates",
                  "permanentUnfit", "regularDonorDeclared"
             FROM eligibility.donors WHERE id = $1`,
          [donor.id],
        );
        expect(legacyDonor).toEqual({
          sex: 'F',
          lastDonationAt: '2026-09-01',
          donationDates: ['2026-09-01'],
          permanentUnfit: false,
          regularDonorDeclared: false,
        });
        const [legacyPeriod] = await db.dataSource.query(
          `SELECT category::text AS category, "startDate"::text AS "startDate"
             FROM eligibility.temporary_unfitness WHERE id = $1`,
          [period.id],
        );
        expect(legacyPeriod).toEqual({ category: 'CLINIC', startDate: '2026-09-01' });
        const [legacyAssessment] = await db.dataSource.query(
          `SELECT result::text AS result, reasons FROM eligibility.eligibility_assessments
            WHERE "donorId" = $1`,
          [donor.id],
        );
        expect(legacyAssessment).toEqual({
          result: 'TEMPORARY_UNFIT',
          reasons: ['INSUFFICIENT_WEIGHT'],
        });

        await new EncryptHealthData1763300000000().up(runner);
        await new RenameHasDonated1763600000000().up(runner);
      } finally {
        await runner.release();
      }

      const [rawDonor] = await db.dataSource.query(
        'SELECT * FROM eligibility.donors WHERE id = $1',
        [donor.id],
      );
      for (const column of [
        'sex',
        'lastDonationAt',
        'donationDates',
        'permanentUnfit',
        'bloodType',
      ]) {
        expect(String(rawDonor[column])).toMatch(/^gcm:/);
      }
      expect(rawDonor.bloodTypeIndex).toBe(bloodTypeIndex(BloodType.O_NEGATIVE));
      const [rawPeriod] = await db.dataSource.query(
        'SELECT * FROM eligibility.temporary_unfitness WHERE id = $1',
        [period.id],
      );
      for (const column of ['category', 'startDate', 'expectedEndDate']) {
        expect(String(rawPeriod[column])).toMatch(/^gcm:/);
      }
      const [rawAssessment] = await db.dataSource.query(
        'SELECT * FROM eligibility.eligibility_assessments WHERE "donorId" = $1',
        [donor.id],
      );
      for (const column of ['result', 'reasons', 'notices', 'nextEligibilityDate']) {
        expect(String(rawAssessment[column])).toMatch(/^gcm:/);
      }

      expect((await donors.findById(answeredNo.id))?.hasDonated).toBeNull();
      expect(await donors.findById(donor.id)).toMatchObject({
        sex: Sex.F,
        lastDonationAt: '2026-09-01',
        donationDates: ['2026-09-01'],
        permanentUnfit: false,
        bloodType: BloodType.O_NEGATIVE,
        hasDonated: true,
      });
      expect((await donors.listAcceptingAlerts(BloodType.O_NEGATIVE)).map((d) => d.id)).toEqual([
        donor.id,
      ]);
      expect((await unfitness.findActive(donor.id, '2026-10-01'))?.id).toBe(period.id);
      const [assessment] = await assessments.listByDonor(donor.id);
      expect(assessment).toMatchObject({
        result: EligibilityResult.TEMPORARY_UNFIT,
        reasons: ['INSUFFICIENT_WEIGHT'],
        nextEligibilityDate: '2026-12-01',
      });
      expect(await pendingSchemaChanges(db.dataSource)).toEqual([]);
    });

    it('tipo sanguíneo: o mesmo tipo não repete o texto cifrado, e o filtro usa o índice cego', async () => {
      const first = await newDonor();
      const second = await newDonor();
      for (const donor of [first, second]) {
        donor.updateProfile({ bloodType: BloodType.O_NEGATIVE }, new Date());
        await donors.save(donor);
      }

      const rows = await db.dataSource.query(
        'SELECT "bloodType", "bloodTypeIndex" FROM eligibility.donors WHERE id = ANY($1)',
        [[first.id, second.id]],
      );
      expect(rows[0].bloodType).not.toBe(rows[1].bloodType);
      expect(rows[0].bloodTypeIndex).toBe(rows[1].bloodTypeIndex);
      expect(await donors.listAcceptingAlerts(BloodType.O_NEGATIVE)).toHaveLength(2);
      expect(await donors.listAcceptingAlerts(BloodType.A_POSITIVE)).toHaveLength(0);
    });
  });

  describe('declarações do doador', () => {
    it('grava e lê as declarações, com o nome do responsável cifrado em repouso', async () => {
      const created = await donors.create(
        Donor.draft(
          {
            userId: '00000000-0000-4000-8000-0000000000aa',
            completeName: 'Jovem Doador',
            cpf: '55544433322',
            birthDate: '2009-05-01',
            sex: Sex.M,
            email: 'jovem@example.com',
            weightKg: 60,
            healthDataConsent: true,
            consentTermVersion: CONSENT_TERM_VERSION,
            guardianName: 'Maria Responsável',
            guardianConsent: true,
          },
          new Date(),
        ),
      );
      created.updateDeclarations({ regularDonor: true });
      created.registerMedicalClearance(
        '00000000-0000-4000-8000-0000000000bb',
        new Date('2080-01-02T15:00:00.000Z'),
      );
      await donors.save(created);

      const loaded = await donors.findById(created.id);
      expect(loaded).toMatchObject({
        guardianName: 'Maria Responsável',
        guardianConsentDeclared: true,
        regularDonorDeclared: true,
        medicalClearanceAt: '2080-01-02',
        medicalClearanceBy: '00000000-0000-4000-8000-0000000000bb',
      });
      const [raw] = await db.dataSource.query(
        'SELECT "guardianName" FROM eligibility.donors WHERE id = $1',
        [created.id],
      );
      expect(raw.guardianName).not.toContain('Maria');
    });
  });

  describe('inaptidões temporárias', () => {
    it('findActive respeita as datas e o encerramento antecipado', async () => {
      const donor = await newDonor();
      const created = await unfitness.create(
        TemporaryUnfitness.draft({
          donorId: donor.id,
          reason: 'Tatuagem',
          category: UnfitnessCategory.CLINIC,
          startDate: '2026-09-01',
          expectedEndDate: '2026-12-01',
        }),
      );

      expect((await unfitness.findActive(donor.id, '2026-10-01'))?.id).toBe(created.id);
      expect(await unfitness.findActive(donor.id, '2026-12-02')).toBeNull();
      expect(await unfitness.findActive(donor.id, '2026-08-31')).toBeNull();

      created.end('2026-09-15', '2026-09-20');
      await unfitness.save(created);

      expect(await unfitness.findActive(donor.id, '2026-10-01')).toBeNull();
      expect((await unfitness.findActive(donor.id, '2026-09-14'))?.id).toBe(created.id);
      expect(await unfitness.findActive(donor.id, '2026-09-15')).toBeNull();
      expect((await unfitness.findByIdAndDonor(created.id, donor.id))?.actualEndDate).toBe(
        '2026-09-15',
      );
      expect(await unfitness.findByIdAndDonor(created.id, NOBODY)).toBeNull();
    });

    it('replaceReasons (LGPD) troca o motivo de todas as inaptidões do doador', async () => {
      const donor = await newDonor();
      for (const start of ['2026-01-01', '2026-02-01']) {
        await unfitness.create(
          TemporaryUnfitness.draft({
            donorId: donor.id,
            reason: 'Motivo identificante',
            category: UnfitnessCategory.CLINIC,
            startDate: start,
          }),
        );
      }

      await unfitness.replaceReasons(donor.id, '[removido]');

      const list = await unfitness.listByDonor(donor.id);
      expect(list.map((u) => u.reason)).toEqual(['[removido]', '[removido]']);
      expect(list.map((u) => u.startDate)).toEqual(['2026-02-01', '2026-01-01']);
    });
  });

  describe('avaliações e auditoria', () => {
    it('grava a avaliação com os motivos e lista por doador', async () => {
      const donor = await newDonor();
      await assessments.create({
        donorId: donor.id,
        appointmentId: null,
        result: EligibilityResult.TEMPORARY_UNFIT,
        reasons: [IneligibilityReason.INSUFFICIENT_WEIGHT],
        nextEligibilityDate: '2026-12-01',
        origin: AssessmentSource.DONOR_QUERY,
      });

      const [saved] = await assessments.listByDonor(donor.id);
      expect(saved.result).toBe(EligibilityResult.TEMPORARY_UNFIT);
      expect(saved.reasons).toEqual(['INSUFFICIENT_WEIGHT']);
      expect(saved.nextEligibilityDate).toBe('2026-12-01');
      expect(saved.notices).toEqual([]);
    });

    it('grava os avisos de uma avaliação apta', async () => {
      const donor = await newDonor();
      await assessments.create({
        donorId: donor.id,
        appointmentId: null,
        result: EligibilityResult.ELIGIBLE,
        reasons: [],
        notices: [AssessmentNotice.BRING_GUARDIAN_CONSENT],
        nextEligibilityDate: null,
        origin: AssessmentSource.DONOR_QUERY,
      });
      const [saved] = await assessments.listByDonor(donor.id);
      expect(saved.notices).toEqual(['BRING_GUARDIAN_CONSENT']);
    });

    it('registra a auditoria de acesso e respeita o limite da listagem', async () => {
      const donor = await newDonor();
      for (const action of [AuditAction.VIEW, AuditAction.UPDATE, AuditAction.EXPORT]) {
        await audit.create({
          donorId: donor.id,
          userId: null,
          userRole: Role.ADMIN,
          action,
        });
      }

      const all = await audit.listByDonor(donor.id, 10);
      expect(all).toHaveLength(3);
      expect(all[0]).toBeInstanceOf(AccessAudit);
      expect(await audit.listByDonor(donor.id, 2)).toHaveLength(2);
    });
  });
});
