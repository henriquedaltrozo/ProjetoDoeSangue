import { decryptValue } from '@shared/infrastructure/persistence';
import type { MigrationInterface, QueryRunner } from 'typeorm';

const DONORS = '"eligibility"."donors"';

/**
 * O limite de idade da Portaria GM/MS nº 11.685/2026 (art. 39, § 3º) é só da primeira doação: a declaração
 * "já doou antes dos 60" passa a ser "já doou alguma vez". O "sim" continua valendo; o "não" respondia a
 * outra pergunta (quem doou só depois dos 60 também respondia "não"), então volta a "não respondeu".
 */
export class RenameHasDonated1763600000000 implements MigrationInterface {
  name = 'RenameHasDonated1763600000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE ${DONORS} RENAME COLUMN "donatedBefore60" TO "hasDonated"`,
    );
    const rows: { id: string; hasDonated: string }[] = await queryRunner.query(
      `SELECT id, "hasDonated" FROM ${DONORS} WHERE "hasDonated" IS NOT NULL`,
    );
    for (const row of rows) {
      if (decryptValue(row.hasDonated) === 'true') continue;
      await queryRunner.query(`UPDATE ${DONORS} SET "hasDonated" = NULL WHERE id = $1`, [row.id]);
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE ${DONORS} RENAME COLUMN "hasDonated" TO "donatedBefore60"`,
    );
  }
}
