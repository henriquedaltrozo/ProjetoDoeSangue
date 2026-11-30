import { ValidateIf } from 'class-validator';

/**
 * Campo que pode faltar, mas não pode ser `null`: diferente de `IsOptional`, que também pula a validação
 * de `null` e o deixaria chegar ao domínio. Com `null`, as demais validações do campo o recusam (400).
 */
export const IsOmittable = (): PropertyDecorator =>
  ValidateIf((_object, value) => value !== undefined);
