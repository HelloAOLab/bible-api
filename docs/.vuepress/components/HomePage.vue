<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import {
    RouteLink,
    usePageFrontmatter,
    usePageLang,
    withBase,
} from 'vuepress/client';
import SiteFooter from './SiteFooter.vue';
import SupportWall from './SupportWall.vue';
import TestimonyRiver from './TestimonyRiver.vue';
import RelayTimeline from './RelayTimeline.vue';
import VerseQuote from './VerseQuote.vue';
import {
    useLabels,
    useLocalePage,
    useLocalePath,
} from '../composables/useLocale';
import { fillLabel, labelHtml } from '../composables/formatLabel';
import { useVerses } from '../composables/useVerses';
import { LICENCE_ROWS } from '../licenceRows';
import { useCounts } from '../composables/useCounts';
import type { Labels } from '../labels';

const DISCORD_URL = 'https://discord.com/invite/NbEZMCJmqC';

const localePath = useLocalePath();
const localePage = useLocalePage();
const labels = useLabels();
const frontmatter = usePageFrontmatter();
const lang = usePageLang();
const verses = useVerses();

const formatCount = (n: number) => {
    try {
        return n.toLocaleString(lang.value);
    } catch {
        return n.toLocaleString('en-US');
    }
};

/* ---------- live translation counts ---------- */

// Filled from the live catalog once mounted. See composables/useCounts.ts.
const { translationCount, languageCount, licenceCounts } = useCounts();

const translations = computed(() => formatCount(translationCount.value));
const languages = computed(() => formatCount(languageCount.value));

/* ---------- the comparison table ---------- */

type Mark = 'y' | 'p' | 'n';
const markLabel = computed<Record<Mark, string>>(() => ({
    y: labels.value.home.markYes,
    p: labels.value.home.markConditional,
    n: labels.value.home.markNotGranted,
}));

type CompareColumn = keyof Labels['home']['compareColumns'];
const COMPARE_COLUMNS: CompareColumn[] = [
    'account',
    'usage',
    'permission',
    'storage',
    'openSource',
];

// The notes for each cell are in labels.json, under the same row and column.
const COMPARE_ROWS: {
    id: keyof Labels['home']['compareRows'];
    name: string;
    ours?: boolean;
    marks: Mark[];
}[] = [
    {
        id: 'ours',
        name: 'Free Use Bible API',
        ours: true,
        marks: ['y', 'y', 'y', 'y', 'y'],
    },
    { id: 'apiBible', name: 'API.Bible', marks: ['n', 'n', 'n', 'p', 'p'] },
    {
        id: 'youVersion',
        name: 'YouVersion Platform',
        marks: ['n', 'n', 'n', 'p', 'p'],
    },
    {
        id: 'bibleBrain',
        name: 'Bible Brain',
        marks: ['n', 'n', 'n', 'p', 'y'],
    },
];

const compareRows = computed(() =>
    COMPARE_ROWS.map((row) => ({
        ...row,
        cells: COMPARE_COLUMNS.map(
            (column, i) =>
                [
                    row.marks[i],
                    labels.value.home.compareRows[row.id][column],
                ] as [Mark, string]
        ),
    }))
);

/* ---------- what copyright terms forbid ---------- */

const FORBIDDEN: (keyof Labels['home']['forbidden'])[] = [
    'copying',
    'translating',
    'revising',
    'adapting',
    'distributing',
];

/* ---------- the API's translations by licence ---------- */

// The counts come from licenceCounts, which is filled from the live catalog.
type Use = keyof Labels['home']['licenceUses'];
const USES: Use[] = ['copy', 'translate', 'revise', 'adapt', 'distribute'];
const LICENCE_GROUPS: {
    id: keyof Labels['home']['licenceGroups'];
    restricted?: boolean;
    rows: {
        id: keyof Labels['home']['licenceRows'];
        marks: Mark[];
    }[];
}[] = [
    {
        id: 'ideal',
        rows: [
            {
                id: 'publicDomain',
                marks: ['y', 'y', 'y', 'y', 'y'],
            },
        ],
    },
    {
        id: 'viable',
        rows: [
            { id: 'attribution', marks: ['y', 'y', 'y', 'y', 'y'] },
            { id: 'shareAlike', marks: ['y', 'p', 'p', 'p', 'y'] },
        ],
    },
    {
        id: 'restricted',
        restricted: true,
        rows: [
            {
                id: 'noDerivatives',
                marks: ['y', 'n', 'n', 'n', 'y'],
            },
            {
                id: 'nonCommercialNoDerivatives',
                marks: ['p', 'n', 'n', 'n', 'p'],
            },
            { id: 'other', marks: ['p', 'p', 'p', 'p', 'p'] },
        ],
    },
];
const licenceTotal = computed(() =>
    LICENCE_ROWS.reduce((sum, row) => sum + licenceCounts.value[row], 0)
);

const licenceMark = computed<Record<Mark, string>>(() => ({
    y: labels.value.home.markAllowed,
    p: labels.value.home.markSomeCases,
    n: labels.value.home.markForbidden,
}));

const licenceGroups = computed(() =>
    LICENCE_GROUPS.map((group) => ({
        ...group,
        name: labels.value.home.licenceGroups[group.id],
        total: formatCount(
            group.rows.reduce((s, r) => s + licenceCounts.value[r.id], 0)
        ),
        rows: group.rows.map((row) => ({
            ...row,
            ...labels.value.home.licenceRows[row.id],
            total: formatCount(licenceCounts.value[row.id]),
            width:
                (
                    (licenceCounts.value[row.id] / (licenceTotal.value || 1)) *
                    100
                ).toFixed(2) + '%',
            marks: row.marks.map((mark, i) => ({
                mark,
                use: labels.value.home.licenceUses[USES[i]],
                title: fillLabel(labels.value.home.markFor, {
                    use: labels.value.home.licenceUses[USES[i]],
                    mark: licenceMark.value[mark],
                }),
            })),
        })),
    }))
);

const FLYWHEEL: (keyof Labels['home']['flywheel'])[] = [
    'start',
    'build',
    'release',
    'next',
];

type FaqId = keyof Labels['home']['faq'];
const FAQ_ANSWERS: Record<FaqId, true> = {
    problem: true,
    attribution: true,
    shareAlike: true,
    conditions: true,
    money: true,
    nonCommercial: true,
};

/* ---------- motion: the struck words (the relay is RelayTimeline.vue) ---------- */

const reducedMotion = () =>
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/* The string of lights hung from the milestone band: a row of swags, each a
   wire that sags between two hooks tucked behind the band, with bulbs
   hanging off it. The swags vary in depth so the strand looks hand hung.
   CSS does the blinking. Tones: 0 red, 1 green, alternating. */
const TONES = [0, 1];
// One swag's drawing width. CSS sizes each swag to about an eighth of the
// screen, so a desktop shows about 8 loops and a phone 2 or 3.
const SWAG = 210;
const swags = Array.from({ length: 16 }, (_, i) => {
    const depth = [26, 31, 23, 29][i % 4];
    // A quadratic from (0, -3) to (SWAG, -3) whose lowest point is `depth`.
    const cy = 2 * depth + 3;
    const at = (t: number) => {
        const u = 1 - t;
        const x = 2 * u * t * (SWAG / 2) + t * t * SWAG;
        const y = u * u * -3 + 2 * u * t * cy + t * t * -3;
        const dy = 2 * u * (cy + 3) + 2 * t * (-3 - cy);
        const dx = SWAG;
        // Bulbs hang mostly down, leaning a little with the wire.
        const lean = (Math.atan2(dy, dx) * 180) / Math.PI;
        return { x, y, r: lean * 0.55 };
    };
    return {
        wire: `M0 -3 Q${SWAG / 2} ${cy} ${SWAG} -3`,
        bulbs: [0.17, 0.33, 0.5, 0.67, 0.83].map((t, k) => ({
            ...at(t),
            tone: TONES[(i * 5 + k) % TONES.length],
        })),
    };
});

/* The banner text, split so only the number ("150+ million", or the
   number in each translation) blinks white, green, red. */
const NUMBER =
    /[0-9\u09e6-\u09ef](?:[0-9\u09e6-\u09ef.,\s]*[0-9\u09e6-\u09ef])?\+?(?:\s*million|億[0-9,]*万|亿)?\+?/;
const milestoneParts = computed(() => {
    const text = labels.value.home.milestone;
    const m = text.match(NUMBER);
    if (!m || m.index === undefined) return [{ t: text, blink: false }];
    return [
        { t: text.slice(0, m.index), blink: false },
        { t: m[0], blink: true },
        { t: text.slice(m.index + m[0].length), blink: false },
    ].filter((p) => p.t);
});
const struck = ref<HTMLElement>();
const struckArmed = ref(false);
const struckOn = ref(false);

const cleanups: (() => void)[] = [];

/** Runs `then` once `el` is this far into view. */
function whenVisible(
    el: HTMLElement | undefined,
    threshold: number,
    then: () => void
) {
    if (!el) return;
    if (!('IntersectionObserver' in window)) {
        then();
        return;
    }
    const io = new IntersectionObserver(
        (entries) => {
            if (entries[0].isIntersecting) {
                then();
                io.disconnect();
            }
        },
        { threshold }
    );
    io.observe(el);
    cleanups.push(() => io.disconnect());
}

/* ---------- the cause heading ---------- */

// A label may carry a "\n" where the line should break on wide screens.
const causeLines = computed(() => labels.value.home.causeTitle.split('\n'));
const englishLines = computed(() =>
    labels.value.home.englishTitle.split('\n')
);

onMounted(() => {
    if ('IntersectionObserver' in window) {
        struckArmed.value = true;
        whenVisible(struck.value, 0.25, () => {
            struckOn.value = true;
        });
    }
});

onBeforeUnmount(() => {
    cleanups.forEach((f) => f());
});
</script>

<template>
    <div class="fuba-page fuba-home">
        <div class="milestone">
            <p>
                <span class="sr-only">{{ labels.home.milestone }}</span>
                <span aria-hidden="true"
                    ><span
                        v-for="(g, i) in milestoneParts"
                        :key="i"
                        :class="{ blink: g.blink }"
                        >{{ g.t }}</span
                    ></span
                >
            </p>
        </div>
        <div class="lights" aria-hidden="true">
            <svg
                v-for="(swag, i) in swags"
                :key="i"
                :viewBox="`0 -4 ${SWAG} 52`"
            >
                <path :d="swag.wire" class="wire" />
                <g
                    v-for="(b, k) in swag.bulbs"
                    :key="k"
                    :class="`bulb t${b.tone}`"
                    :transform="`translate(${b.x.toFixed(1)} ${b.y.toFixed(1)}) rotate(${b.r.toFixed(1)})`"
                >
                    <rect x="-2.4" y="0" width="4.8" height="5.1" rx="0.9" />
                    <ellipse cx="0" cy="11.1" rx="4.35" ry="6.6" />
                </g>
            </svg>
        </div>

        <main>
            <section class="hero">
                <div class="shell">
                    <h1>{{ frontmatter.title }}</h1>
                    <p class="sub">{{ labels.home.tagline }}</p>
                    <div class="cta">
                        <RouteLink
                            class="btn primary"
                            :to="localePath('/guide/getting-started/')"
                        >
                            {{ labels.home.quickStart }}
                            <span aria-hidden="true">&rarr;</span>
                        </RouteLink>
                    </div>
                    <p class="more">
                        {{ labels.home.more }}
                        <a href="#ecosystem"
                            >{{ labels.home.learnMore }}&nbsp;&darr;</a
                        >
                    </p>
                </div>
            </section>

            <section class="proof">
                <div class="shell proof-grid">
                    <div>
                        <strong>{{
                            fillLabel(labels.home.translationCount, {
                                count: translations,
                            })
                        }}</strong>
                        <span>{{
                            fillLabel(labels.home.languageCount, {
                                count: languages,
                            })
                        }}</span>
                    </div>
                    <div>
                        <strong>{{ labels.home.noApiKey }}</strong>
                        <span>{{ labels.home.noApiKeyDetail }}</span>
                    </div>
                    <div>
                        <strong>{{ labels.home.noUsageLimits }}</strong>
                        <span>{{ labels.home.noUsageLimitsDetail }}</span>
                    </div>
                </div>
            </section>

            <section class="section cause" id="cause">
                <div class="shell">
                    <div class="cause-top">
                        <h2
                            class="cause-h"
                            :class="{ 'has-break': causeLines.length > 1 }"
                        >
                            <template v-for="(line, i) in causeLines" :key="i"
                                ><br v-if="i" class="lb" />{{
                                    i ? ' ' + line : line
                                }}</template
                            >
                        </h2>
                        <RouteLink
                            class="btn primary cause-cta"
                            :to="localePage('/support/')"
                        >
                            {{ labels.home.support }}
                            <span aria-hidden="true">&rarr;</span>
                        </RouteLink>
                    </div>
                    <TestimonyRiver />
                    <SupportWall
                        :fund-link="localePage('/free-use-fund/')"
                        show-note
                    />
                </div>
            </section>

            <section class="section alt ecosystem" id="ecosystem">
                <div class="shell">
                    <div class="head">
                        <h2>{{ labels.home.frontierTitle }}</h2>
                        <p v-html="labelHtml(labels.home.frontierDetail)"></p>
                        <p class="tiny-link">
                            <a href="#compare">
                                {{ labels.home.compareLink }} &rarr;
                            </a>
                        </p>
                    </div>
                    <div class="cards">
                        <RouteLink
                            class="card"
                            :to="localePath('/reference/translations/')"
                        >
                            <h3>{{ labels.home.translationsTitle }}</h3>
                            <p>
                                {{
                                    fillLabel(labels.home.translationsBody, {
                                        count: translations,
                                    })
                                }}
                            </p>
                            <span class="go"
                                >{{ labels.home.translationsLink }} &rarr;</span
                            >
                        </RouteLink>
                        <RouteLink
                            class="card"
                            :to="
                                localePath(
                                    '/reference/translations/standard/#get-the-audio-timings-for-a-chapter'
                                )
                            "
                        >
                            <h3>{{ labels.home.audioTitle }}</h3>
                            <p>{{ labels.home.audioBody }}</p>
                            <span class="go"
                                >{{ labels.home.audioLink }} &rarr;</span
                            >
                        </RouteLink>
                        <RouteLink
                            class="card"
                            :to="localePath('/reference/datasets/')"
                        >
                            <h3>{{ labels.home.datasetsTitle }}</h3>
                            <p>{{ labels.home.datasetsBody }}</p>
                            <span class="go"
                                >{{ labels.home.datasetsLink }} &rarr;</span
                            >
                        </RouteLink>
                        <!-- The Seed Bible pages are only in English. -->
                        <RouteLink class="card" to="/seed-bible/">
                            <h3>{{ labels.home.seedBibleTitle }}</h3>
                            <p>{{ labels.home.seedBibleBody }}</p>
                            <span class="go"
                                >{{ labels.home.seedBibleLink }} &rarr;</span
                            >
                        </RouteLink>
                    </div>
                </div>
            </section>

            <section class="section alt compare" id="compare">
                <div class="shell">
                    <div class="head">
                        <h2>{{ labels.home.compareTitle }}</h2>
                    </div>
                    <div class="matrix-wrap">
                        <table class="matrix">
                            <caption class="vh">
                                {{
                                    labels.home.compareCaption
                                }}
                            </caption>
                            <thead>
                                <tr>
                                    <th scope="col" class="matrix-corner">
                                        {{ labels.home.compareCorner }}
                                    </th>
                                    <th
                                        v-for="col in COMPARE_COLUMNS"
                                        :key="col"
                                        scope="col"
                                    >
                                        <span>{{
                                            labels.home.compareColumns[col]
                                        }}</span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr
                                    v-for="row in compareRows"
                                    :key="row.name"
                                    :class="{ 'ours-row': row.ours }"
                                >
                                    <th scope="row">{{ row.name }}</th>
                                    <td
                                        v-for="([mark, note], i) in row.cells"
                                        :key="i"
                                    >
                                        <span
                                            class="m"
                                            :class="mark"
                                            :title="note"
                                        ></span>
                                        <span class="vh">
                                            {{ markLabel[mark] }}. {{ note }}
                                        </span>
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                    <div class="matrix-foot">
                        <p class="legend">
                            <span
                                ><span class="m y"></span>
                                {{ labels.home.markYes }}</span
                            >
                            <span
                                ><span class="m p"></span>
                                {{ labels.home.markConditional }}</span
                            >
                            <span
                                ><span class="m n"></span>
                                {{ labels.home.markNotGranted }}</span
                            >
                        </p>
                        <p class="legend-note">
                            {{ labels.home.storageNote }}
                        </p>
                    </div>
                    <p class="tiny-link">
                        <RouteLink :to="localePage('/compare/')">
                            {{ labels.home.compareFullLink }} &rarr;
                        </RouteLink>
                    </p>
                </div>
            </section>

            <section class="section beat fg" id="freely">
                <div class="shell">
                    <h2 class="fg-h">{{ labels.home.freelyTitle }}</h2>
                    <VerseQuote
                        class="fg-verse fg-big"
                        :verse="verses.freelyGive"
                    />
                </div>
            </section>

            <section class="section beat fg alt" id="charge">
                <div class="shell">
                    <h2 class="fg-h">{{ labels.home.chargeTitle }}</h2>
                    <VerseQuote class="fg-verse" :verse="verses.charge" />
                </div>
            </section>

            <section class="section beat fg" id="since">
                <div class="shell">
                    <h2 class="fg-h">{{ labels.home.sinceTitle }}</h2>
                    <p
                        class="fg-p"
                        v-html="labelHtml(labels.home.sinceBody)"
                    ></p>
                    <RelayTimeline />
                </div>
            </section>

            <section class="section beat fg invert" id="forbid">
                <div class="shell">
                    <h2 class="meant-h">{{ labels.home.forbidTitle }}</h2>
                    <p class="fg-p">{{ labels.home.forbidLead }}</p>
                    <ul
                        ref="struck"
                        class="struck"
                        :class="{ armed: struckArmed, go: struckOn }"
                    >
                        <li v-for="(id, i) in FORBIDDEN" :key="id">
                            <strong :style="{ '--n': i }">{{
                                labels.home.forbidden[id].name
                            }}</strong>
                            <p class="ex">
                                {{ labels.home.forbidden[id].example }}
                            </p>
                            <p class="lic">
                                {{ labels.home.forbidden[id].licence }}
                            </p>
                        </li>
                    </ul>
                    <p class="fg-p forbid-end">{{ labels.home.forbidEnd }}</p>
                </div>
            </section>

            <section class="section beat fg" id="english">
                <div class="shell">
                    <h2 class="fg-h">
                        <template v-for="(line, i) in englishLines" :key="i"
                            ><br v-if="i" class="lb" />{{
                                i ? ' ' + line : line
                            }}</template
                        >
                    </h2>
                    <p class="fg-p fg-p-wide">{{ labels.home.englishBody }}</p>
                </div>
            </section>

            <section class="section beat fg alt" id="hinder">
                <div class="shell">
                    <h2 class="fg-h">{{ labels.home.hinderTitle }}</h2>
                    <VerseQuote class="fg-verse" :verse="verses.hinder" />
                </div>
            </section>

            <section class="section beat fg" id="frontier">
                <div class="shell">
                    <h2 class="fg-h">{{ labels.home.licencesTitle }}</h2>
                    <div class="lic-groups">
                        <p class="lr-head" aria-hidden="true">
                            <span></span>
                            <span class="lr-cols">
                                <span v-for="use in USES" :key="use">{{
                                    labels.home.licenceUses[use]
                                }}</span>
                            </span>
                            <span></span>
                        </p>
                        <div
                            v-for="group in licenceGroups"
                            :key="group.id"
                            class="lg"
                            :class="{ 'lg-no': group.restricted }"
                        >
                            <p class="lg-h">
                                <span>{{ group.name }}</span>
                                <b>{{ group.total }}</b>
                            </p>
                            <ul class="lr">
                                <li v-for="row in group.rows" :key="row.id">
                                    <span class="lr-name">{{ row.name }}</span>
                                    <span class="lr-why">{{ row.why }}</span>
                                    <span class="lr-marks">
                                        <span
                                            v-for="(m, i) in row.marks"
                                            :key="i"
                                            class="lr-m"
                                        >
                                            <span
                                                class="m"
                                                :class="m.mark"
                                                :title="m.title"
                                            ></span>
                                            <span
                                                class="lr-v"
                                                aria-hidden="true"
                                                >{{ m.use }}</span
                                            >
                                            <span class="vh"
                                                >{{ m.title }}.</span
                                            >
                                        </span>
                                    </span>
                                    <b class="lr-n">{{ row.total }}</b>
                                    <span class="lr-bar"
                                        ><span
                                            :style="{ width: row.width }"
                                        ></span
                                    ></span>
                                </li>
                            </ul>
                        </div>
                        <p class="legend lr-legend">
                            <span
                                ><span class="m y"></span
                                >{{ labels.home.markAllowed }}</span
                            >
                            <span
                                ><span class="m p"></span
                                >{{ labels.home.markSomeCases }}</span
                            >
                            <span
                                ><span class="m n"></span
                                >{{ labels.home.markForbidden }}</span
                            >
                        </p>
                    </div>
                </div>
            </section>

            <section class="section beat fg invert" id="flywheel">
                <div class="shell">
                    <h2 class="fg-h">{{ labels.home.flywheelTitle }}</h2>
                    <ol class="fw-flow" :aria-label="labels.home.flywheelLabel">
                        <li v-for="step in FLYWHEEL" :key="step">
                            {{ labels.home.flywheel[step] }}
                        </li>
                    </ol>
                    <p class="fw-more">
                        <RouteLink
                            :to="localePage('/open-ecosystem-flywheel/')"
                            >{{ labels.home.flywheelLink }}
                            <span aria-hidden="true">&rarr;</span></RouteLink
                        >
                    </p>
                </div>
            </section>

            <section class="section badge" aria-labelledby="badge-title">
                <div class="shell">
                    <h2 id="badge-title">
                        {{ labels.home.badgeTitle }}
                    </h2>
                    <p>{{ labels.home.badgeBody }}</p>
                    <!-- The badge's text is on the image in every language. -->
                    <img
                        class="light-only"
                        :src="
                            withBase('/badges/free-use-ecosystem-full-black.svg')
                        "
                        alt="Part of the Free Use Ecosystem"
                        width="289"
                        height="64"
                    />
                    <img
                        class="dark-only"
                        :src="
                            withBase('/badges/free-use-ecosystem-full-white.svg')
                        "
                        alt="Part of the Free Use Ecosystem"
                        width="289"
                        height="64"
                    />
                    <div class="cta">
                        <RouteLink
                            class="btn secondary"
                            :to="localePage('/badges/')"
                            >{{ labels.home.badgeLink }}
                            <span aria-hidden="true">&rarr;</span></RouteLink
                        >
                    </div>
                </div>
            </section>

            <section class="section build">
                <div class="shell">
                    <div class="build-card">
                        <div class="build-main">
                            <h3>{{ labels.home.buildTitle }}</h3>
                            <RouteLink
                                class="btn"
                                :to="localePath('/guide/getting-started/')"
                            >
                                {{ labels.home.quickStart }}
                                <span aria-hidden="true">&rarr;</span>
                            </RouteLink>
                        </div>
                        <div class="build-opts">
                            <a href="#newsletter" class="js-newsletter-trigger">
                                <small>{{
                                    labels.home.newsletterPrompt
                                }}</small>
                                <strong
                                    >{{
                                        labels.home.newsletterLink
                                    }}
                                    &rarr;</strong
                                >
                                <p>{{ labels.home.newsletterBody }}</p>
                            </a>
                            <a
                                :href="DISCORD_URL"
                                target="_blank"
                                rel="noopener noreferrer"
                            >
                                <small>{{ labels.home.discordPrompt }}</small>
                                <strong
                                    >{{
                                        labels.home.contributeDiscord
                                    }}
                                    &#8599;</strong
                                >
                                <p>{{ labels.home.discordBody }}</p>
                            </a>
                        </div>
                    </div>
                </div>
            </section>

            <section class="section alt" id="faq">
                <div class="shell">
                    <h2 class="faq-h">{{ labels.home.faqTitle }}</h2>
                    <div class="faq">
                        <details class="faq-q">
                            <summary>{{ labels.home.faq.problem.q }}</summary>
                            <div class="faq-a">
                                <p
                                    v-html="
                                        labelHtml(labels.home.faq.problem.a)
                                    "
                                ></p>
                            </div>
                        </details>
                        <details class="faq-q">
                            <summary>
                                {{ labels.home.faq.attribution.q }}
                            </summary>
                            <div class="faq-a">
                                <VerseQuote :verse="verses.notToUs" />
                                <p
                                    v-html="
                                        labelHtml(labels.home.faq.attribution.a)
                                    "
                                ></p>
                            </div>
                        </details>
                        <details class="faq-q">
                            <summary>
                                {{ labels.home.faq.shareAlike.q }}
                            </summary>
                            <div class="faq-a">
                                <p
                                    v-html="
                                        labelHtml(labels.home.faq.shareAlike.a)
                                    "
                                ></p>
                            </div>
                        </details>
                        <details class="faq-q">
                            <summary>
                                {{ labels.home.faq.conditions.q }}
                            </summary>
                            <div class="faq-a">
                                <p
                                    v-html="
                                        labelHtml(labels.home.faq.conditions.a)
                                    "
                                ></p>
                            </div>
                        </details>
                        <details class="faq-q">
                            <summary>{{ labels.home.faq.money.q }}</summary>
                            <div class="faq-a">
                                <VerseQuote :verse="verses.doNotWorry" />
                                <p
                                    v-html="labelHtml(labels.home.faq.money.a)"
                                ></p>
                            </div>
                        </details>
                        <details class="faq-q">
                            <summary>
                                {{ labels.home.faq.nonCommercial.q }}
                            </summary>
                            <div class="faq-a">
                                <p
                                    v-html="
                                        labelHtml(
                                            labels.home.faq.nonCommercial.a
                                        )
                                    "
                                ></p>
                            </div>
                        </details>
                    </div>
                </div>
            </section>
        </main>

        <SiteFooter />
    </div>
</template>

<style lang="scss">
// The shared pieces (tokens, buttons, verses, the build card, the FAQ) are in
// styles/pages.scss.

.fuba-page.fuba-home {
    /* ---------- the milestone ----------
       A thin black band under the navbar with a strand of Christmas lights
       hung from it. To retire the lights, remove the .lights element, the
       swags constant and the .lights rules. */
    .milestone {
        position: relative;
        z-index: 2;
        background: #0d0d0d;
        color: #ffffff;
        text-align: center;
        padding: 7px 16px;
        font-size: 14px;
        line-height: 1.35;
        font-weight: 600;
        letter-spacing: -0.005em;
        font-variant-numeric: lining-nums;
    }
    .milestone p {
        margin: 0;
    }
    /* The strand sits just under the band and behind it, so each hook
       disappears behind the band's edge and the wire sags out over the page. */
    .lights {
        position: relative;
        z-index: 1;
        /* tall enough for the deepest loop, with the space given back below
           and the overlong strand clipped at the sides */
        height: 64px;
        margin-bottom: -64px;
        display: flex;
        justify-content: center;
        overflow: hidden;
        pointer-events: none;
    }
    .lights svg {
        flex: none;
        width: clamp(150px, 12.5vw, 240px);
        height: auto;
        margin-top: -4px;
    }
    .lights .wire {
        fill: none;
        stroke: #2b2b2b;
        stroke-width: 1.6;
    }
    .lights .bulb rect {
        fill: #3a3a3a;
    }
    .lights .bulb ellipse {
        fill: var(--bulb);
        filter: drop-shadow(0 0 6px var(--bulb));
        animation: fuba-twinkle var(--dur) ease-in-out var(--delay) infinite;
    }
    /* Red and green bulbs blink in opposite phase, like an old
       two-circuit string. */
    .t0 {
        --bulb: #ff1f1f;
        --dur: 2.4s;
        --delay: 0s;
    }
    .t1 {
        --bulb: #00c853;
        --dur: 2.4s;
        --delay: -1.2s;
    }
    .milestone .blink {
        animation: fuba-words 3.6s ease-in-out infinite;
    }
    .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
    }

    /* ---------- hero ---------- */
    .hero {
        padding-bottom: clamp(72px, 11vw, 160px);
    }
    .more {
        margin: 26px 0 0;
        font-size: 14px;
        color: var(--muted);
    }
    .more a {
        font-weight: 600;
        color: var(--text);
        text-decoration: underline;
        text-underline-offset: 3px;
    }
    @media (min-width: 721px) {
        .hero {
            min-height: calc(
                100svh - var(--navbar-height) - 33px - 105px - 15svh
            );
            display: flex;
            flex-direction: column;
            justify-content: center;
            padding: clamp(40px, 5vw, 64px) 0;
        }
        .hero .sub {
            margin-top: 22px;
        }
        .hero .cta {
            margin-top: 38px;
        }
        .hero .more {
            margin-top: 34px;
        }
    }

    /* ---------- proof row ---------- */
    .proof {
        border-top: 1px solid var(--line);
        border-bottom: 1px solid var(--line);
        background: var(--surface);
    }
    .proof-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
    }
    .proof-grid div {
        padding: 22px 24px;
        text-align: center;
    }
    .proof-grid div + div {
        border-left: 1px solid var(--line);
    }
    .proof-grid strong {
        display: block;
        font-size: 22px;
        letter-spacing: -0.03em;
    }
    .proof-grid div > span {
        color: var(--muted);
        font-size: 13.5px;
    }

    /* ---------- the cause: the support wall ---------- */
    .cause-top {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        justify-content: space-between;
        gap: 14px 40px;
    }
    .cause-h {
        flex: 0 1 auto;
        max-width: 22ch;
        margin: 0;
        font-size: clamp(30px, 4vw, 48px);
        letter-spacing: -0.04em;
        text-wrap: balance;
    }
    /* the label sets its own break, so let both lines run full width */
    .cause-h.has-break {
        max-width: none;
    }
    @media (max-width: 720px) {
        .cause-h br.lb,
        #english .fg-h br.lb {
            display: none;
        }
        #english .fg-h {
            max-width: 28ch;
        }
        .cause-h.has-break {
            max-width: 22ch;
        }
    }
    .cause-cta {
        flex: none;
        margin-bottom: 0.3em;
    }

    /* ---------- ecosystem and the comparison ---------- */
    .ecosystem {
        padding-bottom: clamp(36px, 4.4vw, 56px);
        border-bottom: 0;
    }
    .ecosystem .head {
        max-width: 1040px;
    }
    .compare {
        padding-top: clamp(28px, 3.6vw, 48px);
        border-top: 0;
    }
    .cards {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 16px;
    }
    .card {
        display: flex;
        flex-direction: column;
        justify-content: center;
        padding: 30px 28px;
        border: 1px solid var(--line);
        border-radius: 12px;
        background: var(--bg);
        min-height: 190px;
    }
    @media (hover: hover) {
        a.card:hover {
            border-color: var(--line-strong);
        }
    }
    .card h3 {
        margin: 0 0 8px;
        font-size: 24px;
    }
    .card p {
        margin: 0;
        color: var(--muted);
        font-size: 15.5px;
        max-width: 46ch;
    }
    .card .go {
        margin-top: 0;
        padding-top: 18px;
        font-weight: 600;
        font-size: 15px;
    }

    .matrix-wrap {
        overflow-x: auto;
        border: 1px solid var(--line);
        border-radius: 12px;
        background: var(--bg);
        -webkit-overflow-scrolling: touch;
    }
    .matrix {
        display: table;
        width: 100%;
        margin: 0;
        border-collapse: collapse;
        font-size: 14px;
        min-width: 560px;
    }
    .matrix tr {
        border: 0;
        background: none;
    }
    .matrix th,
    .matrix td {
        padding: 0;
        border: 0;
        text-align: center;
        vertical-align: middle;
    }
    .matrix thead th {
        padding: 14px 8px;
        background: var(--surface);
        border-bottom: 1px solid var(--line);
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.07em;
        text-transform: uppercase;
        color: var(--muted);
        line-height: 1.3;
    }
    .matrix thead th span {
        display: block;
        max-width: 15ch;
        margin: 0 auto;
    }
    .matrix .matrix-corner {
        text-align: left;
    }
    .matrix tbody th {
        position: sticky;
        left: 0;
        z-index: 1;
        padding: 13px 16px;
        text-align: left;
        background: var(--bg);
        border-bottom: 1px solid var(--line);
        border-right: 1px solid var(--line);
        font-size: 14.5px;
        font-weight: 600;
        white-space: nowrap;
    }
    .matrix thead th:first-child {
        position: sticky;
        left: 0;
        z-index: 3;
        text-align: left;
        padding-left: 16px;
        border-right: 1px solid var(--line);
    }
    .matrix tbody td {
        position: relative;
        padding: 13px 8px;
        border-bottom: 1px solid var(--line);
    }
    .matrix tbody tr:last-child th,
    .matrix tbody tr:last-child td {
        border-bottom: 0;
    }
    .matrix .ours-row th,
    .matrix .ours-row td {
        background: var(--surface-2);
        font-weight: 700;
    }
    .matrix-foot {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 10px clamp(18px, 3vw, 40px);
        margin-top: 16px;
    }
    .legend-note {
        margin: 0;
        flex: 1 1 380px;
        max-width: 74ch;
        font-size: 13.5px;
        line-height: 1.5;
        color: var(--muted);
    }

    /* ---------- the story: one claim per screen, centred ---------- */
    .beat {
        min-height: 86svh;
        display: flex;
        flex-direction: column;
        justify-content: center;
    }
    .beat > .shell {
        width: 100%;
    }
    .invert {
        background: var(--btn-bg);
        color: var(--btn-fg);
    }
    .fg .shell {
        text-align: center;
    }
    .fg-h {
        max-width: 24ch;
        margin: 0 auto;
        font-size: clamp(32px, 4.4vw, 60px);
        font-weight: 800;
        letter-spacing: -0.04em;
        line-height: 1.06;
        text-wrap: balance;
    }
    #english .fg-h {
        max-width: none;
        font-size: clamp(32px, 3.9vw, 54px);
    }
    #english {
        border-top: 1px solid var(--line);
    }
    .meant-h {
        margin: 0 auto;
        text-align: center;
        font-size: clamp(40px, 6.2vw, 88px);
        font-weight: 800;
        letter-spacing: -0.045em;
        line-height: 1.04;
        text-wrap: balance;
    }
    .fg-p {
        margin: clamp(20px, 2.6vh, 30px) auto 0;
        max-width: 44ch;
        color: var(--text-2);
        font-size: clamp(18px, 1.7vw, 21px);
        line-height: 1.5;
        letter-spacing: -0.012em;
        text-wrap: balance;
    }
    .fg-p strong {
        color: var(--text);
        font-weight: 750;
    }
    .fg-p-wide {
        max-width: 52ch;
    }
    .invert .fg-p {
        color: var(--btn-fg);
        opacity: 0.86;
    }
    .forbid-end {
        margin-top: clamp(36px, 5vh, 56px);
        font-weight: 700;
    }
    .invert .forbid-end {
        opacity: 1;
    }
    .verse.fg-verse {
        margin: clamp(34px, 5vh, 60px) auto 0;
        padding: 0;
        border-left: 0;
    }
    .verse.fg-verse blockquote {
        max-width: 34ch;
        margin: 0 auto;
        font-size: clamp(21px, 2.3vw, 29px);
        font-weight: 400;
        line-height: 1.36;
        letter-spacing: -0.02em;
    }
    .verse.fg-verse .ref {
        flex-wrap: wrap;
        justify-content: center;
        gap: 8px;
        row-gap: 6px;
        margin-top: clamp(16px, 2.2vh, 22px);
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.16em;
        text-transform: uppercase;
    }
    .verse.fg-big {
        margin-top: clamp(22px, 3.4vh, 40px);
    }
    .verse.fg-big blockquote {
        max-width: 18ch;
        font-size: clamp(40px, 6.2vw, 88px);
        font-weight: 800;
        letter-spacing: -0.045em;
        line-height: 1.04;
        text-wrap: balance;
    }
    .verse.fg-big .ref {
        margin-top: clamp(28px, 4.4vh, 52px);
    }

    /* the relay: one mark per generation from the first letters to the
       reader, filled in order */
    .relay {
        margin: clamp(44px, 6.5vh, 76px) auto 0;
        max-width: 880px;
    }
    .relay-line {
        position: relative;
        display: flex;
        justify-content: space-between;
        align-items: center;
        height: 14px;
    }
    .relay-line::before {
        content: '';
        position: absolute;
        left: 0;
        right: 0;
        top: 50%;
        height: 1px;
        background: var(--line);
    }
    .relay-line i {
        position: relative;
        width: 5px;
        height: 5px;
        border-radius: 50%;
        background: var(--text);
        opacity: 0.28;
    }
    .relay-line i.you {
        width: 13px;
        height: 13px;
        opacity: 1;
    }
    .relay figcaption {
        display: flex;
        justify-content: space-between;
        margin-top: 14px;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.16em;
        text-transform: uppercase;
        color: var(--muted);
    }
    .relay figcaption span:last-child {
        color: var(--text);
    }
    .relay.go .relay-line i {
        animation: fuba-relay-on 0.5s ease forwards;
        animation-delay: calc(var(--n) * 28ms);
    }
    .relay.go .relay-line i.you {
        animation: fuba-relay-you 0.6s ease forwards;
        animation-delay: calc(var(--n) * 28ms);
    }

    /* the relay as a hidden timeline (RelayTimeline.vue): the reader's dot
       can be dragged from Paul's letters toward "You". Nothing changes until
       someone drags it (or arrows to it); then the stops, the five activity
       words above, and a short panel come alive. */
    .relay.can-drag .relay-line i.you:first-child {
        cursor: grab;
        touch-action: none;
        outline: none;
        z-index: 2;
    }
    .relay.can-drag .relay-line i.you:first-child::before {
        content: '';
        position: absolute;
        inset: -16px;
    }
    .relay-line i.you:focus-visible {
        box-shadow:
            0 0 0 3px var(--bg),
            0 0 0 5px var(--text);
    }
    .relay.dragging .relay-line i.you:first-child {
        cursor: grabbing;
    }
    .relay.live .relay-line i:not(.you) {
        opacity: 0.28 !important;
        transition: opacity 0.15s ease;
    }
    .relay.live .relay-line i.past {
        opacity: 0.9 !important;
    }
    /* the starting point stays marked once the dot leaves it */
    .relay.live .relay-line::after {
        content: '';
        position: absolute;
        left: 0;
        top: 50%;
        width: 13px;
        height: 13px;
        margin-top: -6.5px;
        box-sizing: border-box;
        border: 1.5px solid var(--text);
        border-radius: 50%;
        background: var(--bg);
    }
    #since .fg-p strong {
        transition: opacity 0.2s ease;
    }
    #since.live .fg-p strong {
        opacity: 0.35;
    }
    #since.live .fg-p strong.on {
        opacity: 1;
        text-decoration: underline;
        text-decoration-thickness: 2px;
        text-underline-offset: 4px;
    }
    /* the panel grows open from nothing (animated in the script), so
       nothing pops */
    .relay-panel {
        max-width: 640px;
        margin: clamp(26px, 3.6vh, 40px) auto 0;
    }
    .rp-when {
        margin: 0;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.14em;
        text-transform: uppercase;
        color: var(--muted);
    }
    .rp-title {
        margin: 10px 0 0;
        padding: 0;
        border: 0;
        font-size: clamp(21px, 2.2vw, 26px);
        letter-spacing: -0.025em;
        line-height: 1.2;
    }
    .rp-body {
        margin: 10px 0 0;
        font-size: 16.5px;
        line-height: 1.55;
        color: var(--text-2);
    }
    .rp-src {
        margin: 12px 0 0;
        font-size: 14px;
        color: var(--muted);
    }
    .rp-src a {
        display: inline-block;
        margin: 0 8px;
        color: var(--text);
        font-weight: 600;
        text-decoration: underline;
        text-decoration-color: var(--line);
        text-underline-offset: 3px;
    }
    .rp-note {
        margin: 10px auto 0;
        font-size: 13.5px;
        color: var(--muted);
    }
    .rp-note summary {
        cursor: pointer;
        display: inline-block;
        list-style: none;
        text-decoration: underline;
        text-decoration-color: var(--line);
        text-underline-offset: 3px;
    }
    .rp-note summary::-webkit-details-marker {
        display: none;
    }
    .rp-note p {
        margin: 8px auto 0;
        max-width: 560px;
        line-height: 1.55;
    }
    .rp-hint {
        margin: 14px 0 0;
        font-size: 12.5px;
        color: var(--muted);
    }

    /* the five words return, struck through, each with what is forbidden and
       the licence term that forbids it */
    .struck {
        list-style: none;
        margin: clamp(44px, 6vh, 76px) auto 0;
        padding: 0;
        max-width: 700px;
    }
    .struck li + li {
        margin-top: clamp(30px, 4.4vh, 46px);
    }
    .struck strong {
        position: relative;
        display: inline-block;
        font-size: clamp(34px, 3.2vw, 46px);
        font-weight: 800;
        letter-spacing: -0.045em;
        line-height: 1.1;
    }
    .struck strong::after {
        content: '';
        position: absolute;
        left: -4%;
        right: -4%;
        top: 55%;
        height: 0.075em;
        background: currentColor;
        transform-origin: left center;
    }
    .struck.armed strong::after {
        transform: scaleX(0);
        transition: transform 0.45s cubic-bezier(0.6, 0, 0.25, 1);
        transition-delay: calc(var(--n) * 160ms + 120ms);
    }
    .struck.armed.go strong::after {
        transform: scaleX(1);
    }
    .struck .ex {
        margin: 10px auto 0;
        max-width: 40ch;
        font-size: clamp(17px, 1.5vw, 20px);
        line-height: 1.45;
        opacity: 0.86;
    }
    .struck .lic {
        margin: 6px 0 0;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.16em;
        text-transform: uppercase;
        opacity: 0.62;
    }

    /* the API's translations, grouped by what their licences allow */
    .lic-groups {
        max-width: 880px;
        margin: clamp(40px, 6vh, 64px) auto 0;
        text-align: left;
    }
    .lg + .lg {
        margin-top: clamp(36px, 5vh, 52px);
    }
    .lg-h {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        margin: 0;
        padding-bottom: 10px;
        border-bottom: 2px solid var(--text);
    }
    .lg-h span {
        font-size: 13px;
        font-weight: 700;
        letter-spacing: 0.16em;
        text-transform: uppercase;
    }
    .lg-h b {
        font-size: clamp(30px, 3.2vw, 44px);
        font-weight: 800;
        letter-spacing: -0.04em;
        line-height: 1;
    }
    .lr {
        list-style: none;
        margin: 0;
        padding: 0;
    }
    .lr li {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto 56px;
        column-gap: 24px;
        padding: 16px 0 18px;
        border-bottom: 1px solid var(--line);
    }
    .lr-name {
        grid-column: 1;
        font-size: 17px;
        font-weight: 700;
        letter-spacing: -0.01em;
    }
    .lr-why {
        grid-column: 1;
        margin-top: 3px;
        font-size: 15px;
        line-height: 1.45;
        color: var(--text-2);
    }
    .lr-marks {
        grid-column: 2;
        grid-row: 1 / span 2;
        align-self: center;
        display: grid;
        grid-template-columns: repeat(5, 88px);
    }
    .lr-m {
        display: flex;
        justify-content: center;
    }
    .lr-v {
        display: none;
    }
    .lr-n {
        grid-column: 3;
        grid-row: 1 / span 2;
        align-self: center;
        text-align: right;
        font-size: clamp(20px, 2vw, 26px);
        font-weight: 800;
        letter-spacing: -0.03em;
    }
    .lr-bar {
        grid-column: 1 / -1;
        display: block;
        height: 4px;
        margin-top: 12px;
        border-radius: 2px;
        overflow: hidden;
        background: color-mix(in srgb, var(--text) 8%, transparent);
    }
    .lr-bar span {
        display: block;
        height: 100%;
        min-width: 3px;
        background: var(--text);
    }
    .lg-no .lr-bar span {
        background: color-mix(in srgb, var(--text) 42%, transparent);
    }
    .lr-head {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto 56px;
        column-gap: 24px;
        margin: 0 0 10px;
    }
    .lr-cols {
        display: grid;
        grid-template-columns: repeat(5, 88px);
    }
    .lr-cols span {
        text-align: center;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--muted);
    }
    .lr-legend {
        flex-wrap: wrap;
        gap: 8px 22px;
        margin: 20px 0 0;
        font-size: 13px;
        font-weight: 400;
        color: var(--muted);
    }
    .lr-legend span span.m {
        margin-right: 7px;
    }
    /* here "forbidden" is the point, so it carries full ink: a ring with a
       bar through it */
    .lic-groups .m {
        width: 14px;
        height: 14px;
    }
    .lic-groups .m.y {
        background: var(--text);
        border-color: var(--text);
    }
    .lic-groups .m.p {
        border: 1.5px solid var(--text);
        background: linear-gradient(90deg, var(--text) 50%, transparent 50%);
    }
    .lic-groups .m.n {
        position: relative;
        opacity: 1;
        border: 1.5px solid var(--text);
        background: transparent;
    }
    .lic-groups .m.n::after {
        content: '';
        position: absolute;
        left: 50%;
        top: -1px;
        bottom: -1px;
        width: 1.5px;
        margin-left: -0.75px;
        background: var(--text);
        transform: rotate(45deg);
    }

    /* the flywheel */
    .fw-flow {
        list-style: none;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
        margin: clamp(30px, 4.4vh, 48px) 0 0;
        padding: 0;
    }
    .fw-flow li {
        font-size: clamp(18px, 1.8vw, 22px);
        font-weight: 700;
        letter-spacing: -0.015em;
    }
    /* ---------- the badge ---------- */
    .badge {
        text-align: center;
    }
    .badge img {
        display: block;
        max-width: 100%;
        height: auto;
        margin: 36px auto 0;
    }
    .badge h2 {
        text-wrap: balance;
        margin: 0;
        font-size: clamp(30px, 4vw, 44px);
        letter-spacing: -0.04em;
        line-height: 1.1;
    }
    .badge p {
        max-width: 620px;
        margin: 16px auto 0;
        font-size: 18px;
        line-height: 1.6;
        color: var(--text-2);
        text-wrap: balance;
    }
    // the badge section above already sets the gap
    .badge + .build {
        padding-top: 0;
    }

    .fw-more {
        margin: clamp(30px, 4.4vh, 44px) 0 0;
        font-size: 15px;
        font-weight: 600;
    }
    .fw-more a {
        text-decoration: underline;
        text-underline-offset: 4px;
    }
    .fw-flow li + li::before {
        content: '\2193';
        display: block;
        margin: 0 0 8px;
        font-weight: 400;
        opacity: 0.55;
    }

    @media (max-width: 900px) {
        .cards {
            gap: 12px;
        }
        .card {
            padding: 24px 22px;
            min-height: 170px;
        }
        .card h3 {
            margin: 0 0 6px;
            font-size: 21px;
        }
        .proof-grid {
            grid-template-columns: 1fr;
        }
        .proof-grid div + div {
            border-left: 0;
            border-top: 1px solid var(--line);
        }
        .lr-head {
            display: none;
        }
        .lr li {
            grid-template-columns: minmax(0, 1fr) auto;
        }
        .lr-n {
            grid-column: 2;
        }
        .lr-marks {
            grid-column: 1 / -1;
            grid-row: 3;
            grid-template-columns: repeat(5, 1fr);
            margin-top: 14px;
        }
        .lr-m {
            flex-direction: column;
            align-items: center;
            gap: 6px;
        }
        .lr-v {
            display: block;
            font-size: 11px;
            font-weight: 600;
            letter-spacing: -0.005em;
            color: var(--text-2);
        }
    }
    @media (max-width: 720px) {
        .beat {
            min-height: auto;
            padding: clamp(88px, 22vw, 120px) 0;
        }
        .matrix tbody th {
            white-space: normal;
            max-width: 126px;
            padding: 11px 12px;
            font-size: 13px;
        }
        .matrix thead th:first-child {
            padding-left: 12px;
            font-size: 10px;
        }
        .matrix tbody td {
            padding: 11px 6px;
        }
    }
    @media (max-width: 620px) {
        .milestone {
            font-size: 13px;
            padding: 6px 16px;
        }
        .cards {
            grid-template-columns: 1fr;
            gap: 0;
            border-top: 1px solid var(--line);
        }
        .card {
            min-height: 0;
            padding: 20px 0;
            border: 0;
            border-bottom: 1px solid var(--line);
            border-radius: 0;
            background: transparent;
        }
        .card h3 {
            margin: 0 0 5px;
            font-size: 18px;
            letter-spacing: -0.025em;
        }
        .card p {
            font-size: 14px;
            line-height: 1.45;
            max-width: none;
        }
        .card .go {
            padding-top: 11px;
            font-size: 13.5px;
        }
        .matrix-foot {
            gap: 12px;
        }
        .legend-note {
            flex-basis: 100%;
        }
        .matrix {
            min-width: 0;
        }
        .matrix tbody th {
            max-width: 76px;
            padding: 10px 6px;
            font-size: 12px;
        }
        .matrix thead th {
            padding: 10px 2px;
            font-size: 9px;
            letter-spacing: 0.04em;
        }
        .matrix thead th:first-child {
            padding-left: 8px;
        }
        .matrix tbody td {
            padding: 10px 2px;
        }
        .relay-line i {
            width: 3px;
            height: 3px;
        }
        .relay-line i.you {
            width: 11px;
            height: 11px;
        }
        .relay.live .relay-line::after {
            width: 11px;
            height: 11px;
            margin-top: -5.5px;
        }
        .rp-src a {
            display: block;
            margin: 6px 0 0;
        }
        .lr-name {
            font-size: 16px;
        }
        .lr-why {
            font-size: 14px;
        }
    }
    @media (max-width: 360px) {
        .milestone {
            font-size: 12px;
            padding: 6px 12px;
        }
    }
    @media (prefers-reduced-motion: reduce) {
        .lights .bulb ellipse,
        .milestone .blink {
            animation: none;
        }
        .struck.armed strong::after {
            transform: none;
            transition: none;
        }
        .relay .relay-line i {
            opacity: 0.8;
            animation: none !important;
        }
    }
}

[data-theme='dark'] .fuba-home .lights .wire {
    stroke: #5a5a5a;
}
[data-theme='dark'] .fuba-home .milestone {
    border-bottom: 1px solid #2a2a2a;
}

@keyframes fuba-words {
    0%,
    24%,
    100% {
        color: #ffffff;
    }
    33%,
    57% {
        color: #19d45a;
    }
    66%,
    90% {
        color: #ff2e2e;
    }
}

/* Bulbs dim by darkening, not fading, so they stay deep red and green
   on a white page. */
@keyframes fuba-twinkle {
    0%,
    100% {
        filter: brightness(1) drop-shadow(0 0 6px var(--bulb));
    }
    50% {
        filter: brightness(0.5) drop-shadow(0 0 0 transparent);
    }
}
@keyframes fuba-relay-on {
    to {
        opacity: 0.8;
    }
}
@keyframes fuba-relay-you {
    0% {
        transform: scale(0.4);
    }
    60% {
        transform: scale(1.25);
    }
    100% {
        transform: scale(1);
        opacity: 1;
    }
}
</style>
