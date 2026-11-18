// Map'in üzerine kurulu, sık kullanılan yardımcıları olan koleksiyon (önbellekler bunu kullanır)
export class Collection extends Map {
  find(fn) { for (const [key, value] of this) if (fn(value, key, this)) return value; return undefined }
  findKey(fn) { for (const [key, value] of this) if (fn(value, key, this)) return key; return undefined }
  filter(fn) { const out = new Collection(); for (const [key, value] of this) if (fn(value, key, this)) out.set(key, value); return out }
  map(fn) { return [...this].map(([key, value]) => fn(value, key, this)) }
  some(fn) { for (const [key, value] of this) if (fn(value, key, this)) return true; return false }
  every(fn) { for (const [key, value] of this) if (!fn(value, key, this)) return false; return true }
  reduce(fn, initial) { let acc = initial; for (const [key, value] of this) acc = fn(acc, value, key, this); return acc }
  first(count) { const values = [...this.values()]; return count === undefined ? values[0] : values.slice(0, count) }
  last(count) { const values = [...this.values()]; return count === undefined ? values.at(-1) : values.slice(-count) }
  random() { const values = [...this.values()]; return values[Math.floor(Math.random() * values.length)] }
  sort(compare = (a, b) => (a > b ? 1 : a < b ? -1 : 0)) { return new Collection([...this].sort(([, a], [, b]) => compare(a, b))) }
  toJSON() { return [...this.values()] }
}
