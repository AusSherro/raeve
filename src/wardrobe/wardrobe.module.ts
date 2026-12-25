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
import { BackupModule } from '../backup/backup.module';
import { BackupController } from './backup.controller';
import { WardrobeArchiveService } from './wardrobe-archive.service';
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
import { GarmentLook } from '../dal/entity/garment-look.entity';
import { SuggestionSettings } from '../dal/entity/suggestion-settings.entity';
import { GarmentLookService } from './suggest/garment-look.service';
import { OutfitSuggestionService } from './suggest/outfit-suggestion.service';
import { SettingsController } from './suggest/settings.controller';
import { SuggestionSettingsService } from './suggest/suggestion-settings.service';
import { PhotoPressService } from './suggest/photo-press.service';
import { PhotoLookController } from './photo-look.controller';
import { WeatherService } from './suggest/weather.service';

@Module({
  imports: [
    AuthModule,
    BackupModule,
    FileModule,
    MikroOrmModule.forFeature([
      Garment,
      Outfit,
      OutfitCalendar,
      TagConfig,
      User,
      Collection,
      WearLog,
      GarmentLook,
      SuggestionSettings,
    ]),
  ],
  controllers: [
    BackupController,
    WardrobeController,
    BulkAddController,
    OutfitController,
    CalendarController,
    CollectionController,
    PhotoLookController,
    SettingsController,
    ProfileController,
  ],
  providers: [
    GarmentService,
    BulkAddService,
    OutfitService,
    CalendarService,
    CollectionService,
    GarmentLookService,
    OutfitSuggestionService,
    SuggestionSettingsService,
    WeatherService,
    PhotoPressService,
    WardrobeArchiveService,
  ],
  exports: [GarmentService, OutfitService, CalendarService, CollectionService],
})
export class WardrobeModule {}
