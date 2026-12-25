import { Migration } from '@mikro-orm/migrations';

export class Migration20261225093949 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table \`outfit_rating\` (\`id\` integer not null primary key autoincrement, \`owner_id\` integer null, \`liked\` integer not null, \`rated_at\` datetime not null, \`pieces\` json not null, constraint \`outfit_rating_owner_id_foreign\` foreign key(\`owner_id\`) references \`user\`(\`id\`) on delete cascade on update cascade);`);
    this.addSql(`create index \`outfit_rating_owner_id_index\` on \`outfit_rating\` (\`owner_id\`);`);
  }

}
