import {
  Entity,
  ManyToOne,
  PrimaryKey,
  Property,
  type Ref,
  Unique,
} from '@mikro-orm/core';
import type { GarmentLookData } from '../../wardrobe/suggest/garment-look';
import { Garment } from './garment.entity';

/** What an AI service saw in a garment's cover photo. One row per garment. */
@Entity()
export class GarmentLook {
  @PrimaryKey()
  public id!: number;

  @Unique()
  @ManyToOne({
    entity: () => Garment,
    deleteRule: 'cascade',
    ref: true,
  })
  public garment!: Ref<Garment>;

  /** The photo that was read. A different cover means it needs reading again. */
  @Property()
  public photoFileName!: string;

  @Property({ type: 'json' })
  public look!: GarmentLookData;
}
