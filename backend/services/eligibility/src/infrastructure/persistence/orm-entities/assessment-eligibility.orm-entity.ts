import {
  AssessmentNotice,
  AssessmentSource,
  EligibilityResult,
  IneligibilityReason,
} from '@shared/domain/enums';
import { encryptedColumn, encryptedJsonColumn } from '@shared/infrastructure/persistence';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { DonorOrmEntity } from './donor.orm-entity';

/** Log auditável de cada verificação de elegibilidade (a entidade "Elegibilidade" da modelagem). */
@Entity({ name: 'eligibility_assessments', schema: 'eligibility' })
export class EligibilityAssessmentOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => DonorOrmEntity, { onDelete: 'CASCADE' })
  donor: DonorOrmEntity;

  @Index()
  @Column({ type: 'uuid' })
  donorId: string;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  appointmentId: string | null;

  /** Resultado, motivos, avisos e próxima data: dados de saúde, cifrados em repouso. */
  @Column({
    type: 'text',
    transformer: encryptedColumn<EligibilityResult>({ parse: (raw) => raw as EligibilityResult }),
  })
  result: EligibilityResult;

  @Column({ type: 'text', transformer: encryptedJsonColumn<IneligibilityReason[]>() })
  reasons: IneligibilityReason[];

  /** Avisos de uma avaliação apta (ex.: levar o termo do responsável). */
  @Column({ type: 'text', transformer: encryptedJsonColumn<AssessmentNotice[]>() })
  notices: AssessmentNotice[];

  @Column({ type: 'text', nullable: true, transformer: encryptedColumn<string>() })
  nextEligibilityDate: string | null;

  @Column({ type: 'enum', enum: AssessmentSource })
  origin: AssessmentSource;

  @CreateDateColumn({ type: 'timestamptz' })
  assessedAt: Date;
}
