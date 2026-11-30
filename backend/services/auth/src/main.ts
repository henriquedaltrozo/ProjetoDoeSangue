import { bootstrapService } from '@shared/bootstrap';
import { AppModule } from './app.module';

bootstrapService({
  module: AppModule,
  name: 'auth-service',
  description: 'Autenticação, cadastro de usuários e emissão de JWT',
  portEnvVar: 'AUTH_SERVICE_PORT',
  defaultPort: 3001,
  trustProxy: 1,
});
