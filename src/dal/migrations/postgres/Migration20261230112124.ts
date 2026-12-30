import { Migration } from '@mikro-orm/migrations';

export class Migration20261230112124 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table "planned_event" ("id" serial primary key, "name" varchar(255) not null, "date" date not null, "kind" varchar(255) not null, "place" varchar(255) null, "notes" text null, "owner_id" int null);`);

    this.addSql(`create table "planned_event_outfits" ("planned_event_id" int not null, "outfit_id" int not null, constraint "planned_event_outfits_pkey" primary key ("planned_event_id", "outfit_id"));`);

    this.addSql(`alter table "planned_event" add constraint "planned_event_owner_id_foreign" foreign key ("owner_id") references "user" ("id") on update cascade on delete cascade;`);

    this.addSql(`alter table "planned_event_outfits" add constraint "planned_event_outfits_planned_event_id_foreign" foreign key ("planned_event_id") references "planned_event" ("id") on update cascade on delete cascade;`);
    this.addSql(`alter table "planned_event_outfits" add constraint "planned_event_outfits_outfit_id_foreign" foreign key ("outfit_id") references "outfit" ("id") on update cascade on delete cascade;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "planned_event_outfits" drop constraint "planned_event_outfits_planned_event_id_foreign";`);

    this.addSql(`drop table if exists "planned_event" cascade;`);

    this.addSql(`drop table if exists "planned_event_outfits" cascade;`);
  }

}
