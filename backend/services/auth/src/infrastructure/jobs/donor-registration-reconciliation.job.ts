import { Injectable, OnApplicationBootstrap, OnModuleDestroy, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ReconcileDonorRegistrationsUseCase } from '../../application/use-cases/reconcile-donor-registrations.use-case';

export const DONOR_RECONCILIATION_INTERVAL_MS = 60_000;

/** Gatilho periódico da reconciliação de cadastros (desligável com DONOR_RECONCILIATION_ENABLED=false). */
@Injectable()
export class DonorRegistrationReconciliationJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(DonorRegistrationReconciliationJob.name);
  private timer?: NodeJS.Timeout;
  /** Uma rodada lenta não se sobrepõe à seguinte. */
  private running = false;

  constructor(
    private readonly reconcile: ReconcileDonorRegistrationsUseCase,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get<string>('DONOR_RECONCILIATION_ENABLED', 'true') === 'false') return;
    this.timer = setInterval(() => void this.tick(), DONOR_RECONCILIATION_INTERVAL_MS);
    this.timer.unref();
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.reconcile.execute();
    } catch (err) {
      this.logger.warn(`Falha na reconciliação de cadastros: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
