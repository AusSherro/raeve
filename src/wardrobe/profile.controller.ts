import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { CookieOptions, Response } from 'express';
import { ConfigService } from '@nestjs/config';
import {
  PROFILE_COLORS,
  PROFILE_COOKIE,
  ProfileService,
} from '../profile/profile.service';
import { GarmentService } from './garment.service';

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** The "who's dressing?" switcher.  It is a convenience, not access control. */
@Controller('profiles')
export class ProfileController {
  constructor(
    private readonly profileService: ProfileService,
    private readonly garmentService: GarmentService,
    private readonly configService: ConfigService,
  ) {}

  @Get()
  async index(@Res() res: Response, @Query('next') next?: string) {
    const count = (await this.profileService.findAll()).length;
    const profilesEnabled = this.profileService.isEnabled();
    // The start page is where the first person writes their name.
    if (profilesEnabled && !count) return res.redirect('/');
    res.render('profiles/index', {
      canDelete: count > 1,
      profilesEnabled,
      colors: PROFILE_COLORS,
      next: this.safeNext(next),
    });
  }

  @Post()
  async create(
    @Body() body: { name?: string; color?: string } | undefined,
    @Res() res: Response,
  ) {
    const isFirst = !(await this.profileService.findAll()).length;
    const profile = await this.profileService.create(body?.name, body?.color);
    if (!isFirst) return res.redirect(303, '/profiles');
    this.remember(res, profile.id);
    return res.redirect(303, '/wardrobe');
  }

  @Post(':id/select')
  async select(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { next?: string } | undefined,
    @Res() res: Response,
  ) {
    await this.profileService.findProfile(id);
    this.remember(res, id);
    return res.redirect(303, this.safeNext(body?.next));
  }

  @Post(':id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { name?: string; color?: string } | undefined,
    @Res() res: Response,
  ) {
    await this.profileService.update(id, body?.name, body?.color);
    return res.redirect(303, '/profiles');
  }

  /** `items` is the id of the profile that takes the wardrobe, or "delete". */
  @Post(':id/delete')
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { items?: string } | undefined,
    @Res() res: Response,
  ) {
    if (body?.items === 'delete') {
      await this.profileService.findProfile(id);
      if ((await this.profileService.findAll()).length < 2) {
        throw new BadRequestException('The last profile cannot be deleted');
      }
      await this.garmentService.removeAllOwnedBy(id);
      await this.profileService.remove(id);
    } else {
      await this.profileService.removeAndMove(id, Number(body?.items));
    }
    return res.redirect(303, '/profiles');
  }

  private remember(res: Response, id: number): void {
    const options: CookieOptions = {
      maxAge: ONE_YEAR_MS,
      httpOnly: true,
      sameSite: 'lax',
      secure:
        this.configService.get<boolean>('ACCESS_TOKEN_COOKIE_SECURE') ?? false,
      path: '/',
    };
    res.cookie(PROFILE_COOKIE, String(id), options);
  }

  /** Only same-site paths, so the link can't send anyone elsewhere. */
  private safeNext(next?: string): string {
    return typeof next === 'string' && /^\/(?![/\\])/.test(next)
      ? next
      : '/wardrobe';
  }
}
