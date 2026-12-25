import {
  Entity,
  ManyToOne,
  PrimaryKey,
  Property,
  type Ref,
} from '@mikro-orm/core';
import type { RatedPiece } from '../../wardrobe/suggest/taste';
import { User } from './user.entity';

/** A thumbs up or down for a suggested outfit, which needn't be a saved one. */
@Entity()
export class OutfitRating {
  @PrimaryKey()
  public id!: number;

  @ManyToOne({
    entity: () => User,
    deleteRule: 'cascade',
    ref: true,
    nullable: true,
  })
  public owner?: Ref<User>;

  @Property()
  public liked!: boolean;

  /** Backups tell ratings apart by this, so keep the milliseconds. */
  @Property({ length: 3 })
  public ratedAt!: Date;

  /**
   * The outfit as it was. Not linked to the garments, because a rating still
   * says something about colours once a garment is gone.
   */
  @Property({ type: 'json' })
  public pieces!: RatedPiece[];
}
