import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { getRepositoryToken } from '@mikro-orm/nestjs';
import { Test, TestingModule } from '@nestjs/testing';
import { CalendarService } from './calendar.service';
import { todayAsUtcDate } from './local-date';
import { OutfitCalendar } from '../dal/entity/outfit-calendar.entity';
import { Outfit } from '../dal/entity/outfit.entity';
import { User } from '../dal/entity/user.entity';

describe('CalendarService', () => {
  let service: CalendarService;
  let calendarRepo: any;
  let outfitRepo: any;
  let userRepo: any;

  const mockEntityManager = {
    persistAndFlush: jest.fn(),
    flush: jest.fn(),
    removeAndFlush: jest.fn(),
  };

  beforeEach(async () => {
    calendarRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      create: jest.fn((data) => ({ ...data, id: 1 })),
      getEntityManager: jest.fn(() => mockEntityManager),
    };
    outfitRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
    };
    userRepo = {
      findOneOrFail: jest.fn().mockResolvedValue({ id: 1 }),
      getReference: jest.fn((id) => ({ id })),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CalendarService,
        { provide: getRepositoryToken(OutfitCalendar), useValue: calendarRepo },
        { provide: getRepositoryToken(Outfit), useValue: outfitRepo },
        { provide: getRepositoryToken(User), useValue: userRepo },
      ],
    }).compile();

    service = module.get<CalendarService>(CalendarService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findWeek', () => {
    it('should return 7 days starting from Sunday', async () => {
      // Wednesday April 22, 2026
      const anchor = new Date('2026-04-22');
      const week = await service.findWeek(anchor, 1);
      expect(week.days).toHaveLength(7);
      // Week start should be Sunday (April 19)
      expect(week.weekStart.getUTCDay()).toBe(0);
    });

    it('should bucket entries into correct days', async () => {
      const anchor = new Date('2026-04-22');
      const sundayDate = new Date('2026-04-19');
      calendarRepo.find.mockResolvedValue([
        {
          id: 1,
          date: sundayDate,
          outfit: { unwrap: () => ({ garments: { getItems: () => [] } }) },
        },
      ]);
      const week = await service.findWeek(anchor, 1);
      expect(week.days[0].entries).toHaveLength(1);
      expect(week.days[1].entries).toHaveLength(0);
    });
  });

  describe('create', () => {
    it('should create calendar entry for valid outfit', async () => {
      outfitRepo.findOne.mockResolvedValue({ id: 1 });
      const dto = { date: new Date('2026-04-22'), outfitId: 1 };
      await service.create(dto, 1);
      expect(calendarRepo.create).toHaveBeenCalled();
      expect(userRepo.getReference).toHaveBeenCalledWith(1, {
        wrapped: true,
      });
      expect(mockEntityManager.persistAndFlush).toHaveBeenCalled();
    });

    it('should throw NotFoundException for missing outfit', async () => {
      outfitRepo.findOne.mockResolvedValue(null);
      const dto = { date: new Date('2026-04-22'), outfitId: 999 };
      await expect(service.create(dto, 1)).rejects.toThrow('Outfit not found');
    });
  });

  describe('remove', () => {
    it('should remove owned entry', async () => {
      calendarRepo.findOne.mockResolvedValue({
        id: 1,
        owner: { id: 1 },
      });
      await service.remove(1, 1);
      expect(mockEntityManager.removeAndFlush).toHaveBeenCalled();
    });

    it('should throw ForbiddenException for wrong owner', async () => {
      calendarRepo.findOne.mockResolvedValue({
        id: 1,
        owner: { id: 2 },
      });
      await expect(service.remove(1, 1)).rejects.toThrow();
    });
  });

  describe('toggleWorn', () => {
    const outfit = {
      unwrap: () => ({ garments: { loadItems: () => Promise.resolve([]) } }),
    };

    it('dates a wear on the planned day when that has passed', async () => {
      const entry = { id: 1, date: new Date('2026-03-04'), owner: { id: 1 } };
      calendarRepo.findOne.mockResolvedValue(entry);
      const { wornAt } = await service.toggleWorn(1, 1);
      expect(wornAt).toEqual(new Date(2026, 2, 4, 12));
    });

    it('should set wornAt when null', async () => {
      const date = todayAsUtcDate();
      const entry = { id: 1, date, wornAt: null, owner: { id: 1 }, outfit };
      calendarRepo.findOne.mockResolvedValue(entry);
      const result = await service.toggleWorn(1, 1);
      expect(result.wornAt).toBeDefined();
      expect(mockEntityManager.flush).toHaveBeenCalled();
    });

    it('should clear wornAt when already set', async () => {
      const entry = { id: 1, wornAt: new Date(), owner: { id: 1 }, outfit };
      calendarRepo.findOne.mockResolvedValue(entry);
      const result = await service.toggleWorn(1, 1);
      expect(result.wornAt).toBeUndefined();
    });
  });

  describe('move', () => {
    const friday = new Date('2026-04-24');

    it('plans the outfit for the other day', async () => {
      const entry = { id: 1, date: new Date('2026-04-22'), owner: { id: 1 } };
      calendarRepo.findOne.mockResolvedValue(entry);
      await service.move(1, friday, 1);
      expect(entry.date).toEqual(friday);
      expect(mockEntityManager.flush).toHaveBeenCalled();
    });

    it('leaves an outfit on the day it was worn', async () => {
      const date = new Date('2026-04-22');
      const entry = { id: 1, date, wornAt: date, owner: { id: 1 } };
      calendarRepo.findOne.mockResolvedValue(entry);
      await expect(service.move(1, friday, 1)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(entry.date).toBe(date);
    });

    it("does not move someone else's outfit", async () => {
      const entry = { id: 1, date: new Date('2026-04-22'), owner: { id: 2 } };
      calendarRepo.findOne.mockResolvedValue(entry);
      await expect(service.move(1, friday, 1)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });
  });

  describe('findOutfitsForUser', () => {
    it('should find outfits scoped to user', async () => {
      await service.findOutfitsForUser(1);
      expect(outfitRepo.find).toHaveBeenCalledWith(
        { owner: { id: 1 } },
        expect.any(Object),
      );
    });

    it('should find ownerless outfits in no-auth mode', async () => {
      await service.findOutfitsForUser(undefined);
      expect(outfitRepo.find).toHaveBeenCalledWith(
        { owner: null },
        expect.any(Object),
      );
    });
  });

  it('rejects an invalid date', async () => {
    await expect(
      service.create({ date: new Date('nope'), outfitId: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("uses the server's local date for today", () => {
    // 8am on 26 December in Sydney, when UTC is still on the 25th
    const morning = new Date('2026-12-25T21:00:00Z');
    jest.spyOn(morning, 'getFullYear').mockReturnValue(2026);
    jest.spyOn(morning, 'getMonth').mockReturnValue(11);
    jest.spyOn(morning, 'getDate').mockReturnValue(26);
    expect(todayAsUtcDate(morning).toISOString().slice(0, 10)).toBe(
      '2026-12-26',
    );
  });

  // Run with TZ=America/New_York to exercise the clock change on 8 March.
  it('gives each day of the week a UTC midnight', async () => {
    const week = await service.findWeek(new Date('2026-03-10'), 1);
    expect(week.days.map((d) => d.date.toISOString())).toEqual(
      ['08', '09', '10', '11', '12', '13', '14'].map(
        (day) => `2026-03-${day}T00:00:00.000Z`,
      ),
    );
  });
});
