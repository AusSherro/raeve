/** For the `outfit_rating` partial. `place` keeps ids on a page apart. */
export function ratingView(
  garmentIds: number[],
  liked: boolean | undefined,
  place: string,
) {
  return {
    place,
    garments: garmentIds.join(','),
    up: liked === true,
    down: liked === false,
  };
}
