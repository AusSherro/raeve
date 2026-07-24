import { Migration } from '@mikro-orm/migrations';

export class Migration20260427013738 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table \`garment\` add column \`tags\` json null;`);
  }

}
