import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import webpush from 'web-push';
import { EntityManager } from '@mikro-orm/core';
import { getRepositoryToken } from '@mikro-orm/nestjs';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { User } from '../dal/entity/user.entity';
import { UserDevice } from '../dal/entity/userDevice.entity';
import { NotificationService } from './notification.service';

describe('NotificationService', () => {
  let service: NotificationService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => {
              switch (key) {
                case 'SITE_URL':
                  return 'https://mysite.com';
                default:
                  return '';
              }
            }),
          },
        },
        NotificationService,
        {
          provide: getRepositoryToken(User),
          useValue: {
            findOne: jest.fn(),
            find: jest.fn(),
            persistAndFlush: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(UserDevice),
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

    service = module.get<NotificationService>(NotificationService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});

describe('web push keys', () => {
  let folder: string;
  const start = (settings: Record<string, unknown>) => {
    const config = {
      get: (key: string) => settings[key],
      getOrThrow: (key: string) => settings[key],
    } as unknown as ConfigService;
    return new NotificationService(
      config,
      {} as never,
      {} as never,
      {} as never,
    );
  };

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'raeve-push-'));
  });
  afterEach(() => rmSync(folder, { recursive: true }));

  it('makes keys once and keeps them across restarts', () => {
    const settings = {
      PWA_ENABLED: true,
      DATA_PATH: join(folder, 'data'),
      SITE_URL: 'https://mysite.com',
    };
    const first = start(settings);
    expect(first.isEnabled()).toBe(true);
    expect(start(settings).publicKey).toBe(first.publicKey);
  });

  it.each(['', 'http://192.168.1.20:3000'])(
    'works when the address is %p, which push services refuse',
    (address) => {
      const settings = {
        PWA_ENABLED: true,
        DATA_PATH: folder,
        SITE_URL: address,
      };
      expect(start(settings).isEnabled()).toBe(true);
    },
  );

  it('prefers keys from the settings, unless they are placeholders', () => {
    const own = webpush.generateVAPIDKeys();
    const settings = {
      PWA_ENABLED: true,
      DATA_PATH: folder,
      SITE_URL: 'https://mysite.com',
      PUBLIC_VAPID_KEY: own.publicKey,
      PRIVATE_VAPID_KEY: own.privateKey,
    };
    expect(start(settings).publicKey).toBe(own.publicKey);
    const placeholder = start({ ...settings, PUBLIC_VAPID_KEY: 'replace-me' });
    expect(placeholder.isEnabled()).toBe(true);
    expect(placeholder.publicKey).not.toBe('replace-me');
  });

  it('stays off when the installable app is off', () => {
    const service = start({ DATA_PATH: folder, SITE_URL: 'https://a.com' });
    expect(service.isEnabled()).toBe(false);
    expect(readdirSync(folder)).toEqual([]);
  });
});
