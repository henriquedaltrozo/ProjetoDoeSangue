import type { MigrationInterface, QueryRunner } from 'typeorm';
import { decryptValue, encryptValue } from '@shared/infrastructure/persistence';

const APPOINTMENTS = '"scheduling"."appointments"';

/**
 * Cifra em repouso o motivo do cancelamento (texto livre do doador) e o tira dos eventos do outbox, que
 * passam a lê-lo do agendamento. Rodar de novo não repete o trabalho: valores `gcm:` são pulados.
 * Desfazer decifra os motivos, mas não os devolve aos eventos. Precisa de DATA_ENCRYPTION_KEY.
 */
export class EncryptCancellationReason1763500000000 implements MigrationInterface {
  name = 'EncryptCancellationReason1763500000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await rewrite(queryRunner, (v) => (v.startsWith('gcm:') ? v : encryptValue(v)));
    await queryRunner.query(
      `UPDATE "scheduling"."outbox_events" SET "payload" = "payload" - 'reason' WHERE "type" = 'APPOINTMENT_CANCELED'`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await rewrite(queryRunner, (v) => (v.startsWith('gcm:') ? decryptValue(v) : v));
  }
}

async function rewrite(
  queryRunner: QueryRunner,
  transform: (value: string) => string,
): Promise<void> {
  const rows: { id: string; cancellationReason: string }[] = await queryRunner.query(
    `SELECT id, "cancellationReason" FROM ${APPOINTMENTS} WHERE "cancellationReason" IS NOT NULL`,
  );
  for (const { id, cancellationReason } of rows) {
    await queryRunner.query(`UPDATE ${APPOINTMENTS} SET "cancellationReason" = $1 WHERE id = $2`, [
      transform(cancellationReason),
      id,
    ]);
  }
}
