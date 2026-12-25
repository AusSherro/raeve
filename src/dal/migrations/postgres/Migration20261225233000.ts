import { Migration } from '@mikro-orm/migrations';

export class Migration20261225233000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table "garment" add column "fabric" varchar(255) null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "garment" drop column "fabric";`);
  }

}
