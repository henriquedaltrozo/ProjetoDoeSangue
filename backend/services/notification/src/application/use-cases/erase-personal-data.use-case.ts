import type { ErasePersonalDataJobPayload } from '@shared/application/messaging';
import { LOGGER, type LoggerPort } from '@shared/application/ports';
import {
  NOTIFICATION_LOG_REPOSITORY,
  type NotificationLogRepository,
} from '../ports/notification-log.repository';
import { SUPPRESSION_LIST, type SuppressionList } from '../ports/suppression-list.port';

/** O que fica no lugar do destinatário e do texto dos e-mails do titular. */
export const ERASED_MARKER = '[removido a pedido do titular]';

/**
 * [LGPD] Parte da exclusão de conta: apaga destinatário e texto dos e-mails já enviados ao titular.
 * Os endereços dele também saem da lista de bloqueados (antes, porque os registros dizem quais são).
 * O registro de envio continua (tipo, data, status), sem identificar a pessoa. Idempotente.
 */
export class ErasePersonalDataUseCase {
  static readonly inject = [NOTIFICATION_LOG_REPOSITORY, LOGGER, SUPPRESSION_LIST] as const;

  constructor(
    private readonly logs: NotificationLogRepository,
    private readonly logger: LoggerPort,
    private readonly suppression: SuppressionList,
  ) {}

  async execute({ userId, donorId, emailIndexes }: ErasePersonalDataJobPayload): Promise<void> {
    const sentTo = await this.logs.recipientIndexesOf(userId, donorId);
    await this.suppression.removeByIndexes([...new Set([...(emailIndexes ?? []), ...sentTo])]);
    const erased = await this.logs.erasePersonalData(userId, donorId, ERASED_MARKER);
    this.logger.warn(
      `Dados pessoais removidos de ${erased} registro(s) de envio (usuário ${userId}).`,
      ErasePersonalDataUseCase.name,
    );
  }
}
