import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';

export class CheckinDto {
  @ApiPropertyOptional({
    description:
      'Menor de 18 anos: a equipe conferiu o termo assinado pelo responsável legal, apresentado na ' +
      'unidade. Obrigatório (true) quando a reavaliação do dia traz o aviso BRING_GUARDIAN_CONSENT.',
  })
  @IsOptional()
  @IsBoolean()
  guardianConsentChecked?: boolean;
}
