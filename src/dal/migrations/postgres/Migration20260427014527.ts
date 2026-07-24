import { Migration } from '@mikro-orm/migrations';

export class Migration20260427014527 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table "tag_config" ("id" serial primary key, "owner_id" int null, "tags" jsonb not null);`);

    this.addSql(`alter table "tag_config" add constraint "tag_config_owner_id_foreign" foreign key ("owner_id") references "user" ("id") on update cascade on delete cascade;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "tag_config" cascade;`);
  }

}
