import { bloodTypeIndex, decryptValue, encryptValue } from '@shared/infrastructure/persistence';
import type { MigrationInterface, QueryRunner } from 'typeorm';

const S = '"eligibility"';
const DONORS = `${S}."donors"`;
const UNFITNESS = `${S}."temporary_unfitness"`;
const ASSESSMENTS = `${S}."eligibility_assessments"`;
const GCM = 'gcm:';

/** Colunas que passam a guardar o valor cifrado, por tabela. */
const ENCRYPTED: Record<string, string[]> = {
  [DONORS]: [
    'sex',
    'lastDonationAt',
    'donationDates',
    'permanentUnfit',
    'guardianConsentDeclared',
    'donatedBefore60',
    'regularDonorDeclared',
    'medicalClearanceAt',
  ],
  [UNFITNESS]: ['category', 'startDate', 'expectedEndDate', 'actualEndDate'],
  [ASSESSMENTS]: ['result', 'reasons', 'notices', 'nextEligibilityDate'],
};

/**
 * Cifra em repouso (AES-256-GCM, IV aleatório) os dados de saúde e de histórico que ainda ficavam em
 * claro: sexo, datas de doação, inaptidão definitiva, declarações do doador e avaliação médica;
 * categoria e datas das inaptidões temporárias; resultado, motivos, avisos e próxima data das
 * avaliações. As colunas viram `text` e os valores existentes são regravados cifrados (rodar de novo
 * não repete o trabalho: valores `gcm:` são pulados).
 *
 * O tipo sanguíneo, que usava IV determinístico para permitir o filtro das campanhas urgentes, passa
 * a usar IV aleatório, e o filtro passa a usar um índice cego (`bloodTypeIndex`, HMAC). Como as datas
 * das inaptidões ficam cifradas, o filtro "em vigor na data" sai do SQL e vai para o código
 * (TemporaryUnfitness#isActiveAt), e o índice de `lastDonationAt`, que nenhuma consulta usava, sai.
 * Precisa de DATA_ENCRYPTION_KEY, como o próprio serviço.
 */
export class EncryptHealthData1763300000000 implements MigrationInterface {
  name = 'EncryptHealthData1763300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS ${S}."IDX_b1f955a4e4fdbad367f9a27a23"`);
    await queryRunner.query(
      `ALTER TABLE ${DONORS}
         ALTER COLUMN "donationDates" DROP DEFAULT,
         ALTER COLUMN "permanentUnfit" DROP DEFAULT,
         ALTER COLUMN "guardianConsentDeclared" DROP DEFAULT,
         ALTER COLUMN "regularDonorDeclared" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE ${DONORS}
         ALTER COLUMN "sex" TYPE text USING "sex"::text,
         ALTER COLUMN "lastDonationAt" TYPE text USING to_char("lastDonationAt", 'YYYY-MM-DD'),
         ALTER COLUMN "donationDates" TYPE text USING "donationDates"::text,
         ALTER COLUMN "permanentUnfit" TYPE text USING "permanentUnfit"::text,
         ALTER COLUMN "guardianConsentDeclared" TYPE text USING "guardianConsentDeclared"::text,
         ALTER COLUMN "donatedBefore60" TYPE text USING "donatedBefore60"::text,
         ALTER COLUMN "regularDonorDeclared" TYPE text USING "regularDonorDeclared"::text,
         ALTER COLUMN "medicalClearanceAt" TYPE text USING to_char("medicalClearanceAt", 'YYYY-MM-DD')`,
    );
    await queryRunner.query(`DROP TYPE ${S}."donors_sex_enum"`);

    await queryRunner.query(
      `ALTER TABLE ${UNFITNESS}
         ALTER COLUMN "category" TYPE text USING "category"::text,
         ALTER COLUMN "startDate" TYPE text USING to_char("startDate", 'YYYY-MM-DD'),
         ALTER COLUMN "expectedEndDate" TYPE text USING to_char("expectedEndDate", 'YYYY-MM-DD'),
         ALTER COLUMN "actualEndDate" TYPE text USING to_char("actualEndDate", 'YYYY-MM-DD')`,
    );
    await queryRunner.query(`DROP TYPE ${S}."temporary_unfitness_category_enum"`);

    await queryRunner.query(
      `ALTER TABLE ${ASSESSMENTS}
         ALTER COLUMN "reasons" DROP DEFAULT,
         ALTER COLUMN "notices" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE ${ASSESSMENTS}
         ALTER COLUMN "result" TYPE text USING "result"::text,
         ALTER COLUMN "reasons" TYPE text USING "reasons"::text,
         ALTER COLUMN "notices" TYPE text USING "notices"::text,
         ALTER COLUMN "nextEligibilityDate" TYPE text USING to_char("nextEligibilityDate", 'YYYY-MM-DD')`,
    );
    await queryRunner.query(`DROP TYPE ${S}."eligibility_assessments_result_enum"`);

    for (const [table, columns] of Object.entries(ENCRYPTED)) {
      await rewrite(queryRunner, table, columns, (v) => (v.startsWith(GCM) ? v : encryptValue(v)));
    }

    await queryRunner.query(
      `ALTER TABLE ${DONORS} ADD COLUMN IF NOT EXISTS "bloodTypeIndex" character varying(64)`,
    );
    const donors: { id: string; bloodType: string | null }[] = await queryRunner.query(
      `SELECT id, "bloodType" FROM ${DONORS} WHERE "bloodType" IS NOT NULL`,
    );
    for (const { id, bloodType } of donors) {
      const plain = decryptValue(bloodType as string);
      await queryRunner.query(
        `UPDATE ${DONORS} SET "bloodType" = $1, "bloodTypeIndex" = $2 WHERE id = $3`,
        [encryptValue(plain), bloodTypeIndex(plain), id],
      );
    }
    await queryRunner.query(
      `CREATE INDEX "IDX_donors_blood_type_index" ON ${DONORS} ("bloodTypeIndex")`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX ${S}."IDX_donors_blood_type_index"`);
    const donors: { id: string; bloodType: string | null }[] = await queryRunner.query(
      `SELECT id, "bloodType" FROM ${DONORS} WHERE "bloodType" IS NOT NULL`,
    );
    for (const { id, bloodType } of donors) {
      await queryRunner.query(`UPDATE ${DONORS} SET "bloodType" = $1 WHERE id = $2`, [
        encryptValue(decryptValue(bloodType as string), true),
        id,
      ]);
    }
    await queryRunner.query(`ALTER TABLE ${DONORS} DROP COLUMN "bloodTypeIndex"`);

    for (const [table, columns] of Object.entries(ENCRYPTED)) {
      await rewrite(queryRunner, table, columns, (v) => (v.startsWith(GCM) ? decryptValue(v) : v));
    }

    await queryRunner.query(
      `CREATE TYPE ${S}."eligibility_assessments_result_enum" AS ENUM('ELIGIBLE', 'TEMPORARY_UNFIT', 'PERMANENT_UNFIT')`,
    );
    await queryRunner.query(
      `ALTER TABLE ${ASSESSMENTS}
         ALTER COLUMN "result" TYPE ${S}."eligibility_assessments_result_enum" USING "result"::${S}."eligibility_assessments_result_enum",
         ALTER COLUMN "reasons" TYPE jsonb USING "reasons"::jsonb,
         ALTER COLUMN "notices" TYPE jsonb USING "notices"::jsonb,
         ALTER COLUMN "nextEligibilityDate" TYPE date USING "nextEligibilityDate"::date`,
    );
    await queryRunner.query(
      `ALTER TABLE ${ASSESSMENTS}
         ALTER COLUMN "reasons" SET DEFAULT '[]',
         ALTER COLUMN "notices" SET DEFAULT '[]'`,
    );

    await queryRunner.query(
      `CREATE TYPE ${S}."temporary_unfitness_category_enum" AS ENUM('CLINIC', 'BEHAVIORAL', 'LABORATORY', 'OTHER')`,
    );
    await queryRunner.query(
      `ALTER TABLE ${UNFITNESS}
         ALTER COLUMN "category" TYPE ${S}."temporary_unfitness_category_enum" USING "category"::${S}."temporary_unfitness_category_enum",
         ALTER COLUMN "startDate" TYPE date USING "startDate"::date,
         ALTER COLUMN "expectedEndDate" TYPE date USING "expectedEndDate"::date,
         ALTER COLUMN "actualEndDate" TYPE date USING "actualEndDate"::date`,
    );

    await queryRunner.query(`CREATE TYPE ${S}."donors_sex_enum" AS ENUM('M', 'F')`);
    await queryRunner.query(
      `ALTER TABLE ${DONORS}
         ALTER COLUMN "sex" TYPE ${S}."donors_sex_enum" USING "sex"::${S}."donors_sex_enum",
         ALTER COLUMN "lastDonationAt" TYPE date USING "lastDonationAt"::date,
         ALTER COLUMN "donationDates" TYPE jsonb USING "donationDates"::jsonb,
         ALTER COLUMN "permanentUnfit" TYPE boolean USING "permanentUnfit"::boolean,
         ALTER COLUMN "guardianConsentDeclared" TYPE boolean USING "guardianConsentDeclared"::boolean,
         ALTER COLUMN "donatedBefore60" TYPE boolean USING "donatedBefore60"::boolean,
         ALTER COLUMN "regularDonorDeclared" TYPE boolean USING "regularDonorDeclared"::boolean,
         ALTER COLUMN "medicalClearanceAt" TYPE date USING "medicalClearanceAt"::date`,
    );
    await queryRunner.query(
      `ALTER TABLE ${DONORS}
         ALTER COLUMN "donationDates" SET DEFAULT '[]',
         ALTER COLUMN "permanentUnfit" SET DEFAULT false,
         ALTER COLUMN "guardianConsentDeclared" SET DEFAULT false,
         ALTER COLUMN "regularDonorDeclared" SET DEFAULT false`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_b1f955a4e4fdbad367f9a27a23" ON ${DONORS} ("lastDonationAt")`,
    );
  }
}

/** Regrava, linha a linha, os valores não nulos das colunas com `transform`. */
async function rewrite(
  queryRunner: QueryRunner,
  table: string,
  columns: string[],
  transform: (value: string) => string,
): Promise<void> {
  const list = columns.map((c) => `"${c}"`).join(', ');
  const rows: Record<string, string | null>[] = await queryRunner.query(
    `SELECT id, ${list} FROM ${table}`,
  );
  for (const row of rows) {
    const values = columns.map((c) => (row[c] === null ? null : transform(row[c] as string)));
    if (values.every((v, i) => v === row[columns[i]])) continue;
    const set = columns.map((c, i) => `"${c}" = $${i + 1}`).join(', ');
    await queryRunner.query(`UPDATE ${table} SET ${set} WHERE id = $${columns.length + 1}`, [
      ...values,
      row.id,
    ]);
  }
}
