import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Conferência do termo do responsável (menor de 18 anos) no check-in: quando e por qual admin. */
export class GuardianConsentCheck1763400000000 implements MigrationInterface {
  name = 'GuardianConsentCheck1763400000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "scheduling"."appointments" ADD "guardianConsentCheckedAt" TIMESTAMP WITH TIME ZONE',
    );
    await queryRunner.query(
      'ALTER TABLE "scheduling"."appointments" ADD "guardianConsentCheckedBy" uuid',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "scheduling"."appointments" DROP COLUMN "guardianConsentCheckedBy"',
    );
    await queryRunner.query(
      'ALTER TABLE "scheduling"."appointments" DROP COLUMN "guardianConsentCheckedAt"',
    );
  }
}
