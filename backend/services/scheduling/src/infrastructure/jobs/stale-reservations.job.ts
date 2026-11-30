import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ReleaseStaleReservationsUseCase } from '../../application/use-cases/appointment/release-stale-reservations.use-case';

export const STALE_RESERVATIONS_INTERVAL_MS = 60_000;

/** Gatilho periódico da liberação de reservas abandonadas (desligável com STALE_RESERVATIONS_JOB_ENABLED=false). */
@Injectable()
export class StaleReservationsJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(StaleReservationsJob.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly release: ReleaseStaleReservationsUseCase,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get<string>('STALE_RESERVATIONS_JOB_ENABLED', 'true') === 'false') return;
    this.timer = setInterval(() => void this.tick(), STALE_RESERVATIONS_INTERVAL_MS);
    this.timer.unref();
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.release.execute();
    } catch (err) {
      this.logger.warn(`Falha ao liberar reservas abandonadas: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
