/** What to add and remove so a country item's sold-out colours match the submitted ones. */
export function planSoldOutSync(validColorIds: string[], existingIds: string[], submittedIds: string[]) {
  const valid = new Set(validColorIds);
  const wanted = new Set(submittedIds.filter((colorId) => valid.has(colorId)));
  const existing = new Set(existingIds);
  return {
    insert: [...wanted].filter((colorId) => !existing.has(colorId)),
    remove: existingIds.filter((colorId) => !wanted.has(colorId)),
  };
}
