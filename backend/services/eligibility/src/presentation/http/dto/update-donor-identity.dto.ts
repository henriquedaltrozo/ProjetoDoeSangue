import { IsOmittable } from '@shared/presentation/http';
import type { UpdateDonorIdentityInput } from '@shared/application/dto';
import { IsBoolean, IsEmail, IsString, Length } from 'class-validator';

/** [interno] Nome e e-mail repassados pelo auth-service. */
export class UpdateDonorIdentityDto implements UpdateDonorIdentityInput {
  @IsOmittable()
  @IsString()
  @Length(3, 150)
  completeName?: string;

  @IsOmittable()
  @IsEmail()
  email?: string;

  @IsOmittable()
  @IsBoolean()
  emailVerified?: boolean;
}
