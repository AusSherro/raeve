import { Module } from '@nestjs/common';
import { FileModule } from '../file/file.module';
import { LookBookService } from './look-book.service';

@Module({
  imports: [FileModule],
  providers: [LookBookService],
  exports: [LookBookService],
})
export class LookBookModule {}
