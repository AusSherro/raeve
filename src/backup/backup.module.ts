import { Module } from '@nestjs/common';
import { FileModule } from '../file/file.module';
import { AutomaticCopyService } from './automatic-copy.service';

@Module({
  imports: [FileModule],
  providers: [AutomaticCopyService],
  exports: [AutomaticCopyService],
})
export class BackupModule {}
