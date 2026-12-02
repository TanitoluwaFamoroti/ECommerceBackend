// server/tests/unit/pricing.test.js
import { describe, it, expect } from 'vitest';
import { calculateTotals } from '../../src/services/order.service.js';

describe('calculateTotals', () => {
  it('adds up line totals and charges flat shipping under the free-shipping threshold', () => {
    const totals = calculateTotals([
      { unitPrice: 1000, quantity: 2 },
      { unitPrice: 500, quantity: 1 },
    ]);
    expect(totals).toEqual({ subtotal: 2500, shipping: 1000, tax: 0, total: 3500 });
  });

  it('charges no shipping at exactly the threshold', () => {
    expect(calculateTotals([{ unitPrice: 10000, quantity: 1 }]).shipping).toBe(0);
  });

  it('still charges shipping one unit below the threshold', () => {
    expect(calculateTotals([{ unitPrice: 9999, quantity: 1 }]).shipping).toBe(1000);
  });

  it('charges no shipping on an empty cart', () => {
    expect(calculateTotals([])).toEqual({ subtotal: 0, shipping: 0, tax: 0, total: 0 });
  });

  it('always returns whole numbers', () => {
    const { subtotal, shipping, tax, total } = calculateTotals([{ unitPrice: 333, quantity: 3 }]);
    for (const n of [subtotal, shipping, tax, total]) expect(Number.isInteger(n)).toBe(true);
    expect(total).toBe(subtotal + shipping + tax);
  });
});