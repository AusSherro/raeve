import { Migration } from '@mikro-orm/migrations';

export class Migration20260427014520 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table \`tag_config\` (\`id\` integer not null primary key autoincrement, \`owner_id\` integer null, \`tags\` json not null, constraint \`tag_config_owner_id_foreign\` foreign key(\`owner_id\`) references \`user\`(\`id\`) on delete cascade on update cascade);`);
    this.addSql(`create index \`tag_config_owner_id_index\` on \`tag_config\` (\`owner_id\`);`);
  }

}
