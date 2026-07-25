import { Migration } from '@mikro-orm/migrations';

export class Migration20260725025836 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table \`file\` add column \`garment_id\` integer null constraint \`file_garment_id_foreign\` references \`garment\` (\`id\`) on update cascade on delete cascade;`);
    this.addSql(`create index \`file_garment_id_index\` on \`file\` (\`garment_id\`);`);
  }

}
