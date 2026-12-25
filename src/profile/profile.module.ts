import { MikroOrmModule } from '@mikro-orm/nestjs';
import { Module } from '@nestjs/common';
import { User } from '../dal/entity/user.entity';
import { ProfileService } from './profile.service';

@Module({
  imports: [MikroOrmModule.forFeature([User])],
  providers: [ProfileService],
  exports: [ProfileService],
})
export class ProfileModule {}
