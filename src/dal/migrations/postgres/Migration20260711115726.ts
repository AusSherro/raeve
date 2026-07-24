import { Migration } from '@mikro-orm/migrations';

export class Migration20260711115726 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table "password_reset" add column "expires_at" timestamptz null, add column "used" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "password_reset" drop column "expires_at", drop column "used";`);
  }

}
