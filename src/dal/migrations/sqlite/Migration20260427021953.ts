import { Migration } from '@mikro-orm/migrations';

export class Migration20260427021953 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table \`collection\` (\`id\` integer not null primary key autoincrement, \`name\` text not null, \`description\` text null, \`owner_id\` integer null, constraint \`collection_owner_id_foreign\` foreign key(\`owner_id\`) references \`user\`(\`id\`) on delete cascade on update cascade);`);
    this.addSql(`create index \`collection_owner_id_index\` on \`collection\` (\`owner_id\`);`);

    this.addSql(`create table \`collection_outfits\` (\`collection_id\` integer not null, \`outfit_id\` integer not null, constraint \`collection_outfits_collection_id_foreign\` foreign key(\`collection_id\`) references \`collection\`(\`id\`) on delete cascade on update cascade, constraint \`collection_outfits_outfit_id_foreign\` foreign key(\`outfit_id\`) references \`outfit\`(\`id\`) on delete cascade on update cascade, primary key (\`collection_id\`, \`outfit_id\`));`);
    this.addSql(`create index \`collection_outfits_collection_id_index\` on \`collection_outfits\` (\`collection_id\`);`);
    this.addSql(`create index \`collection_outfits_outfit_id_index\` on \`collection_outfits\` (\`outfit_id\`);`);
  }

}
