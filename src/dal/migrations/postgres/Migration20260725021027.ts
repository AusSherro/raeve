import { Migration } from '@mikro-orm/migrations';

export class Migration20260725021027 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table "garment" add column "status" varchar(255) not null default 'available', add column "wishlist" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "garment" drop column "status", drop column "wishlist";`);
  }

}
