import { encryptValue } from '@shared/infrastructure/persistence';
import type { MigrationInterface, QueryRunner } from 'typeorm';

const DONORS = '"eligibility"."donors"';

/**
 * A exceção do art. 39, § 5º (doador de repetição com mais de 70 anos, após avaliação médica) deixa de
 * ser tratada, como as demais exceções da norma: a declaração de doador regular e a avaliação médica
 * são apagadas. Desfazer recria as colunas, sem os dados.
 */
export class DropMedicalClearance1763700000000 implements MigrationInterface {
  name = 'DropMedicalClearance1763700000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE ${DONORS}
         DROP COLUMN "regularDonorDeclared",
         DROP COLUMN "medicalClearanceAt",
         DROP COLUMN "medicalClearanceBy"`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE ${DONORS}
         ADD "regularDonorDeclared" text,
         ADD "medicalClearanceAt" text,
         ADD "medicalClearanceBy" uuid`,
    );
    const rows: { id: string }[] = await queryRunner.query(`SELECT id FROM ${DONORS}`);
    for (const { id } of rows) {
      await queryRunner.query(`UPDATE ${DONORS} SET "regularDonorDeclared" = $1 WHERE id = $2`, [
        encryptValue('false'),
        id,
      ]);
    }
    await queryRunner.query(
      `ALTER TABLE ${DONORS} ALTER COLUMN "regularDonorDeclared" SET NOT NULL`,
    );
  }
}
