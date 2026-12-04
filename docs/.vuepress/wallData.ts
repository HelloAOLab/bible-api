/**
 * The support wall, drawn by components/SupportWall.vue on the home page and
 * the Support page. Edit WALL_DATA below by hand; nothing in the component
 * needs to change.
 *
 * Claimed squares show as outlines and fill with ink as money is received.
 * Claims beyond the goal are reported as going to the Free Use Fund. On the
 * page, "claimed" is labelled "Pledged".
 *
 * Current base (November 28, 2026):
 *   five active monthly donors on better.giving, $125 + $70 + $20 + $20 + $3
 *     = $238 a month (a $20 donor joined Nov 4, another Nov 17, 2026)
 *     pledged: 12 months of 2027 ($2,856) plus Nov and Dec 2026 payments
 *       ($476) = $3,332
 *     received so far: Nov 4 $20, Nov 7 $70, Nov 13 $125, Nov 17 $20,
 *       Nov 24 $3 = $238
 *   $5,000 annual support, received
 *   one-time gifts, received: Oct 31 $2, Nov 15 $20, Nov 25 $70 (CAD 100.00
 *     = USD 70.07), Regent Bank $1,000, Nov 28 $25 = $1,117
 *   others = { claimed: 3332 + 5000 + 1117 = 9449, received: 238 + 5000 + 1117 = 6355 }
 * The $5,000 annual gift is Reflections Ministries (Ken Boa), named on the
 * wall with its logo from December 4, 2026: a wide logo at 7 × 3 squares
 * ($5,040, the nearest rectangle to the gift). Its 21 squares come out of
 * `others`, so the wall's totals do not change:
 *   others = { claimed: 9449 - 5040 = 4409, received: 6355 - 5000 = 1355 }
 * Amounts are gross gifts, before processing fees.
 * Shown anonymously until each donor agrees to be named.
 *
 * Cutoff rule: AO Lab is already funded through December 2026, so all
 * support received from October 27, 2026 counts toward the 2027 wall,
 * including monthly payments made in November and December 2026 (Craig's
 * call, until he says otherwise).
 */

export interface WallSupporter {
    /** Shown when `public` is true. */
    name: string;
    /** false shows "Anonymous". */
    public: boolean;
    kind?: 'Individual' | 'Nonprofit' | 'Business';
    /** The rectangle, in squares: w × h × unit = claimed. */
    w: number;
    h: number;
    /** Dollars received so far this year. */
    received: number;
    cadence: 'monthly' | 'annual' | 'one-time';
    /** Adds the folded corner, and is shown on hover. */
    story?: string;
    /** Up to 80 characters, shown on hover. */
    message?: string;
    /**
     * Drawn inside the rectangle on white, from .vuepress/public (so
     * "/wall/lumen.svg" is .vuepress/public/wall/lumen.svg). Sizing guide:
     * support.html#logos
     */
    logo?: string;
    /** Optional spot, as fractions across and down. */
    at?: [number, number];
}

export interface WallData {
    /** The wall's year. */
    year: number;
    /** The wall's total, in dollars. */
    goal: number;
    /** One square's yearly amount, in dollars. */
    unit: number;
    /**
     * Running totals for everyone not listed by name: their squares fill
     * from the top of the wall in order. `claimed` is what has been committed
     * for the year; `received` is what has arrived.
     */
    others: { claimed: number; received: number };
    /** One entry per named or story-bearing supporter. */
    supporters: WallSupporter[];
}

export const WALL_DATA: WallData = {
    year: 2027,
    goal: 500000,
    unit: 240,
    others: { claimed: 4409, received: 1355 },
    supporters: [
        {
            name: 'Reflections Ministries',
            public: true,
            kind: 'Nonprofit',
            w: 7,
            h: 3,
            received: 5000,
            cadence: 'annual',
            logo: '/wall/reflections-ministries.svg',
        },
    ],
};
