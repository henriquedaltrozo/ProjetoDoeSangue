import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DonorDeclarationsDto } from '@shared/presentation/http';

const errorsOf = async (body: object) =>
  (await validate(plainToInstance(DonorDeclarationsDto, body))).map((e) => e.property);

describe('IsOmittable', () => {
  it('aceita o campo ausente', async () => {
    expect(await errorsOf({})).toEqual([]);
  });

  it('valida o campo presente', async () => {
    expect(await errorsOf({ guardianName: 'Maria Responsável', guardianConsent: true })).toEqual(
      [],
    );
    expect(await errorsOf({ guardianName: 'x' })).toEqual(['guardianName']);
  });

  it.each(['guardianName', 'guardianConsent', 'donatedBefore60', 'regularDonor'])(
    'recusa null em %s',
    async (field) => {
      expect(await errorsOf({ [field]: null })).toEqual([field]);
    },
  );
});
