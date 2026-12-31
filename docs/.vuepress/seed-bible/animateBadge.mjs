/**
 * Makes the animated copy of a badge or icon, for sites that want one without
 * running a script: the mark grows in a box just big enough for it, then the
 * box widens, the mark slides to its place and the words fade in.
 *
 * It plays inside an ordinary `<img>`, and ends as the badge it was made
 * from. The timings match `data-animate` in Seed Bible's widget.js
 * (packages/seed-bible/seed-bible/widget/), and the mark's pieces are the
 * app's own (components/seedBibleIconShape.ts), in the same 555 x 298 space.
 */
const MARK =
    'm331.11 57.54c7.57-3.65 16.62-4.99 26.18-3.88 73.91 8.58 144.62 15.2 197.44 4.67v-54.36c-44.45 12.58-118.68 5.53-191.34-2.9-19.53-2.27-38.64 0.77-55.26 8.78-11.78 5.67-22.08 13.37-30.56 22.57-8.48-9.2-18.77-16.9-30.55-22.57-16.63-8.01-35.73-11.05-55.26-8.78-72.66 8.43-146.9 15.48-191.35 2.9v54.36c52.83 10.53 123.54 3.91 197.45-4.67 9.55-1.11 18.6 0.23 26.17 3.88 16.52 7.96 26.89 24.29 27.07 42.62v10.89q-2.01-1.09-4.08-2.09c-16.63-8.01-35.73-11.04-55.26-8.78-72.66 8.44-146.9 15.49-191.35 2.9v54.36c52.83 10.53 123.54 3.91 197.45-4.67 9.55-1.11 18.6 0.24 26.17 3.88 16.52 7.96 26.89 24.29 27.07 42.63v6.01h-250.69v52.94h250.69v39.77h52.94v-39.77h250.69v-52.94h-250.69v-6.01c0.18-18.34 10.56-34.67 27.07-42.63 7.57-3.64 16.62-4.99 26.18-3.88 73.91 8.58 144.62 15.2 197.44 4.67v-54.36c-44.44 12.59-118.68 5.54-191.34-2.9-19.53-2.26-38.64 0.77-55.26 8.78q-2.07 1-4.09 2.09v-10.89c0.18-18.33 10.56-34.66 27.07-42.62z';

const BRANCHES = [
    ['l1', 'left', '0,205.29 253,205.29 253,258.23 0,258.23', 231, 0.36],
    [
        'r1',
        'right',
        '302.14,205.29 555.14,205.29 555.14,258.23 302.14,258.23',
        231,
        0.36,
    ],
    ['l2', 'left', '0,80 200,80 253,106 253,205.29 0,205.29', 155, 0.41],
    [
        'r2',
        'right',
        '555.14,80 355.14,80 302.14,106 302.14,205.29 555.14,205.29',
        155,
        0.41,
    ],
    ['l3', 'left', '0,0 253,0 253,106 200,80 0,80', 60, 0.46],
    [
        'r3',
        'right',
        '555.14,0 302.14,0 302.14,106 355.14,80 555.14,80',
        60,
        0.46,
    ],
];
const SIDES = {
    left: { hinge: 251.1, fold: 125, inner: [122, 138], outer: [0, 128] },
    right: {
        hinge: 304.04,
        fold: 430.14,
        inner: [295, 138.14],
        outer: [427.14, 128],
    },
};

const DEFS = [
    `<path id="m" d="${MARK}"/>`,
    '<clipPath id="t"><rect class="trunk" x="251.1" width="52.94" height="298"/></clipPath>',
    ...BRANCHES.map(
        ([id, , points]) =>
            `<clipPath id="${id}"><polygon points="${points}"/></clipPath>`
    ),
    ...Object.entries(SIDES).flatMap(([side, page]) =>
        ['inner', 'outer'].map(
            (half) =>
                `<clipPath id="${side}-${half}"><rect x="${page[half][0]}" width="${page[half][1]}" height="298"/></clipPath>`
        )
    ),
].join('');

const PIECES = [
    '<g class="pieces"><ellipse class="seed" cx="277.57" cy="280" rx="22" ry="15"/>',
    ...BRANCHES.map(([id, side, , y, delay]) => {
        const { hinge, fold } = SIDES[side];
        const piece = (half) =>
            `<g clip-path="url(#${side}-${half})"><use href="#m" clip-path="url(#${id})"/></g>`;
        const style = (x) =>
            `style="transform-origin:${x}px ${y}px;animation-delay:${delay}s"`;
        return `<g class="page" ${style(hinge)}>${piece('inner')}<g class="edge ${side}" ${style(fold)}>${piece('outer')}</g></g>`;
    }),
    // Above the pages, so their hinge ends tuck behind the trunk.
    '<use href="#m" clip-path="url(#t)"/></g><use class="whole" href="#m"/>',
].join('');

const GROW = `
.box{transform-box:fill-box;transform-origin:center;animation:box .25s cubic-bezier(.34,1.56,.64,1) backwards}
.pieces{animation:pieces .9s step-end both}
.whole{animation:whole .9s step-end both}
.seed{transform-box:fill-box;transform-origin:center;animation:seed .18s cubic-bezier(.34,1.56,.64,1) both}
.trunk{transform-box:fill-box;transform-origin:bottom;animation:trunk .3s cubic-bezier(.2,.9,.3,1) .12s both}
.page,.edge{transform-box:view-box;animation:page .42s cubic-bezier(.25,.8,.4,1) both}
.edge{animation-name:edge;animation-timing-function:ease}
.left{--lift:20deg}
.right{--lift:-20deg}
@keyframes box{from{opacity:0;transform:scale(.6)}}
@keyframes pieces{from{opacity:1}to{opacity:0}}
@keyframes whole{from{opacity:0}to{opacity:1}}
@keyframes seed{from{transform:scale(0)}}
@keyframes trunk{from{transform:scaleY(0)}}
@keyframes page{0%{opacity:0;transform:scaleX(0)}10%{opacity:1}70%,to{opacity:1;transform:scaleX(1)}}
@keyframes edge{0%,25%{transform:scaleX(.2) skewY(var(--lift))}75%{transform:scaleX(1.06) skewY(calc(var(--lift)/-5))}to{transform:none}}`;

const widen = (width, markX, markWidth) => `
.box{animation:box .25s cubic-bezier(.34,1.56,.64,1) backwards,widen .55s cubic-bezier(.65,0,.2,1) 1.05s backwards}
.slide{animation:slide .55s cubic-bezier(.65,0,.2,1) 1.05s backwards}
.words{animation:fade .35s ease-out 1.3s backwards}
@keyframes widen{from{x:${width / 2 - 31.5}px;width:63px}}
@keyframes slide{from{transform:translateX(${(width - markWidth) / 2 - markX}px)}}
@keyframes fade{from{opacity:0}}`;

const styles = (css) =>
    `<style>@media (prefers-reduced-motion:no-preference){${css}\n}\n@media (prefers-reduced-motion:reduce){.pieces{display:none}}</style>`;

/** The animated copy of the mark by itself, which the plain HTML card uses. */
export function animateMark(svg) {
    return svg.replace(
        /<path fill="([^"]+)"[^>]*>/,
        (_, fill) =>
            `${styles(GROW)}<defs>${DEFS}</defs><g fill="${fill}">${PIECES}</g>`
    );
}

/** The animated copy of a badge's or icon's SVG. */
export function animateBadge(svg) {
    const parts =
        /^(<svg[^>]* width="(\d+)"[^>]*>)(<title>.*?<\/title>)<rect ([^>]*)\/>(<g [^>]*>)<svg x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"[^>]*>.*?<\/svg>(.*)<\/g><\/svg>\s*$/s.exec(
            svg
        );
    if (!parts) {
        throw new Error('animateBadge.mjs does not know this badge’s layout.');
    }
    const [, open, width, title, box, group, x, y, markWidth, height, words] =
        parts;
    const css =
        GROW +
        (words ? widen(Number(width), Number(x), Number(markWidth)) : '');
    return [
        open,
        title,
        styles(css),
        `<defs>${DEFS}</defs>`,
        `<rect class="box" ${box}/>`,
        group,
        `<g class="slide"><svg x="${x}" y="${y}" width="${markWidth}" height="${height}" viewBox="0 0 555 298">${PIECES}</svg></g>`,
        words && `<g class="words">${words}</g>`,
        '</g></svg>\n',
    ].join('');
}
