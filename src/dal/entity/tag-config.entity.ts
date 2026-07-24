import {
  Entity,
  ManyToOne,
  PrimaryKey,
  Property,
  type Ref,
} from '@mikro-orm/core';
import { User } from './user.entity';
import type { GarmentTags } from '../../wardrobe/garment-tags';

/**
 * Stores a user's customised set of available tags per category.
 * One row per user (or one ownerless row for no-auth mode).
 * Seeded with DEFAULT_TAGS on first access.
 */
@Entity()
export class TagConfig {
  @PrimaryKey()
  public id!: number;

  @ManyToOne({
    entity: () => User,
    deleteRule: 'cascade',
    ref: true,
    nullable: true,
  })
  public owner?: Ref<User>;

  /** Available tags per category – same shape as GarmentTags. */
  @Property({ type: 'json' })
  public tags!: GarmentTags;
}
