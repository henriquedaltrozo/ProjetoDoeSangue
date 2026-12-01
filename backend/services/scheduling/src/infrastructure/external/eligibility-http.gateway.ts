import type { BloodType } from '@shared/domain/enums';
import type {
  AssessEligibilityInput,
  DonorContactOutput,
  DonorOutput,
  DonorRecipientOutput,
  EligibilityAssessmentOutput,
} from '@shared/application/dto';
import {
  type InternalRequest,
  InternalHttpClient,
  RemoteCallError,
} from '@shared/infrastructure/http';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ConflictError,
  DependencyUnavailableError,
  InvalidEntryError,
  NotFoundError,
} from '../../application/errors';
import type { EligibilityGateway } from '../../application/ports';

/**
 * Chamadas do scheduling-service ao eligibility-service, com a credencial interna do serviço.
 * Qualquer falha do serviço remoto vira DependencyUnavailableError.
 */
@Injectable()
export class EligibilityHttpGateway implements EligibilityGateway {
  private readonly logger = new Logger(EligibilityHttpGateway.name);

  constructor(
    private readonly http: InternalHttpClient,
    private readonly config: ConfigService,
  ) {}

  /**
   * Doador inexistente (404), dados recusados (400) e conta excluída (409) são respostas do
   * eligibility, não falhas dele: viram NotFoundError, InvalidEntryError e ConflictError, para quem agenda ver o motivo em vez de "indisponível".
   */
  async assessInternal(dto: AssessEligibilityInput): Promise<EligibilityAssessmentOutput> {
    try {
      return await this.http.send<EligibilityAssessmentOutput>({
        method: 'POST',
        url: this.url('/eligibility/internal/assess'),
        data: dto,
        as: 'service',
      });
    } catch (err) {
      if (err instanceof RemoteCallError && err.status === 404) {
        throw new NotFoundError(err.remoteMessage ?? 'Doador não encontrado.');
      }
      if (err instanceof RemoteCallError && err.status === 400) {
        throw new InvalidEntryError(err.remoteMessage ?? 'Dados da avaliação inválidos.');
      }
      if (err instanceof RemoteCallError && err.status === 409) {
        throw new ConflictError(err.remoteMessage ?? 'O doador não pode ser avaliado.');
      }
      throw this.unavailable(err, 'avaliar elegibilidade (interno)');
    }
  }

  completeDonation(donorId: string, donationDate?: string): Promise<DonorOutput> {
    return this.call('registrar doação concluída', {
      method: 'POST',
      url: this.url(`/donors/${donorId}/donations/complete`),
      data: donationDate ? { donationDate } : {},
      as: 'service',
    });
  }

  listContactsByBloodType(bloodType?: BloodType): Promise<DonorContactOutput[]> {
    return this.call('listar contatos de doadores', {
      method: 'GET',
      url: this.url('/donors/internal/contacts'),
      params: bloodType ? { bloodType } : undefined,
      as: 'service',
    });
  }

  async findDonorContact(donorId: string): Promise<DonorRecipientOutput | null> {
    try {
      return await this.http.send<DonorRecipientOutput>({
        method: 'GET',
        url: this.url(`/donors/internal/${donorId}/contact`),
        as: 'service',
      });
    } catch (err) {
      if (err instanceof RemoteCallError && err.status === 404) return null;
      if (!(err instanceof RemoteCallError)) throw err;
      this.logger.error(`Falha ao buscar contato do doador no eligibility-service: ${err.message}`);
      throw new DependencyUnavailableError(
        'Não foi possível concluir a operação com o serviço de elegibilidade (buscar contato do doador).',
      );
    }
  }

  private url(path: string): string {
    return `${this.config.getOrThrow<string>('ELIGIBILITY_SERVICE_URL')}${path}`;
  }

  /** Executa a chamada; falha do serviço remoto vira DependencyUnavailableError, outros erros passam intactos. */
  private async call<T>(action: string, request: InternalRequest): Promise<T> {
    try {
      return await this.http.send<T>(request);
    } catch (err) {
      throw this.unavailable(err, action);
    }
  }

  /** Falha do serviço remoto vira DependencyUnavailableError; outros erros passam intactos. */
  private unavailable(err: unknown, action: string): unknown {
    if (!(err instanceof RemoteCallError)) return err;
    this.logger.error(`Falha ao ${action} no eligibility-service: ${err.message}`);
    return new DependencyUnavailableError(
      `Não foi possível concluir a operação com o serviço de elegibilidade (${action}).`,
    );
  }
}
