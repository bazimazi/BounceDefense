/** Object.hasOwn is missing on older Android WebViews, including during save migration. */
export function hasOwn(object: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}
