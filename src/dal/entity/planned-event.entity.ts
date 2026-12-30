import {
  Collection,
  Entity,
  ManyToMany,
  ManyToOne,
  PrimaryKey,
  Property,
  type Ref,
} from '@mikro-orm/core';
import { Outfit } from './outfit.entity';
import { User } from './user.entity';

/**
 * A wedding, party or other day worth planning an outfit for. The outfit that
 * was chosen isn't stored here: it is the option that is in the calendar on
 * the day, so the two can't disagree.
 */
@Entity()
export class PlannedEvent {
  @PrimaryKey()
  public id!: number;

  @Property()
  public name!: string;

  /** The day as YYYY-MM-DD, so no time zone can shift it. */
  @Property({ type: 'date' })
  public date!: string;

  /** One of EVENT_KINDS. Links an event to earlier ones like it. */
  @Property()
  public kind!: string;

  @Property({ nullable: true })
  public place?: string;

  @Property({ type: 'text', nullable: true })
  public notes?: string;

  /** The outfits to choose between. */
  @ManyToMany(() => Outfit)
  public outfits = new Collection<Outfit>(this);

  @ManyToOne({
    entity: () => User,
    deleteRule: 'cascade',
    ref: true,
    nullable: true,
  })
  public owner?: Ref<User>;
}
