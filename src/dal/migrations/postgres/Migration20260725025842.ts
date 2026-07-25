import { Migration } from '@mikro-orm/migrations';

export class Migration20260725025842 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table "file" add column "garment_id" int null;`);
    this.addSql(`alter table "file" add constraint "file_garment_id_foreign" foreign key ("garment_id") references "garment" ("id") on update cascade on delete cascade;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "file" drop constraint "file_garment_id_foreign";`);

    this.addSql(`alter table "file" drop column "garment_id";`);
  }

}
