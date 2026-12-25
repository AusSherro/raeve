import { Migration } from '@mikro-orm/migrations';

export class Migration20261225093951 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table "outfit_rating" ("id" serial primary key, "owner_id" int null, "liked" boolean not null, "rated_at" timestamptz(3) not null, "pieces" jsonb not null);`);

    this.addSql(`alter table "outfit_rating" add constraint "outfit_rating_owner_id_foreign" foreign key ("owner_id") references "user" ("id") on update cascade on delete cascade;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "outfit_rating" cascade;`);
  }

}
