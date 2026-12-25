import {
  Entity,
  ManyToOne,
  PrimaryKey,
  Property,
  type Opt,
  type Ref,
  Unique,
} from '@mikro-orm/core';
import { Garment } from './garment.entity';
import { PackingList } from './packing-list.entity';

/** One line on a packing list: a garment, or free text such as "charger". */
@Entity()
@Unique({ properties: ['list', 'garment'] })
export class PackingItem {
  @PrimaryKey()
  public id!: number;

  @ManyToOne({
    entity: () => PackingList,
    deleteRule: 'cascade',
    ref: true,
  })
  public list!: Ref<PackingList>;

  @ManyToOne({
    entity: () => Garment,
    deleteRule: 'cascade',
    nullable: true,
  })
  public garment?: Garment;

  /** Only set for items that are not garments. */
  @Property({ nullable: true })
  public label?: string;

  @Property({ default: false })
  public packed: boolean & Opt = false;
}
