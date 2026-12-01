import { IsOmittable } from '@shared/presentation/http';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsString, Length, MaxLength } from 'class-validator';

/** Troca de nome e/ou e-mail da própria conta. Trocar o e-mail exige a senha atual. */
export class UpdateMeDto {
  @ApiPropertyOptional()
  @IsOmittable()
  @IsString()
  @Length(3, 150)
  name?: string;

  @ApiPropertyOptional()
  @IsOmittable()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ description: 'Senha atual; obrigatória para trocar o e-mail' })
  @IsOmittable()
  @IsString()
  @MaxLength(200)
  currentPassword?: string;
}
