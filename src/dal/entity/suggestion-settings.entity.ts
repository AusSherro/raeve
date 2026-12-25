import {
  Entity,
  ManyToOne,
  PrimaryKey,
  Property,
  type Ref,
} from '@mikro-orm/core';
import type { ProviderId } from '../../wardrobe/suggest/look-provider';
import { User } from './user.entity';

/**
 * Outfit suggestion settings. One ownerless row for the household when logins
 * are off, or one row per account when they are on.
 */
@Entity()
export class SuggestionSettings {
  @PrimaryKey()
  public id!: number;

  @ManyToOne({
    entity: () => User,
    deleteRule: 'cascade',
    ref: true,
    nullable: true,
  })
  public owner?: Ref<User>;

  /** While false, no photo is sent anywhere and earlier results are unused. */
  @Property({ type: 'boolean', default: false })
  public aiEnabled: boolean = false;

  @Property({ type: 'string', default: 'anthropic' })
  public provider: ProviderId = 'anthropic';

  /** Model name per service, when it isn't the default one. */
  @Property({ type: 'json', nullable: true })
  public models?: Partial<Record<ProviderId, string>>;

  /** Secret. Never render these or include them in an export. */
  @Property({ type: 'json', nullable: true, hidden: true })
  public apiKeys?: Partial<Record<ProviderId, string>>;

  @Property({ nullable: true })
  public localUrl?: string;

  @Property({ nullable: true })
  public placeName?: string;

  @Property({ type: 'float', nullable: true })
  public latitude?: number;

  @Property({ type: 'float', nullable: true })
  public longitude?: number;
}
