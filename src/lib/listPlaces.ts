/** The row that was selected, and the row that was at the top of the scroll area. */
type ListPlace = {
  selected?: { key: string; index: number };
  /** `offset` is how far that row was scrolled past the top; `top` serves when it is gone. */
  scrolled?: { key: string; offset: number; top: number };
};

const places = new Map<string, ListPlace>();

/** Where the reader was in the list called `list`, kept until the app is closed. */
export function listPlace(list: string): ListPlace {
  return places.get(list) ?? {};
}

export function keepListPlace(list: string, place: ListPlace): void {
  places.set(list, { ...places.get(list), ...place });
}

export function forgetListPlaces(): void {
  places.clear();
}
