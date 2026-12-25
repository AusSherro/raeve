import {
  Cascade,
  Collection,
  Entity,
  OneToMany,
  OneToOne,
  type Opt,
  PrimaryKey,
  Property,
  type Ref,
  Unique,
} from '@mikro-orm/core';
import { File } from './file.entity';
import { Garment } from './garment.entity';
import { Outfit } from './outfit.entity';
import { PasswordReset } from './passwordReset.entity';
import { ShareableId } from './shareableId.entity';
import { UserDevice } from './userDevice.entity';

@Entity()
export class User extends ShareableId {
  @PrimaryKey()
  public id!: number;

  @Property({ nullable: true })
  public firstName?: string;

  @Property({ nullable: true })
  public lastName?: string;

  /**
   * True for passwordless household profiles, which are used only while
   * AUTH_ENABLED=false.  They have no email and can never sign in.
   */
  @Property({ default: false })
  public isProfile: boolean & Opt = false;

  /** Accent colour of a household profile, one of PROFILE_COLORS. */
  @Property({ nullable: true })
  public profileColor?: string;

  @Unique()
  @Property({ nullable: true })
  public email?: string;

  @Property()
  public password!: string;

  @OneToOne({
    entity: () => PasswordReset,
    cascade: [Cascade.ALL],
    nullable: true,
    ref: true,
    inversedBy: 'user',
  })
  public passwordReset!: Ref<PasswordReset>;

  @OneToMany(() => UserDevice, (userDevice) => userDevice.user)
  public userDevices = new Collection<UserDevice>(this);

  @OneToMany(() => File, (file) => file.createdBy)
  public fileUploads = new Collection<File>(this);

  @OneToMany(() => Garment, (garment) => garment.owner)
  public garments = new Collection<Garment>(this);

  @OneToMany(() => Outfit, (outfit) => outfit.owner)
  public outfits = new Collection<Outfit>(this);
}
