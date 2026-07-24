import { Migration } from '@mikro-orm/migrations';

export class Migration20260711115716 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table \`password_reset\` add column \`expires_at\` datetime null;`);
    this.addSql(`alter table \`password_reset\` add column \`used\` integer not null default false;`);
  }

}
