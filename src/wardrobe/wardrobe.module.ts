import { MikroOrmModule } from '@mikro-orm/nestjs';
import { Module } from '@nestjs/common';
import { Collection } from '../dal/entity/collection.entity';
import { Garment } from '../dal/entity/garment.entity';
import { Outfit } from '../dal/entity/outfit.entity';
import { OutfitCalendar } from '../dal/entity/outfit-calendar.entity';
import { PackingItem } from '../dal/entity/packing-item.entity';
import { PackingList } from '../dal/entity/packing-list.entity';
import { PlannedEvent } from '../dal/entity/planned-event.entity';
import { TagConfig } from '../dal/entity/tag-config.entity';
import { User } from '../dal/entity/user.entity';
import { WardrobeSettings } from '../dal/entity/wardrobe-settings.entity';
import { WearLog } from '../dal/entity/wear-log.entity';
import { FileModule } from '../file/file.module';
import { LookBookModule } from '../look-book/look-book.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationModule } from '../notification/notification.module';
import { BackupModule } from '../backup/backup.module';
import { BackupController } from './backup.controller';
import { WardrobeArchiveService } from './wardrobe-archive.service';
import { BulkAddController } from './bulk-add.controller';
import { BulkAddService } from './bulk-add.service';
import { GarmentService } from './garment.service';
import { OutfitService } from './outfit.service';
import { CalendarService } from './calendar.service';
import { EventController } from './event.controller';
import { EventService } from './event.service';
import { CollectionService } from './collection.service';
import { CalendarController } from './calendar.controller';
import { CollectionController } from './collection.controller';
import { WardrobeController } from './wardrobe.controller';
import { ProfileController } from './profile.controller';
import { OutfitController } from './outfit.controller';
import { LookBookController } from './look-book.controller';
import { PileController } from './pile/pile.controller';
import { PileService } from './pile/pile.service';
import { PackingController } from './packing.controller';
import { PackingService } from './packing.service';
import { ReminderController } from './reminder.controller';
import { ReminderService } from './reminder.service';
import { SettingsService } from './settings.service';
import { YearInsightsService } from './year-insights.service';
import { OutfitRating } from '../dal/entity/outfit-rating.entity';
import { GarmentLook } from '../dal/entity/garment-look.entity';
import { SuggestionSettings } from '../dal/entity/suggestion-settings.entity';
import { GarmentLookService } from './suggest/garment-look.service';
import { TasteController } from './suggest/taste.controller';
import { TasteService } from './suggest/taste.service';
import { OutfitSuggestionService } from './suggest/outfit-suggestion.service';
import { SettingsController } from './suggest/settings.controller';
import { SuggestionSettingsService } from './suggest/suggestion-settings.service';
import { PhotoPressService } from './suggest/photo-press.service';
import { PhotoDetailsController } from './photo-details.controller';
import { PhotoDetailsService } from './photo-details.service';
import { PhotoLookController } from './photo-look.controller';
import { WeekPlanService } from './suggest/week-plan.service';
import { WeekPlanController } from './week-plan.controller';
import { WeatherService } from './suggest/weather.service';
import { ShopLinkController } from './shop-link/shop-link.controller';
import { ShopLinkService } from './shop-link/shop-link.service';
import { ShopCheckController } from './shop-check/shop-check.controller';
import { ShopCheckService } from './shop-check/shop-check.service';
import { RecreateController } from './recreate/recreate.controller';
import { RecreateService } from './recreate/recreate.service';
import { SeenPhotosService } from './seen-photos.service';

@Module({
  imports: [
    AuthModule,
    BackupModule,
    FileModule,
    LookBookModule,
    NotificationModule,
    MikroOrmModule.forFeature([
      Garment,
      Outfit,
      OutfitCalendar,
      TagConfig,
      User,
      Collection,
      WearLog,
      PackingItem,
      PackingList,
      PlannedEvent,
      WardrobeSettings,
      GarmentLook,
      SuggestionSettings,
      OutfitRating,
    ]),
  ],
  controllers: [
    BackupController,
    WardrobeController,
    BulkAddController,
    OutfitController,
    CalendarController,
    EventController,
    WeekPlanController,
    CollectionController,
    PhotoLookController,
    PhotoDetailsController,
    LookBookController,
    PackingController,
    PileController,
    ReminderController,
    SettingsController,
    TasteController,
    ProfileController,
    ShopLinkController,
    ShopCheckController,
    RecreateController,
  ],
  providers: [
    GarmentService,
    BulkAddService,
    OutfitService,
    CalendarService,
    EventService,
    CollectionService,
    PackingService,
    PileService,
    ReminderService,
    SettingsService,
    YearInsightsService,
    GarmentLookService,
    OutfitSuggestionService,
    SuggestionSettingsService,
    TasteService,
    WeatherService,
    WeekPlanService,
    PhotoPressService,
    PhotoDetailsService,
    WardrobeArchiveService,
    ShopLinkService,
    ShopCheckService,
    RecreateService,
    SeenPhotosService,
  ],
  exports: [GarmentService, OutfitService, CalendarService, CollectionService],
})
export class WardrobeModule {}
