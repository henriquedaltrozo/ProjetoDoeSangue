import { EndTemporaryUnfitnessInput } from '../../../application/dto';
import { IsCalendarDate, IsOmittable } from '@shared/presentation/http';

/** Encerra antecipadamente um período de inaptidão temporária ainda em aberto (actualEndDate nula). */
export class EndTemporaryUnfitnessDto implements EndTemporaryUnfitnessInput {
  @IsOmittable()
  @IsCalendarDate()
  actualEndDate?: string;
}
