import {
  Entity,
  ManyToOne,
  PrimaryKey,
  Property,
  type Ref,
  Unique,
} from '@mikro-orm/core';
import { Garment } from './garment.entity';
import { ShareableId } from './shareableId.entity';
import { User } from './user.entity';

@Entity()
export class File extends ShareableId {
  @PrimaryKey()
  public id!: number;

  @Unique()
  @Property()
  public fileName!: string;

  @Property({ nullable: true })
  public mimetype?: string;

  @Property()
  public createdOn!: string;

  @ManyToOne({
    entity: () => User,
    deleteRule: 'cascade',
    ref: true,
    nullable: true,
  })
  public createdBy?: Ref<User>;

  /**
   * Owning garment when this file is one of the garment's photos (extra
   * angles).  Nullable because files may be general uploads or legacy cover
   * photos.  DB-level cascade deletes the row when the garment is removed.
   */
  @ManyToOne({
    entity: () => Garment,
    deleteRule: 'cascade',
    nullable: true,
  })
  public garment?: Garment;
}
