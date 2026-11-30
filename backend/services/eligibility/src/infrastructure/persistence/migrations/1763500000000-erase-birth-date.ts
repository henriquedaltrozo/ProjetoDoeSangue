import type { MigrationInterface, QueryRunner } from 'typeorm';
import { encryptValue } from '@shared/infrastructure/persistence';

const DONORS = '"eligibility"."donors"';

/**
 * [LGPD] A exclusão da conta passa a apagar a data de nascimento: a coluna aceita nulo, e os doadores já
 * anonimizados perdem a deles. Desfazer não recupera as datas: elas viram um valor fixo.
 */
export class EraseBirthDate1763500000000 implements MigrationInterface {
  name = 'EraseBirthDate1763500000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE ${DONORS} ALTER COLUMN "birthDate" DROP NOT NULL`);
    await queryRunner.query(`UPDATE ${DONORS} SET "birthDate" = NULL WHERE "active" = false`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`UPDATE ${DONORS} SET "birthDate" = $1 WHERE "birthDate" IS NULL`, [
      encryptValue('1900-01-01'),
    ]);
    await queryRunner.query(`ALTER TABLE ${DONORS} ALTER COLUMN "birthDate" SET NOT NULL`);
  }
}
