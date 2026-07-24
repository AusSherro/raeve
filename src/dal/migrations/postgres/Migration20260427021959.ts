import { Migration } from '@mikro-orm/migrations';

export class Migration20260427021959 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table "collection" ("id" serial primary key, "name" varchar(255) not null, "description" varchar(255) null, "owner_id" int null);`);

    this.addSql(`create table "collection_outfits" ("collection_id" int not null, "outfit_id" int not null, constraint "collection_outfits_pkey" primary key ("collection_id", "outfit_id"));`);

    this.addSql(`alter table "collection" add constraint "collection_owner_id_foreign" foreign key ("owner_id") references "user" ("id") on update cascade on delete cascade;`);

    this.addSql(`alter table "collection_outfits" add constraint "collection_outfits_collection_id_foreign" foreign key ("collection_id") references "collection" ("id") on update cascade on delete cascade;`);
    this.addSql(`alter table "collection_outfits" add constraint "collection_outfits_outfit_id_foreign" foreign key ("outfit_id") references "outfit" ("id") on update cascade on delete cascade;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "collection_outfits" drop constraint "collection_outfits_collection_id_foreign";`);

    this.addSql(`drop table if exists "collection" cascade;`);

    this.addSql(`drop table if exists "collection_outfits" cascade;`);
  }

}
