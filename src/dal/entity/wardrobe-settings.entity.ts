import {
  Entity,
  ManyToOne,
  PrimaryKey,
  Property,
  type Opt,
  type Ref,
} from '@mikro-orm/core';
import { User } from './user.entity';

/** Preferences for one wardrobe (one row per owner, or one ownerless row). */
@Entity()
export class WardrobeSettings {
  @PrimaryKey()
  public id!: number;

  @ManyToOne({
    entity: () => User,
    deleteRule: 'cascade',
    ref: true,
    nullable: true,
  })
  public owner?: Ref<User>;

  /** No longer used. Kept so that an update doesn't drop existing data. */
  @Property({ type: 'json', nullable: true })
  public laundryRules?: Record<string, number>;

  @Property({ default: false })
  public reminderEnabled: boolean & Opt = false;

  /** Local time of the morning outfit notification, HH:MM. */
  @Property({ default: '07:30' })
  public reminderTime: string & Opt = '07:30';

  /** IANA time zone the reminder time is in, taken from the browser. */
  @Property({ default: 'UTC' })
  public reminderTimeZone: string & Opt = 'UTC';

  /** Language of the notification, taken from the browser. */
  @Property({ default: 'en' })
  public reminderLocale: string & Opt = 'en';

  /** Local date (YYYY-MM-DD) of the last reminder, so each day sends once. */
  @Property({ type: 'date', nullable: true })
  public lastReminderOn?: string;
}
