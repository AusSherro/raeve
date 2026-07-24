import {
  Collection as OrmCollection,
  Entity,
  ManyToMany,
  ManyToOne,
  PrimaryKey,
  Property,
  type Ref,
} from '@mikro-orm/core';
import { Outfit } from './outfit.entity';
import { User } from './user.entity';

@Entity()
export class Collection {
  @PrimaryKey()
  public id!: number;

  @Property()
  public name!: string;

  @Property({ nullable: true })
  public description?: string;

  @ManyToMany(() => Outfit)
  public outfits = new OrmCollection<Outfit>(this);

  @ManyToOne({
    entity: () => User,
    deleteRule: 'cascade',
    ref: true,
    nullable: true,
  })
  public owner?: Ref<User>;
}
