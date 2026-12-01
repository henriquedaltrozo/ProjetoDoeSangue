import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { IsCpf, isValidCpf } from '@src/presentation/http/is-cpf.decorator';

class Body {
  @IsCpf()
  cpf: string;
}

const errorsFor = (cpf: unknown) => validateSync(plainToInstance(Body, { cpf }));

describe('IsCpf', () => {
  it.each(['52998224725', '11144477735', '03765157082'])('aceita o CPF válido %s', (cpf) => {
    expect(isValidCpf(cpf)).toBe(true);
    expect(errorsFor(cpf)).toHaveLength(0);
  });

  it.each([
    ['dígito verificador errado', '52998224726'],
    ['sequência repetida', '11111111111'],
    ['só zeros', '00000000000'],
    ['dígitos sem verificação', '12345678901'],
    ['com máscara', '529.982.247-25'],
    ['curto', '5299822472'],
    ['não é texto', 52998224725],
  ])('recusa %s', (_, cpf) => {
    expect(isValidCpf(cpf)).toBe(false);
    expect(errorsFor(cpf)).toHaveLength(1);
  });
});
