import { ValidateBy, type ValidationOptions } from 'class-validator';

/** Dígito verificador do CPF calculado sobre os primeiros `length` dígitos (9 para o 1º, 10 para o 2º). */
function checkDigit(digits: number[], length: number): number {
  let sum = 0;
  for (let i = 0; i < length; i++) {
    sum += digits[i] * (length + 1 - i);
  }
  const remainder = sum % 11;
  return remainder < 2 ? 0 : 11 - remainder;
}

/**
 * CPF de 11 dígitos (sem pontuação) com os dois dígitos verificadores corretos. Sequências repetidas
 * (ex.: 11111111111) passam na conta, mas não são CPFs válidos. Mesma regra do front
 * (frontend/src/shared/lib/cpf.ts).
 */
export function isValidCpf(cpf: unknown): boolean {
  if (typeof cpf !== 'string' || !/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) {
    return false;
  }
  const digits = [...cpf].map(Number);
  return checkDigit(digits, 9) === digits[9] && checkDigit(digits, 10) === digits[10];
}

/**
 * Valida o CPF informado pelo usuário (cadastro e perfil). A rota interna de criação de doador
 * continua aceitando só o formato: ela recebe o que o auth-service já validou e é usada pelos
 * scripts de medição com CPFs gerados.
 */
export function IsCpf(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isCpf',
      validator: {
        validate: (value: unknown) => isValidCpf(value),
        defaultMessage: () =>
          'CPF inválido: informe os 11 dígitos, sem máscara, e confira os números digitados.',
      },
    },
    options,
  );
}
