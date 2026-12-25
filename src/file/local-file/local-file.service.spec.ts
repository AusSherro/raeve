import { EntityManager } from '@mikro-orm/core';
import { getRepositoryToken } from '@mikro-orm/nestjs';
import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import fs from 'fs';
import { File } from '../../dal/entity/file.entity';
import { LocalFileService } from './local-file.service';

jest.mock('fs');

describe('LocalFileService', () => {
  let service: LocalFileService;

  beforeEach(async () => {
    jest.clearAllMocks();
    (fs.existsSync as jest.Mock).mockReturnValue(true);
    (fs.mkdirSync as jest.Mock).mockImplementation(() => {});

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LocalFileService,
        {
          provide: ConfigService,
          useValue: {
            getOrThrow: jest.fn(() => ''),
            get: jest.fn((_name: string, fallback: unknown) => fallback),
          },
        },
        {
          provide: getRepositoryToken(File),
          useValue: {
            findOne: jest.fn(),
            find: jest.fn(),
            persistAndFlush: jest.fn(),
          },
        },
        {
          provide: EntityManager,
          useValue: {
            query: jest.fn(),
            // you can mock other functions inside
            // the entity manager object, my case only needed query method
          },
        },
      ],
    }).compile();

    service = module.get<LocalFileService>(LocalFileService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it.each([
    'sqlite3.db',
    'app.log',
    '../canary.webp',
    '..\\canary.webp',
    '/etc/passwd',
    '.env',
    'a/b.webp',
    'x.webp.tmp',
  ])('refuses to read %s', async (name) => {
    await expect(service.get(name)).rejects.toBeInstanceOf(NotFoundException);
    expect(fs.createReadStream).not.toHaveBeenCalled();
  });

  it('reads stored images and their variants', async () => {
    const id = '3f0c2a52-1d9e-4f43-9f0b-0c8f0e8f7a11';
    for (const name of [`${id}.webp`, `${id}-nobg.webp`, `${id}-thumb.webp`]) {
      await service.get(name);
    }
    expect(fs.createReadStream).toHaveBeenCalledTimes(3);
  });
});
