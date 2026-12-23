import { labelFloor } from '../FieldRow';

/** B-49: inputs side by side start at the same y; the tallest label on a line sets every label's height. */
describe('labelFloor', () => {
  it('gives every cell on one line the tallest label (Qty 1 line, Item discount 2 lines)', () => {
    const cells = { a: { y: 0, label: 20 }, b: { y: 0, label: 20 }, c: { y: 0, label: 40 } };
    expect(labelFloor(cells, 'a')).toBe(40);
    expect(labelFloor(cells, 'c')).toBe(40);
  });
  it('keeps wrapped cells (another y) apart', () => {
    const cells = { a: { y: 0, label: 20 }, b: { y: 90, label: 60 } };
    expect(labelFloor(cells, 'a')).toBe(20);
    expect(labelFloor(cells, 'b')).toBe(60);
  });
  it('is 0 for a cell that has not reported yet', () => {
    expect(labelFloor({}, 'x')).toBe(0);
  });
});
