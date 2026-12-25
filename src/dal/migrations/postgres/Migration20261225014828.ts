import { Migration } from '@mikro-orm/migrations';

export class Migration20261225014828 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table "suggestion_settings" ("id" serial primary key, "owner_id" int null, "ai_enabled" boolean not null default false, "provider" varchar(255) not null default 'anthropic', "models" jsonb null, "api_keys" jsonb null, "local_url" varchar(255) null, "place_name" varchar(255) null, "latitude" real null, "longitude" real null);`);

    this.addSql(`create table "garment_look" ("id" serial primary key, "garment_id" int not null, "photo_file_name" varchar(255) not null, "look" jsonb not null);`);
    this.addSql(`alter table "garment_look" add constraint "garment_look_garment_id_unique" unique ("garment_id");`);

    this.addSql(`alter table "suggestion_settings" add constraint "suggestion_settings_owner_id_foreign" foreign key ("owner_id") references "user" ("id") on update cascade on delete cascade;`);

    this.addSql(`alter table "garment_look" add constraint "garment_look_garment_id_foreign" foreign key ("garment_id") references "garment" ("id") on update cascade on delete cascade;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "suggestion_settings" cascade;`);

    this.addSql(`drop table if exists "garment_look" cascade;`);
  }

}
