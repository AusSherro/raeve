import { Migration } from '@mikro-orm/migrations';

export class Migration20261230112122 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table \`planned_event\` (\`id\` integer not null primary key autoincrement, \`name\` text not null, \`date\` date not null, \`kind\` text not null, \`place\` text null, \`notes\` text null, \`owner_id\` integer null, constraint \`planned_event_owner_id_foreign\` foreign key(\`owner_id\`) references \`user\`(\`id\`) on delete cascade on update cascade);`);
    this.addSql(`create index \`planned_event_owner_id_index\` on \`planned_event\` (\`owner_id\`);`);

    this.addSql(`create table \`planned_event_outfits\` (\`planned_event_id\` integer not null, \`outfit_id\` integer not null, constraint \`planned_event_outfits_planned_event_id_foreign\` foreign key(\`planned_event_id\`) references \`planned_event\`(\`id\`) on delete cascade on update cascade, constraint \`planned_event_outfits_outfit_id_foreign\` foreign key(\`outfit_id\`) references \`outfit\`(\`id\`) on delete cascade on update cascade, primary key (\`planned_event_id\`, \`outfit_id\`));`);
    this.addSql(`create index \`planned_event_outfits_planned_event_id_index\` on \`planned_event_outfits\` (\`planned_event_id\`);`);
    this.addSql(`create index \`planned_event_outfits_outfit_id_index\` on \`planned_event_outfits\` (\`outfit_id\`);`);
  }

}
