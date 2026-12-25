import type { MikroORM } from '@mikro-orm/core';
import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import type { FileService } from '../file/file-service.abstract';
import { AutomaticCopyService } from './automatic-copy.service';

describe('AutomaticCopyService', () => {
  let root: string;
  let photos: string[];
  let pending: string[];
  let executed: string[];
  let service: AutomaticCopyService;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(tmpdir(), 'raeve-copy-test-'));
    photos = ['a.webp', 'gone.webp'];
    pending = [];
    executed = ['Migration1'];
    const execute = (sql: string, params: string[]) => {
      if (!sql.startsWith('VACUUM')) {
        return Promise.resolve(photos.map((file_name) => ({ file_name })));
      }
      fs.writeFileSync(params[0], 'database');
      return Promise.resolve();
    };
    service = new AutomaticCopyService(
      {
        em: { getConnection: () => ({ execute }) },
        getMigrator: () => ({
          getPendingMigrations: () => Promise.resolve(pending),
          getExecutedMigrations: () => Promise.resolve(executed),
        }),
      } as unknown as MikroORM,
      {
        get: (key: string, fallback: unknown) =>
          key === 'BACKUP_PATH' ? root : fallback,
      } as unknown as ConfigService,
      {
        nobgFileName: (name: string) => name.replace('.webp', '-nobg.webp'),
        get: (name: string) =>
          name.startsWith('gone')
            ? Promise.reject(new NotFoundException())
            : Promise.resolve(Readable.from(['image'])),
      } as unknown as FileService,
    );
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  });

  afterEach(() => {
    jest.useRealTimers();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const runOn = async (day: number) => {
    jest.setSystemTime(new Date(2026, 0, day, 12));
    await service.runDaily();
  };
  const list = (folder = '') => fs.readdirSync(path.join(root, folder)).sort();

  it('copies the database and photos once a day', async () => {
    await runOn(1);
    expect(list()).toEqual(['daily-2026-01-01', 'photos']);
    expect(list('daily-2026-01-01')).toEqual(['photos.json', 'sqlite3.db']);
    expect(list('photos')).toEqual(['a-nobg.webp', 'a.webp']);
    expect(await service.latestDailyCopy()).toBe('2026-01-01');

    fs.writeFileSync(path.join(root, 'daily-2026-01-01/sqlite3.db'), 'first');
    await runOn(1);
    expect(
      fs.readFileSync(path.join(root, 'daily-2026-01-01/sqlite3.db'), 'utf8'),
    ).toBe('first');
  });

  it('keeps seven days, their photos, and files it did not make', async () => {
    fs.writeFileSync(path.join(root, 'before-profiles-x.db'), 'keep');
    await runOn(1);
    photos = ['b.webp'];
    for (let day = 2; day <= 7; day++) await runOn(day);
    expect(list('photos')).toContain('a.webp');

    await runOn(8);
    expect(list().filter((name) => name.startsWith('daily'))).toHaveLength(7);
    expect(list()).not.toContain('daily-2026-01-01');
    expect(list('photos')).toEqual(['b-nobg.webp', 'b.webp']);
    expect(list()).toContain('before-profiles-x.db');
  });

  it('deletes no photos when a copy is unreadable', async () => {
    await runOn(1);
    fs.writeFileSync(path.join(root, 'daily-2026-01-01/photos.json'), '{');
    photos = ['b.webp'];
    await runOn(2);
    expect(list('photos')).toContain('a.webp');
  });

  it('copies before an upgrade, but not a new or current database', async () => {
    await service.copyBeforeUpgrade();
    expect(list()).toEqual([]);

    pending = ['Migration2'];
    executed = [];
    await service.copyBeforeUpgrade();
    expect(list()).toEqual([]);

    executed = ['Migration1'];
    await service.copyBeforeUpgrade();
    expect(list()).toHaveLength(1);
    expect(list()[0]).toMatch(/^before-upgrade-/);
  });
});
