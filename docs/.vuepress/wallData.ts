/**
 * The support wall, drawn by components/SupportWall.vue on the home page and
 * the Support page. Edit WALL_DATA below by hand; nothing in the component
 * needs to change.
 *
 * Named and branded supporters:
 *   - A named gift is added on top of existing support. Never move squares
 *     out of `others` for it unless that exact gift is already counted there.
 *   - Its rectangle is at least the smallest for the logo's shape
 *     (support.html#logos) and the nearest to the amount given.
 *   - Its hover card shows the name, `site` and an optional `message`, never
 *     the amount (`hideGift: true`). Web addresses become links that open in
 *     a new tab; clicking the logo pins the card so they can be clicked.
 *   - The logo is the supporter's own, ideally SVG with width and height set,
 *     in public/wall/. It sits on white in both themes.
 *   - Only a supporter's public name goes in this file, never donor contact
 *     details.
 *
 * Claimed squares show as outlines and fill with ink as money is received.
 * Claims beyond the goal are reported as going to the Free Use Fund. On the
 * page, "claimed" is labelled "Pledged".
 *
 * Current base (December 7, 2026):
 *   six active monthly donors on better.giving, $125 + $70 + $20 + $20 +
 *     $20 + $3 = $258 a month (a $20 donor joined Nov 4, another Nov 17, and
 *     a third by bank transfer on Nov 24, 2026)
 *     pledged: 12 months of 2027 ($3,096) plus Nov and Dec 2026 payments
 *       ($516) = $3,612
 *     received so far: Nov 4 $20, Nov 7 $70, Nov 13 $125, Nov 17 $20,
 *       Nov 24 $3, Nov 24 $20 (bank transfer), Dec 4 $20 and Dec 7 $70 (the
 *       Nov 4 and Nov 7 donors' second payments) = $348
 *   $5,000 annual support, received
 *   one-time gifts, received: Oct 31 $2, Nov 15 $20, Nov 25 $70 (CAD 100.00
 *     = USD 70.07), Regent Bank $1,000, Nov 28 $25, Dec 5 $20 = $1,137
 *   others = { claimed: 3612 + 5000 + 1137 = 9749, received: 348 + 5000 + 1137 = 6485 }
 * Named on the wall, in addition to the above:
 *   Reflections Ministries (Ken Boa), $5,000, received, with its logo from
 *     December 4, 2026: a wide logo at 7 × 3 squares ($5,040, the nearest
 *     rectangle to the gift).
 * Amounts are gross gifts, before processing fees.
 * Only gifts made for the Free Use Bible API count. Gifts through the
 * "4th Gen Missions Form" on better.giving are for 4th Generation Missions
 * and never go on this wall (for example, Dec 5, 2026, $500, left off).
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
    /** A website, shown under the name on hover (for example "kenboa.org"). */
    site?: string;
    /** true leaves the squares, amount and percent received off the hover card. */
    hideGift?: boolean;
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
    others: { claimed: 9749, received: 6485 },
    supporters: [
        {
            name: 'Reflections Ministries',
            public: true,
            site: 'kenboa.org',
            message: 'Try out the Boa Study Bible at Bible.Kenboa.org!',
            hideGift: true,
            w: 7,
            h: 3,
            received: 5000,
            cadence: 'annual',
            logo: '/wall/reflections-ministries.svg',
        },
    ],
};
