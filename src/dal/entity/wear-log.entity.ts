import {
  Entity,
  ManyToOne,
  PrimaryKey,
  Property,
  type Ref,
} from '@mikro-orm/core';
import { Garment } from './garment.entity';
import { Outfit } from './outfit.entity';
import { User } from './user.entity';

/**
 * A single "I wore this" event, logged ad-hoc from a garment or outfit page.
 * Complements OutfitCalendar (scheduled wears): wear counts sum both sources.
 */
@Entity()
export class WearLog {
  @PrimaryKey()
  public id!: number;

  /** The day the item was worn. */
  @Property()
  public date!: Date;

  @ManyToOne({
    entity: () => Garment,
    deleteRule: 'cascade',
    ref: true,
  })
  public garment!: Ref<Garment>;

  /** Set when the wear was logged via an outfit, for context. */
  @ManyToOne({
    entity: () => Outfit,
    deleteRule: 'cascade',
    ref: true,
    nullable: true,
  })
  public outfit?: Ref<Outfit>;

  @ManyToOne({
    entity: () => User,
    deleteRule: 'cascade',
    ref: true,
    nullable: true,
  })
  public owner?: Ref<User>;
}
