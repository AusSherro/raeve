import { Migration } from '@mikro-orm/migrations';

export class Migration20260725015053 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table \`wear_log\` (\`id\` integer not null primary key autoincrement, \`date\` datetime not null, \`garment_id\` integer not null, \`outfit_id\` integer null, \`owner_id\` integer null, constraint \`wear_log_garment_id_foreign\` foreign key(\`garment_id\`) references \`garment\`(\`id\`) on delete cascade on update cascade, constraint \`wear_log_outfit_id_foreign\` foreign key(\`outfit_id\`) references \`outfit\`(\`id\`) on delete cascade on update cascade, constraint \`wear_log_owner_id_foreign\` foreign key(\`owner_id\`) references \`user\`(\`id\`) on delete cascade on update cascade);`);
    this.addSql(`create index \`wear_log_garment_id_index\` on \`wear_log\` (\`garment_id\`);`);
    this.addSql(`create index \`wear_log_outfit_id_index\` on \`wear_log\` (\`outfit_id\`);`);
    this.addSql(`create index \`wear_log_owner_id_index\` on \`wear_log\` (\`owner_id\`);`);
  }

}
