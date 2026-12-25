import { Migration } from '@mikro-orm/migrations';

export class Migration20261225015055 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table "packing_list" ("id" serial primary key, "name" varchar(255) not null, "start_date" date null, "end_date" date null, "notes" text null, "owner_id" int null);`);

    this.addSql(`create table "packing_item" ("id" serial primary key, "list_id" int not null, "garment_id" int null, "label" varchar(255) null, "packed" boolean not null default false);`);
    this.addSql(`alter table "packing_item" add constraint "packing_item_list_id_garment_id_unique" unique ("list_id", "garment_id");`);

    this.addSql(`create table "wardrobe_settings" ("id" serial primary key, "owner_id" int null, "laundry_rules" jsonb null, "reminder_enabled" boolean not null default false, "reminder_time" varchar(255) not null default '07:30', "reminder_time_zone" varchar(255) not null default 'UTC', "reminder_locale" varchar(255) not null default 'en', "last_reminder_on" date null);`);

    this.addSql(`alter table "packing_list" add constraint "packing_list_owner_id_foreign" foreign key ("owner_id") references "user" ("id") on update cascade on delete cascade;`);

    this.addSql(`alter table "packing_item" add constraint "packing_item_list_id_foreign" foreign key ("list_id") references "packing_list" ("id") on update cascade on delete cascade;`);
    this.addSql(`alter table "packing_item" add constraint "packing_item_garment_id_foreign" foreign key ("garment_id") references "garment" ("id") on update cascade on delete cascade;`);

    this.addSql(`alter table "wardrobe_settings" add constraint "wardrobe_settings_owner_id_foreign" foreign key ("owner_id") references "user" ("id") on update cascade on delete cascade;`);

    this.addSql(`alter table "garment" add column "purchased_at" date null, add column "wears_since_wash" int not null default 0;`);

    this.addSql(`alter table "user_device" alter column "user_id" type int using ("user_id"::int);`);
    this.addSql(`alter table "user_device" alter column "user_id" drop not null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "packing_item" drop constraint "packing_item_list_id_foreign";`);

    this.addSql(`drop table if exists "packing_list" cascade;`);

    this.addSql(`drop table if exists "packing_item" cascade;`);

    this.addSql(`drop table if exists "wardrobe_settings" cascade;`);

    this.addSql(`alter table "garment" drop column "purchased_at", drop column "wears_since_wash";`);

    this.addSql(`alter table "user_device" alter column "user_id" type int using ("user_id"::int);`);
    this.addSql(`alter table "user_device" alter column "user_id" set not null;`);
  }

}
