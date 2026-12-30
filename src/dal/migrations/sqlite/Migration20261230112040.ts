import { Migration } from '@mikro-orm/migrations';

export class Migration20261230112040 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table \`garment\` add column \`pile\` text null;`);
    this.addSql(`alter table \`garment\` add column \`pile_price\` real null;`);
    this.addSql(`alter table \`garment\` add column \`condition\` text null;`);
    this.addSql(`alter table \`garment\` add column \`listing\` json null;`);
    this.addSql(`alter table \`garment\` add column \`kept_at\` datetime null;`);
    this.addSql(`alter table \`garment\` add column \`gone_at\` datetime null;`);
  }

}
