import { ApiProperty } from '@nestjs/swagger';
import { IsEmail } from 'class-validator';

export class ForgotPasswordDto {
  @ApiProperty()
  @IsEmail()
  email: string;
}

export class ForgotPasswordResponseDto {
  @ApiProperty()
  message: string;

  @ApiProperty({
    required: false,
    description:
      'Token de redefinição, em texto puro - só presente quando o e-mail existe, nenhum ' +
      'provedor SMTP real está configurado (SMTP_HOST), o serviço não está em produção e ' +
      'EXPOSE_RESET_TOKEN=true (testes/demonstração). Sem SMTP nos demais casos, o link vai só ' +
      'para o log do auth-service; com SMTP, vai por e-mail.',
  })
  resetToken?: string;
}
