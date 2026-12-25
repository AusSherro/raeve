import {
  BeforeCreate,
  BeforeUpdate,
  Collection,
  Entity,
  ManyToMany,
  ManyToOne,
  OneToMany,
  OneToOne,
  type Opt,
  PrimaryKey,
  Property,
  type Ref,
} from '@mikro-orm/core';
import { File } from './file.entity';
import { Outfit } from './outfit.entity';
import { ShareableId } from './shareableId.entity';
import { User } from './user.entity';
import { GarmentColor } from '../../wardrobe/garment-color.enum';
import { normalizeCategory } from '../../wardrobe/garment-category.enum';
import { GarmentStatus } from '../../wardrobe/garment-status.enum';
import type { GarmentTags } from '../../wardrobe/garment-tags';

export { GarmentColor };

@Entity()
export class Garment extends ShareableId {
  @BeforeCreate()
  @BeforeUpdate()
  normalizeCategory() {
    if (this.category) this.category = normalizeCategory(this.category);
  }

  @PrimaryKey()
  public id!: number;

  @Property({ nullable: true })
  public name?: string;

  @Property()
  public category!: string;

  @Property({ nullable: true })
  public color?: GarmentColor;

  @Property({ nullable: true })
  public brand?: string;

  @Property({ nullable: true })
  public size?: string;

  /** Written freely, such as "linen" or "80% wool, 20% nylon". */
  @Property({ nullable: true })
  public fabric?: string;

  @Property({ nullable: true })
  public notes?: string;

  @Property({ type: 'float', nullable: true })
  public purchasePrice?: number;

  /** Day it was bought, as YYYY-MM-DD. */
  @Property({ type: 'date', nullable: true })
  public purchasedAt?: string;

  /** Availability of an owned garment (available / in wash / packed / lent out). */
  @Property({ default: GarmentStatus.AVAILABLE })
  public status: GarmentStatus = GarmentStatus.AVAILABLE;

  /** No longer used. Kept so that an update doesn't drop existing data. */
  @Property({ default: 0 })
  public wearsSinceWash: number & Opt = 0;

  /** True for items on the wishlist (considering, not yet owned). */
  @Property({ default: false })
  public wishlist: boolean = false;

  /** True when every household profile may see and use this garment. */
  @Property({ default: false })
  public shared: boolean & Opt = false;

  /**
   * True for a garment created from a bulk photo upload whose name and category
   * have not been reviewed yet.  It behaves like any other garment meanwhile.
   */
  @Property({ default: false })
  public needsDetails: Opt<boolean> = false;

  @Property({ type: 'json', nullable: true })
  public tags?: GarmentTags;

  @OneToOne({
    entity: () => File,
    nullable: true,
  })
  public photo?: File;

  /**
   * Additional photos for this garment (extra angles: front/back/detail).
   * `photo` remains the primary/cover used by tiles, thumbnails and the share
   * card.  New uploads add their file here so the gallery can show every angle.
   */
  @OneToMany({
    entity: () => File,
    mappedBy: 'garment',
  })
  public photos = new Collection<File>(this);

  @ManyToOne({
    entity: () => User,
    deleteRule: 'cascade',
    ref: true,
    nullable: true,
  })
  public owner?: Ref<User>;

  @ManyToMany(() => Outfit, (outfit) => outfit.garments)
  public outfits = new Collection<Outfit>(this);
}
