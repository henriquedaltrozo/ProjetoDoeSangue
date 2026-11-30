import {
  APPOINTMENT_REPOSITORY,
  AVAILABILITY_CACHE,
  AppointmentRepository,
  AvailabilityCache,
  CLOCK,
  Clock,
  LOGGER,
  LoggerPort,
} from '../../ports';

/**
 * Idade a partir da qual uma reserva ainda em SCHEDULED é considerada abandonada. A avaliação de
 * elegibilidade é uma chamada HTTP de no máximo alguns segundos (timeout de 5 s): uma reserva com
 * minutos de vida nesse estado não vai mais receber o resultado.
 */
export const STALE_RESERVATION_MS = 5 * 60_000;

/**
 * Libera as reservas abandonadas: o agendamento nasce SCHEDULED (já ocupando a vaga e contando como
 * o agendamento em aberto do doador) e só muda de estado quando a avaliação de elegibilidade volta.
 * Se o processo cair nesse meio-tempo, ou se a gravação do resultado falhar, a reserva ficaria presa:
 * a vaga continuaria ocupada e o doador não conseguiria agendar de novo. Devolve quantas liberou.
 */
export class ReleaseStaleReservationsUseCase {
  static readonly inject = [APPOINTMENT_REPOSITORY, AVAILABILITY_CACHE, CLOCK, LOGGER] as const;

  constructor(
    private readonly appointments: AppointmentRepository,
    private readonly cache: AvailabilityCache,
    private readonly clock: Clock,
    private readonly logger: LoggerPort,
  ) {}

  async execute(): Promise<number> {
    const limit = new Date(this.clock.now().getTime() - STALE_RESERVATION_MS);
    const released = await this.appointments.removeStaleScheduled(limit);
    for (const appointment of released) {
      await this.cache.invalidateDay(appointment.collectionUnitId, appointment.dateTime);
    }
    if (released.length > 0) {
      this.logger.warn(
        `${released.length} reserva(s) sem resultado da avaliação de elegibilidade liberada(s).`,
        ReleaseStaleReservationsUseCase.name,
      );
    }
    return released.length;
  }
}
