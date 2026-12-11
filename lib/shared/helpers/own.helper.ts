/**
 * The own value of `key`, never one `Object.prototype` lends: a field, counter, channel or point
 * named `constructor` or `toString` must not find Object's member.
 */
const own = <T>(
  record: Readonly<Record<string, T>>,
  key: string
): T | undefined => (Object.hasOwn(record, key) ? record[key] : undefined);

export { own };
