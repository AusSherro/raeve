import { Migration } from '@mikro-orm/migrations';

export class Migration20260725015103 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table "wear_log" ("id" serial primary key, "date" timestamptz not null, "garment_id" int not null, "outfit_id" int null, "owner_id" int null);`);

    this.addSql(`alter table "wear_log" add constraint "wear_log_garment_id_foreign" foreign key ("garment_id") references "garment" ("id") on update cascade on delete cascade;`);
    this.addSql(`alter table "wear_log" add constraint "wear_log_outfit_id_foreign" foreign key ("outfit_id") references "outfit" ("id") on update cascade on delete cascade;`);
    this.addSql(`alter table "wear_log" add constraint "wear_log_owner_id_foreign" foreign key ("owner_id") references "user" ("id") on update cascade on delete cascade;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "wear_log" cascade;`);
  }

}
