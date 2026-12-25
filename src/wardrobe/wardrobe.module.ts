import { MikroOrmModule } from '@mikro-orm/nestjs';
import { Module } from '@nestjs/common';
import { Collection } from '../dal/entity/collection.entity';
import { Garment } from '../dal/entity/garment.entity';
import { Outfit } from '../dal/entity/outfit.entity';
import { OutfitCalendar } from '../dal/entity/outfit-calendar.entity';
import { TagConfig } from '../dal/entity/tag-config.entity';
import { User } from '../dal/entity/user.entity';
import { WearLog } from '../dal/entity/wear-log.entity';
import { FileModule } from '../file/file.module';
import { AuthModule } from '../auth/auth.module';
import { BulkAddController } from './bulk-add.controller';
import { BulkAddService } from './bulk-add.service';
import { GarmentService } from './garment.service';
import { OutfitService } from './outfit.service';
import { CalendarService } from './calendar.service';
import { CollectionService } from './collection.service';
import { CalendarController } from './calendar.controller';
import { CollectionController } from './collection.controller';
import { WardrobeController } from './wardrobe.controller';
import { ProfileController } from './profile.controller';
import { OutfitController } from './outfit.controller';

@Module({
  imports: [
    AuthModule,
    FileModule,
    MikroOrmModule.forFeature([
      Garment,
      Outfit,
      OutfitCalendar,
      TagConfig,
      User,
      Collection,
      WearLog,
    ]),
  ],
  controllers: [
    WardrobeController,
    BulkAddController,
    OutfitController,
    CalendarController,
    CollectionController,
    ProfileController,
  ],
  providers: [
    GarmentService,
    BulkAddService,
    OutfitService,
    CalendarService,
    CollectionService,
  ],
  exports: [GarmentService, OutfitService, CalendarService, CollectionService],
})
export class WardrobeModule {}
