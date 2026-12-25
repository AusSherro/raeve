import { Migration } from '@mikro-orm/migrations';

export class Migration20261225014827 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table \`suggestion_settings\` (\`id\` integer not null primary key autoincrement, \`owner_id\` integer null, \`ai_enabled\` integer not null default false, \`provider\` text not null default 'anthropic', \`models\` json null, \`api_keys\` json null, \`local_url\` text null, \`place_name\` text null, \`latitude\` real null, \`longitude\` real null, constraint \`suggestion_settings_owner_id_foreign\` foreign key(\`owner_id\`) references \`user\`(\`id\`) on delete cascade on update cascade);`);
    this.addSql(`create index \`suggestion_settings_owner_id_index\` on \`suggestion_settings\` (\`owner_id\`);`);

    this.addSql(`create table \`garment_look\` (\`id\` integer not null primary key autoincrement, \`garment_id\` integer not null, \`photo_file_name\` text not null, \`look\` json not null, constraint \`garment_look_garment_id_foreign\` foreign key(\`garment_id\`) references \`garment\`(\`id\`) on delete cascade on update cascade);`);
    this.addSql(`create index \`garment_look_garment_id_index\` on \`garment_look\` (\`garment_id\`);`);
    this.addSql(`create unique index \`garment_look_garment_id_unique\` on \`garment_look\` (\`garment_id\`);`);
  }

}
