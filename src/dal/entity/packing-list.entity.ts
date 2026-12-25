import {
  Collection,
  Entity,
  ManyToOne,
  OneToMany,
  PrimaryKey,
  Property,
  type Ref,
} from '@mikro-orm/core';
import { PackingItem } from './packing-item.entity';
import { User } from './user.entity';

/** A trip (or any occasion) with a checklist of things to pack. */
@Entity()
export class PackingList {
  @PrimaryKey()
  public id!: number;

  @Property()
  public name!: string;

  /** First and last day as YYYY-MM-DD, so no time zone can shift them. */
  @Property({ type: 'date', nullable: true })
  public startDate?: string;

  @Property({ type: 'date', nullable: true })
  public endDate?: string;

  @Property({ type: 'text', nullable: true })
  public notes?: string;

  @OneToMany(() => PackingItem, (item) => item.list)
  public items = new Collection<PackingItem>(this);

  @ManyToOne({
    entity: () => User,
    deleteRule: 'cascade',
    ref: true,
    nullable: true,
  })
  public owner?: Ref<User>;
}
