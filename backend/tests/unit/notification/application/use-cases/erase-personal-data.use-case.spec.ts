import {
  ERASED_MARKER,
  ErasePersonalDataUseCase,
} from '@src/application/use-cases/erase-personal-data.use-case';

describe('ErasePersonalDataUseCase', () => {
  it('apaga destinatário e texto dos envios do titular, pelo usuário e pelo doador', async () => {
    const logs = {
      save: jest.fn(),
      wasSent: jest.fn(),
      erasePersonalData: jest.fn().mockResolvedValue(3),
      purgeOlderThan: jest.fn(),
      listPage: jest.fn(),
      isErased: jest.fn(),
      recipientIndexesOf: jest.fn().mockResolvedValue(['idx-antigo', 'idx-atual']),
    };
    const suppression = {
      reasonFor: jest.fn(),
      add: jest.fn(),
      remove: jest.fn(),
      list: jest.fn(),
      removeByIndexes: jest.fn().mockResolvedValue(1),
    };
    const logger = { warn: jest.fn(), error: jest.fn() };

    await new ErasePersonalDataUseCase(logs, logger, suppression).execute({
      userId: 'u1',
      donorId: 'd1',
      emailIndexes: ['idx-atual', 'idx-pendente'],
    });

    expect(suppression.removeByIndexes).toHaveBeenCalledWith([
      'idx-atual',
      'idx-pendente',
      'idx-antigo',
    ]);
    expect(suppression.removeByIndexes.mock.invocationCallOrder[0]).toBeLessThan(
      logs.erasePersonalData.mock.invocationCallOrder[0],
    );

    expect(logs.erasePersonalData).toHaveBeenCalledWith('u1', 'd1', ERASED_MARKER);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('3 registro'),
      expect.any(String),
    );
  });
});
