import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateDonorDto } from '@src/presentation/http/dto/update-donor.dto';

const errorsOf = async (body: object) =>
  (await validate(plainToInstance(UpdateDonorDto, body))).map((e) => e.property);

describe('UpdateDonorDto', () => {
  it.each([
    'cpf',
    'birthDate',
    'sex',
    'weightKg',
    'bloodType',
    'lastDonationDate',
    'receiveAlerts',
    'guardianName',
  ])('recusa null em %s', async (field) => {
    expect(await errorsOf({ [field]: null })).toEqual([field]);
  });

  it('aceita null só no telefone, que apaga o número', async () => {
    expect(await errorsOf({ phone: null })).toEqual([]);
  });

  it('aceita o corpo sem nenhum campo', async () => {
    expect(await errorsOf({})).toEqual([]);
  });
});
