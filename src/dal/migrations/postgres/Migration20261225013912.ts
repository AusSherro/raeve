import { Migration } from '@mikro-orm/migrations';

export class Migration20261225013912 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table "user" add column "is_profile" boolean not null default false, add column "profile_color" varchar(255) null;`);

    this.addSql(`alter table "garment" add column "shared" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "user" drop column "is_profile", drop column "profile_color";`);

    this.addSql(`alter table "garment" drop column "shared";`);
  }

}
