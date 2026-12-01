import { AppointmentStatus } from '@src/domain/enums';
import {
  ReleaseStaleReservationsUseCase,
  STALE_RESERVATION_MS,
} from '@src/application/use-cases/appointment/release-stale-reservations.use-case';
import {
  FakeAppointmentRepository,
  FakeAvailabilityCache,
  FakeClock,
  createLogger,
} from '@test/support/fakes';
import { NOW, oneAppointment } from '@test/support/builders';

describe('ReleaseStaleReservationsUseCase', () => {
  const ago = (ms: number) => new Date(NOW.getTime() - ms);

  function build() {
    const appointments = new FakeAppointmentRepository();
    const cache = new FakeAvailabilityCache();
    const logger = createLogger();
    const useCase = new ReleaseStaleReservationsUseCase(
      appointments,
      cache,
      new FakeClock(),
      logger,
    );
    return { appointments, cache, logger, useCase };
  }

  it('libera a reserva que ficou em SCHEDULED além do prazo e invalida o cache do dia', async () => {
    const { appointments, cache, logger, useCase } = build();
    const stale = oneAppointment({
      id: 'presa',
      status: AppointmentStatus.SCHEDULED,
      createdAt: ago(STALE_RESERVATION_MS + 1),
    });
    appointments.appointments.set(stale.id, stale);

    expect(await useCase.execute()).toBe(1);
    expect(appointments.appointments.has('presa')).toBe(false);
    expect(cache.invalidations).toHaveLength(1);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('não mexe numa reserva recente (a avaliação ainda pode voltar) nem nas já avaliadas', async () => {
    const { appointments, cache, logger, useCase } = build();
    appointments.appointments.set(
      'recente',
      oneAppointment({
        id: 'recente',
        status: AppointmentStatus.SCHEDULED,
        createdAt: ago(60_000),
      }),
    );
    appointments.appointments.set(
      'avaliada',
      oneAppointment({ id: 'avaliada', createdAt: ago(STALE_RESERVATION_MS * 10) }),
    );

    expect(await useCase.execute()).toBe(0);
    expect([...appointments.appointments.keys()].sort()).toEqual(['avaliada', 'recente']);
    expect(cache.invalidations).toEqual([]);
    expect(logger.warn).not.toHaveBeenCalled();
  });
});
