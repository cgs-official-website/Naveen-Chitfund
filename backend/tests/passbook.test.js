import { jest } from '@jest/globals';

// The pure schedule logic needs no database
jest.unstable_mockModule('../src/db.js', () => ({ query: jest.fn(), pool: {} }));

const { classifyInstallments, dueDateFor, receiptNumberFor } = await import('../src/services/passbookService.js');

const row = (month, status = 'PENDING', due_date = null) => ({ id: `i${month}`, month_number: month, status, due_date });
// First auction on 31 Jan 2027 (IST) is month 1
const anchor = { parts: { y: 2027, m: 1, d: 31 }, month: 1 };

describe('passbook installment schedule', () => {
    test('due date = first auction date + (month - first month) months, clamped to month end', () => {
        expect(dueDateFor(row(1), anchor)).toBe('2027-01-31');
        expect(dueDateFor(row(2), anchor)).toBe('2027-02-28');
        expect(dueDateFor(row(3), anchor)).toBe('2027-03-31');
        expect(dueDateFor(row(13), anchor)).toBe('2028-01-31');
    });

    test('no scheduled auction => due date is null (nothing invented)', () => {
        expect(dueDateFor(row(1), undefined)).toBeNull();
    });

    test('a stored installments.due_date wins over the derived one', () => {
        expect(dueDateFor(row(2, 'PENDING', '2027-05-05'), anchor)).toBe('2027-05-05');
    });

    test('only overdue + current-month installments are open; future months stay UPCOMING', () => {
        // today = 10 Feb 2027: M1 (31 Jan) overdue, M2 (28 Feb) this month, M3 (31 Mar) next month
        const out = classifyInstallments([row(1), row(2), row(3), row(4)], anchor, '2027-02-10');
        expect(out.map((i) => i.uiStatus)).toEqual(['OVERDUE', 'PENDING', 'UPCOMING', 'UPCOMING']);
        // only the earliest unpaid one is payable at a time (paid in order)
        expect(out.map((i) => i.canPay)).toEqual([true, false, false, false]);

        // M1 paid -> M2 (this month) opens, M3 stays locked
        const afterM1 = classifyInstallments([row(1, 'PAID'), row(2), row(3)], anchor, '2027-02-10');
        expect(afterM1.map((i) => i.uiStatus)).toEqual(['PAID', 'PENDING', 'UPCOMING']);
        expect(afterM1.map((i) => i.canPay)).toEqual([false, true, false]);

        // M2 paid too -> nothing left to pay this month
        const afterM2 = classifyInstallments([row(1, 'PAID'), row(2, 'PAID'), row(3)], anchor, '2027-02-10');
        expect(afterM2.map((i) => i.canPay)).toEqual([false, false, false]);

        // next month starts -> M3 opens
        const march = classifyInstallments([row(1, 'PAID'), row(2, 'PAID'), row(3)], anchor, '2027-03-01');
        expect(march.map((i) => i.uiStatus)).toEqual(['PAID', 'PAID', 'PENDING']);
        expect(march[2].canPay).toBe(true);
    });

    test('no due date yet: only the first installment is open', () => {
        const out = classifyInstallments([row(1), row(2)], undefined, '2027-02-10');
        expect(out.map((i) => i.uiStatus)).toEqual(['PENDING', 'UPCOMING']);
        expect(out.map((i) => i.canPay)).toEqual([true, false]);
    });

    test('paid installments are never overdue', () => {
        const out = classifyInstallments([row(1, 'PAID'), row(2, 'PAID')], anchor, '2030-01-01');
        expect(out.every((i) => i.uiStatus === 'PAID')).toBe(true);
    });

    test('receipt numbers are deterministic', () => {
        const p = { id: 'abcdef12-0000-0000-0000-000000000000', created_at: '2026-11-02T05:30:00.000Z' };
        expect(receiptNumberFor(p)).toBe('NCF-R-20261102-ABCDEF');
    });
});
