import { Migration } from '@mikro-orm/migrations';

export class Migration20261225015054 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table \`packing_list\` (\`id\` integer not null primary key autoincrement, \`name\` text not null, \`start_date\` date null, \`end_date\` date null, \`notes\` text null, \`owner_id\` integer null, constraint \`packing_list_owner_id_foreign\` foreign key(\`owner_id\`) references \`user\`(\`id\`) on delete cascade on update cascade);`);
    this.addSql(`create index \`packing_list_owner_id_index\` on \`packing_list\` (\`owner_id\`);`);

    this.addSql(`create table \`packing_item\` (\`id\` integer not null primary key autoincrement, \`list_id\` integer not null, \`garment_id\` integer null, \`label\` text null, \`packed\` integer not null default false, constraint \`packing_item_list_id_foreign\` foreign key(\`list_id\`) references \`packing_list\`(\`id\`) on delete cascade on update cascade, constraint \`packing_item_garment_id_foreign\` foreign key(\`garment_id\`) references \`garment\`(\`id\`) on delete cascade on update cascade);`);
    this.addSql(`create index \`packing_item_list_id_index\` on \`packing_item\` (\`list_id\`);`);
    this.addSql(`create index \`packing_item_garment_id_index\` on \`packing_item\` (\`garment_id\`);`);
    this.addSql(`create unique index \`packing_item_list_id_garment_id_unique\` on \`packing_item\` (\`list_id\`, \`garment_id\`);`);

    this.addSql(`create table \`wardrobe_settings\` (\`id\` integer not null primary key autoincrement, \`owner_id\` integer null, \`laundry_rules\` json null, \`reminder_enabled\` integer not null default false, \`reminder_time\` text not null default '07:30', \`reminder_time_zone\` text not null default 'UTC', \`reminder_locale\` text not null default 'en', \`last_reminder_on\` date null, constraint \`wardrobe_settings_owner_id_foreign\` foreign key(\`owner_id\`) references \`user\`(\`id\`) on delete cascade on update cascade);`);
    this.addSql(`create index \`wardrobe_settings_owner_id_index\` on \`wardrobe_settings\` (\`owner_id\`);`);

    this.addSql(`alter table \`garment\` add column \`purchased_at\` date null;`);
    this.addSql(`alter table \`garment\` add column \`wears_since_wash\` integer not null default 0;`);

    this.addSql(`pragma foreign_keys = off;`);
    this.addSql(`create table \`user_device__temp_alter\` (\`id\` integer not null primary key autoincrement, \`user_agent\` text not null, \`push_endpoint\` text not null, \`web_push_subscription\` json null, \`user_id\` integer null, constraint \`user_device_user_id_foreign\` foreign key(\`user_id\`) references \`user\`(\`id\`) on delete cascade on update cascade);`);
    this.addSql(`insert into \`user_device__temp_alter\` select \`id\`, \`user_agent\`, \`push_endpoint\`, \`web_push_subscription\`, \`user_id\` from \`user_device\`;`);
    this.addSql(`drop table \`user_device\`;`);
    this.addSql(`alter table \`user_device__temp_alter\` rename to \`user_device\`;`);
    this.addSql(`create unique index \`user_device_push_endpoint_unique\` on \`user_device\` (\`push_endpoint\`);`);
    this.addSql(`create index \`user_device_user_id_index\` on \`user_device\` (\`user_id\`);`);
    this.addSql(`pragma foreign_keys = on;`);
  }

}
