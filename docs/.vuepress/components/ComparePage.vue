<script setup lang="ts">
import { computed, ref } from 'vue';
import { RouteLink, usePageLang, withBase } from 'vuepress/client';
import SiteFooter from './SiteFooter.vue';
import { fillLabel, labelHtml } from '../composables/formatLabel';
import { useCounts } from '../composables/useCounts';
import { useLabels, useLocalePage, useLocalePath } from '../composables/useLocale';
import type { Labels } from '../labels';

const GITHUB_URL = 'https://github.com/HelloAOLab/bible-api';

const labels = useLabels();
const localePath = useLocalePath();
const localePage = useLocalePage();
const lang = usePageLang();
const c = computed(() => labels.value.compare);

const {
    translationCount,
    languageCount,
    forbidAdaptationsCount,
    nonCommercialCount,
} = useCounts();

const fmt = (n: number) => {
    try {
        return new Intl.NumberFormat(lang.value).format(n);
    } catch {
        return n.toLocaleString('en-US');
    }
};

type Mark = 'y' | 'p' | 'n' | 'd';
const markLabel = computed<Record<Mark, string>>(() => ({
    y: labels.value.home.markYes,
    p: labels.value.home.markConditional,
    n: labels.value.home.markNotGranted,
    d: c.value.markNotDocumented,
}));

type ColumnId = keyof Labels['compare']['columns'];
const COLUMNS: { id: ColumnId; long?: boolean }[] = [
    { id: 'account' },
    { id: 'usage' },
    { id: 'approval', long: true },
    { id: 'storage' },
    { id: 'openSource' },
    { id: 'modify' },
    { id: 'redistribute' },
    { id: 'commercial' },
    { id: 'ai' },
];

type RowId = keyof Labels['compare']['matrixRows'];
const MATRIX_ROWS: {
    id: RowId;
    name: string;
    anchor?: string;
    ours?: boolean;
    marks: Mark[];
}[] = [
    {
        id: 'ours',
        name: 'Free Use Bible API',
        ours: true,
        marks: ['y', 'y', 'y', 'y', 'y', 'p', 'p', 'p', 'p'],
    },
    {
        id: 'apiBible',
        name: 'API.Bible',
        anchor: '#api-bible',
        marks: ['n', 'n', 'n', 'p', 'p', 'n', 'n', 'p', 'p'],
    },
    {
        id: 'youVersion',
        name: 'YouVersion Platform',
        anchor: '#youversion',
        marks: ['n', 'n', 'n', 'p', 'p', 'n', 'p', 'n', 'p'],
    },
    {
        id: 'bibleBrain',
        name: 'Bible Brain',
        anchor: '#bible-brain',
        marks: ['n', 'd', 'n', 'p', 'y', 'n', 'n', 'p', 'd'],
    },
    {
        id: 'fetchBible',
        name: 'fetch(bible)',
        anchor: '#fetch-bible',
        marks: ['y', 'y', 'y', 'y', 'y', 'p', 'p', 'p', 'p'],
    },
];

const matrixRows = computed(() => {
    const counts = {
        total: fmt(translationCount.value),
        forbid: fmt(forbidAdaptationsCount.value),
        nc: fmt(nonCommercialCount.value),
    };
    return MATRIX_ROWS.map((row) => ({
        ...row,
        cells: COLUMNS.map(({ id }, i) => {
            const raw = c.value.matrixRows[row.id][id];
            const note = row.ours ? fillLabel(raw, counts) : raw;
            return [row.marks[i], note] as [Mark, string];
        }),
    }));
});

/* ---------- the feature table ---------- */

type FeatureId = keyof Labels['compare']['featureNames'];
type FeatureGroup = keyof Labels['compare']['featureGroups'];
type FeatureColumn = keyof Labels['compare']['featureCells'];

// The providers across the top, in the same order as the access table.
// `short` heads the mark columns of the phone layout's key.
const FEATURE_COLUMNS: {
    id: FeatureColumn;
    name: string;
    short: string;
    ours?: boolean;
}[] = [
    {
        id: 'ours',
        name: 'Free Use Bible API',
        short: 'Free Use',
        ours: true,
    },
    { id: 'apiBible', name: 'API.Bible', short: 'API.Bible' },
    { id: 'youVersion', name: 'YouVersion Platform', short: 'YouVersion' },
    { id: 'bibleBrain', name: 'Bible Brain', short: 'Bible Brain' },
    { id: 'fetchBible', name: 'fetch(bible)', short: 'fetch(bible)' },
];

// One mark per provider, in FEATURE_COLUMNS order. The note for each cell is
// in labels.json under compare.featureCells.<provider>.<feature>.
const FEATURE_GROUPS: {
    id: FeatureGroup;
    rows: { id: FeatureId; marks: Mark[] }[];
}[] = [
    {
        id: 'content',
        rows: [
            { id: 'text', marks: ['y', 'y', 'y', 'y', 'y'] },
            { id: 'structure', marks: ['y', 'y', 'y', 'd', 'y'] },
            { id: 'audio', marks: ['p', 'p', 'y', 'y', 'n'] },
            { id: 'timings', marks: ['y', 'd', 'd', 'p', 'n'] },
            { id: 'video', marks: ['n', 'n', 'y', 'y', 'n'] },
            { id: 'votd', marks: ['y', 'n', 'y', 'd', 'd'] },
        ],
    },
    {
        id: 'study',
        rows: [
            { id: 'commentaries', marks: ['y', 'n', 'n', 'n', 'p'] },
            { id: 'crossrefs', marks: ['y', 'n', 'n', 'n', 'y'] },
            { id: 'original', marks: ['y', 'n', 'n', 'n', 'p'] },
            { id: 'entities', marks: ['y', 'n', 'n', 'n', 'n'] },
        ],
    },
    {
        id: 'dev',
        rows: [
            { id: 'formats', marks: ['y', 'y', 'y', 'y', 'y'] },
            { id: 'search', marks: ['p', 'y', 'y', 'y', 'p'] },
            { id: 'download', marks: ['y', 'n', 'n', 'p', 'y'] },
            { id: 'selfHost', marks: ['y', 'n', 'n', 'p', 'y'] },
            { id: 'spec', marks: ['y', 'y', 'd', 'y', 'n'] },
            { id: 'sdks', marks: ['y', 'y', 'y', 'd', 'p'] },
            { id: 'reader', marks: ['y', 'd', 'y', 'd', 'y'] },
            { id: 'browser', marks: ['y', 'p', 'p', 'p', 'y'] },
            { id: 'ai', marks: ['y', 'p', 'p', 'd', 'd'] },
            { id: 'users', marks: ['p', 'n', 'y', 'p', 'n'] },
        ],
    },
];

const featureMarkLabel = computed<Record<Mark, string>>(
    () => c.value.featureMarks
);

const featureGroups = computed(() => {
    // Our cells may hold counts and a link; every cell is escaped by labelHtml.
    const ourValues = {
        total: fmt(translationCount.value),
        languages: fmt(languageCount.value),
        seedBible: `<a href="${withBase('/seed-bible/')}">${labelHtml(c.value.featureSeedBibleLink)}</a>`,
    };
    return FEATURE_GROUPS.map((group) => ({
        id: group.id,
        title: c.value.featureGroups[group.id],
        rows: group.rows.map((row) => ({
            id: row.id,
            name: c.value.featureNames[row.id],
            cells: FEATURE_COLUMNS.map(({ id, name, ours }, i) => {
                const raw = c.value.featureCells[id][row.id];
                const note = labelHtml(raw, ours ? ourValues : {});
                return { id, name, ours, mark: row.marks[i], note };
            }),
            // The collapsed accordion's marks, read out as words.
            summary: FEATURE_COLUMNS.map(
                ({ name }, i) =>
                    `${name}: ${c.value.featureMarks[row.marks[i]]}`
            ).join(', '),
        })),
    }));
});

// The provider names stay in view: a copy of the header row sticks under the
// navbar (a sticky header inside the scrolling table could not), and follows
// the table when it is scrolled sideways.
const featuresHead = ref<HTMLElement | null>(null);
const onFeaturesScroll = (event: Event) => {
    if (featuresHead.value) {
        featuresHead.value.scrollLeft = (
            event.target as HTMLElement
        ).scrollLeft;
    }
};

const JUMPS: { anchor: string; key: keyof Labels['compare'] }[] = [
    { anchor: '#access', key: 'jumpAccess' },
    { anchor: '#features', key: 'jumpFeatures' },
    { anchor: '#providers', key: 'jumpProviders' },
    { anchor: '#choose', key: 'jumpChoose' },
];

type ProviderId = keyof Labels['compare']['providers'];
const PROVIDERS: {
    id: ProviderId;
    anchor: string;
    name: string;
    termsUrl: string;
}[] = [
    {
        id: 'apiBible',
        anchor: 'api-bible',
        name: 'API.Bible',
        termsUrl: 'https://api.bible/terms-and-conditions',
    },
    {
        id: 'youVersion',
        anchor: 'youversion',
        name: 'YouVersion Platform',
        termsUrl: 'https://platform.youversion.com/terms',
    },
    {
        id: 'bibleBrain',
        anchor: 'bible-brain',
        name: 'Bible Brain',
        termsUrl: 'https://www.faithcomesbyhearing.com/bible-brain/license',
    },
    {
        id: 'fetchBible',
        anchor: 'fetch-bible',
        name: 'fetch(bible)',
        termsUrl: 'https://fetch.bible/access/',
    },
];

const storageLegend = computed(() =>
    labelHtml(c.value.storageLegend, {
        correct: `<a href="mailto:hello@helloao.org?subject=Bible%20API%20comparison%20correction">${labelHtml(c.value.correctUs)}</a>`,
    })
);

const mcpHref = computed(() => withBase(localePage('/sdks/mcp/')));
const aiBody = computed(() =>
    labelHtml(c.value.aiBody, {
        mcp: `<a href="${mcpHref.value}">${labelHtml(c.value.aiMcpLink)}</a>`,
    })
);

const startWhenItems = computed(() => c.value.startWhenItems.split('\n'));
const addOtherItems = computed(() => c.value.addOtherItems.split('\n'));

const WINS: (keyof Labels['compare']['wins'])[] = [
    'json',
    'licensed',
    'audio',
    'openCdn',
];
</script>

<template>
    <div class="fuba-page fuba-compare">
        <main>
            <section class="hero compare-hero">
                <div class="shell">
                    <h1>{{ c.title }}</h1>
                    <nav class="jump" :aria-label="c.jumpLabel">
                        <a
                            v-for="jump in JUMPS"
                            :key="jump.anchor"
                            :href="jump.anchor"
                            >{{ c[jump.key] }}</a
                        >
                    </nav>
                </div>
            </section>

            <section class="section compare-top" id="access">
                <div class="shell">
                    <div class="matrix-wrap">
                        <table class="matrix">
                            <caption class="vh">
                                {{
                                    c.caption
                                }}
                            </caption>
                            <thead>
                                <tr>
                                    <th scope="col" class="matrix-corner">
                                        <span class="vh">{{ c.corner }}</span>
                                    </th>
                                    <th
                                        v-for="col in COLUMNS"
                                        :key="col.id"
                                        scope="col"
                                    >
                                        <span :class="{ long: col.long }">{{
                                            c.columns[col.id]
                                        }}</span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr
                                    v-for="row in matrixRows"
                                    :key="row.id"
                                    :class="{ 'ours-row': row.ours }"
                                >
                                    <th scope="row">
                                        <a
                                            v-if="row.anchor"
                                            :href="row.anchor"
                                            >{{ row.name }}</a
                                        >
                                        <template v-else>{{
                                            row.name
                                        }}</template>
                                    </th>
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
                    <p class="scroll-hint">{{ c.scrollHint }}</p>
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
                            <span
                                ><span class="m d"></span>
                                {{ c.markNotDocumented }}</span
                            >
                        </p>
                        <p class="legend-note" v-html="storageLegend"></p>
                    </div>
                </div>
            </section>

            <section class="section alt" id="features">
                <div class="shell">
                    <div class="head">
                        <h2>{{ c.featuresTitle }}</h2>
                        <p>{{ c.featuresSub }}</p>
                    </div>
                    <div class="features-table">
                        <div
                            ref="featuresHead"
                            class="features-head"
                            aria-hidden="true"
                        >
                            <table class="matrix features">
                                <colgroup>
                                    <col class="col-feature" />
                                    <col
                                        v-for="col in FEATURE_COLUMNS"
                                        :key="col.id"
                                        :class="{ 'ours-col': col.ours }"
                                    />
                                </colgroup>
                                <thead>
                                    <tr>
                                        <th scope="col" class="matrix-corner">
                                            {{ c.featuresCorner }}
                                        </th>
                                        <th
                                            v-for="col in FEATURE_COLUMNS"
                                            :key="col.id"
                                            scope="col"
                                            :class="{ 'ours-col': col.ours }"
                                        >
                                            <span>{{ col.name }}</span>
                                        </th>
                                    </tr>
                                </thead>
                            </table>
                        </div>
                        <div
                            class="matrix-wrap features-body"
                            @scroll.passive="onFeaturesScroll"
                        >
                            <table class="matrix features">
                                <caption class="vh">
                                    {{
                                        c.featuresCaption
                                    }}
                                </caption>
                                <colgroup>
                                    <col class="col-feature" />
                                    <col
                                        v-for="col in FEATURE_COLUMNS"
                                        :key="col.id"
                                        :class="{ 'ours-col': col.ours }"
                                    />
                                </colgroup>
                                <thead class="real-head">
                                    <tr>
                                        <th scope="col" class="matrix-corner">
                                            {{ c.featuresCorner }}
                                        </th>
                                        <th
                                            v-for="col in FEATURE_COLUMNS"
                                            :key="col.id"
                                            scope="col"
                                            :class="{ 'ours-col': col.ours }"
                                        >
                                            <span>{{ col.name }}</span>
                                        </th>
                                    </tr>
                                </thead>
                                <tbody
                                    v-for="group in featureGroups"
                                    :key="group.id"
                                >
                                    <tr class="group-row">
                                        <th
                                            scope="colgroup"
                                            :colspan="
                                                FEATURE_COLUMNS.length + 1
                                            "
                                        >
                                            {{ group.title }}
                                        </th>
                                    </tr>
                                    <tr v-for="row in group.rows" :key="row.id">
                                        <th scope="row">{{ row.name }}</th>
                                        <td
                                            v-for="(cell, i) in row.cells"
                                            :key="i"
                                            :class="{
                                                'ours-col': cell.ours,
                                            }"
                                        >
                                            <span class="cell">
                                                <span
                                                    class="m"
                                                    :class="cell.mark"
                                                    aria-hidden="true"
                                                ></span>
                                                <span class="vh"
                                                    >{{
                                                        featureMarkLabel[
                                                            cell.mark
                                                        ]
                                                    }}.</span
                                                >
                                                <span
                                                    class="note"
                                                    v-html="cell.note"
                                                ></span>
                                            </span>
                                        </td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </div>
                    <div class="features-stack">
                        <div class="stack-key" aria-hidden="true">
                            <span class="stack-key-corner">{{
                                c.featuresCorner
                            }}</span>
                            <span
                                v-for="col in FEATURE_COLUMNS"
                                :key="col.id"
                                class="stack-key-name"
                                :class="{ ours: col.ours }"
                                >{{ col.short }}</span
                            >
                        </div>
                        <section
                            v-for="group in featureGroups"
                            :key="group.id"
                            class="stack-group"
                        >
                            <h3>{{ group.title }}</h3>
                            <details
                                v-for="row in group.rows"
                                :key="row.id"
                                class="feat"
                            >
                                <summary>
                                    <span class="feat-name">{{
                                        row.name
                                    }}</span>
                                    <span
                                        v-for="cell in row.cells"
                                        :key="cell.id"
                                        class="m"
                                        :class="cell.mark"
                                        aria-hidden="true"
                                    ></span>
                                    <span class="vh">{{ row.summary }}</span>
                                    <span
                                        class="feat-chev"
                                        aria-hidden="true"
                                    ></span>
                                </summary>
                                <ul>
                                    <li
                                        v-for="cell in row.cells"
                                        :key="cell.id"
                                        :class="{ ours: cell.ours }"
                                    >
                                        <span
                                            class="m"
                                            :class="cell.mark"
                                            aria-hidden="true"
                                        ></span>
                                        <div>
                                            <b>{{ cell.name }}</b>
                                            <span class="vh"
                                                >{{
                                                    featureMarkLabel[cell.mark]
                                                }}.</span
                                            >
                                            <span
                                                class="note"
                                                v-html="cell.note"
                                            ></span>
                                        </div>
                                    </li>
                                </ul>
                            </details>
                        </section>
                    </div>
                    <p class="scroll-hint features-hint">{{ c.scrollHint }}</p>
                    <div class="matrix-foot">
                        <p class="legend">
                            <span
                                v-for="mark in ['y', 'p', 'n', 'd'] as Mark[]"
                                :key="mark"
                                ><span class="m" :class="mark"></span>
                                {{ featureMarkLabel[mark] }}</span
                            >
                        </p>
                    </div>
                    <p class="cmp-note">
                        {{ c.featuresNote }}
                        <span class="cmp-date">{{ c.featuresDate }}</span>
                    </p>
                </div>
            </section>

            <section class="section" id="providers">
                <div class="shell">
                    <div class="head prov-head">
                        <h2>{{ c.providersTitle }}</h2>
                        <p>{{ c.providersSub }}</p>
                    </div>

                    <div class="cmp">
                        <div
                            v-for="prov in PROVIDERS"
                            :key="prov.id"
                            class="prov"
                            :id="prov.anchor"
                        >
                            <div class="prov-id">
                                <b>{{ prov.name }}</b>
                                <span class="verdict">{{
                                    c.providers[prov.id].verdict
                                }}</span>
                                <a
                                    :href="prov.termsUrl"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    >{{
                                        c.providers[prov.id].linkLabel
                                    }}
                                    &#8599;</a
                                >
                            </div>
                            <dl class="prov-meta">
                                <div>
                                    <dt>{{ c.metaLabels.catalog }}</dt>
                                    <dd>{{ c.providers[prov.id].catalog }}</dd>
                                </div>
                                <div>
                                    <dt>{{ c.metaLabels.account }}</dt>
                                    <dd>{{ c.providers[prov.id].account }}</dd>
                                </div>
                                <div>
                                    <dt>{{ c.metaLabels.limits }}</dt>
                                    <dd>{{ c.providers[prov.id].limits }}</dd>
                                </div>
                            </dl>
                            <div class="prov-rights">
                                <p>{{ c.providers[prov.id].rights }}</p>
                            </div>
                        </div>
                    </div>

                    <p class="cmp-note">
                        {{ c.noteBody }}
                        <span class="cmp-date">{{ c.noteDate }}</span>
                    </p>
                </div>
            </section>

            <section class="section alt">
                <div class="shell">
                    <div class="head compare-ai-head">
                        <h2>{{ c.aiTitle }}</h2>
                        <p v-html="aiBody"></p>
                    </div>
                </div>
            </section>

            <section class="section" id="choose">
                <div class="shell">
                    <div class="head">
                        <h2>{{ c.chooseTitle }}</h2>
                    </div>
                    <div class="picks">
                        <div>
                            <h3>{{ c.startWhenTitle }}</h3>
                            <ul>
                                <li
                                    v-for="(item, i) in startWhenItems"
                                    :key="i"
                                >
                                    {{ item }}
                                </li>
                            </ul>
                        </div>
                        <div>
                            <h3>{{ c.addOtherTitle }}</h3>
                            <ul>
                                <li v-for="(item, i) in addOtherItems" :key="i">
                                    {{ item }}
                                </li>
                            </ul>
                        </div>
                    </div>

                    <div class="wins">
                        <h3>{{ c.winsTitle }}</h3>
                        <ul>
                            <li v-for="key in WINS" :key="key">
                                <b>{{ c.wins[key].label }}</b>
                                <span>{{ c.wins[key].winner }}</span>
                            </li>
                        </ul>
                    </div>
                </div>
            </section>

            <section class="section alt">
                <div class="shell">
                    <div class="compare-cta">
                        <h2>{{ c.ctaTitle }}</h2>
                        <div class="cta left">
                            <RouteLink
                                class="btn primary"
                                :to="localePath('/guide/getting-started/')"
                            >
                                {{ c.ctaPrimary }}
                                <span aria-hidden="true">&rarr;</span>
                            </RouteLink>
                            <a
                                class="btn secondary"
                                :href="GITHUB_URL"
                                target="_blank"
                                rel="noopener noreferrer"
                            >
                                {{ c.ctaSecondary }}
                                <span aria-hidden="true">&#8599;</span>
                            </a>
                        </div>
                    </div>
                </div>
            </section>
        </main>

        <SiteFooter />
    </div>
</template>

<style lang="scss">
.fuba-page.fuba-compare {
    .compare-hero {
        text-align: left;
        padding-bottom: clamp(24px, 3vw, 36px);
    }
    .compare-hero h1 {
        max-width: 16ch;
    }
    .compare-top {
        padding-top: 0;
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
        min-width: 900px;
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
        position: sticky;
        top: 0;
        z-index: 2;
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
        max-width: 11ch;
        margin: 0 auto;
    }
    .matrix thead th span.long {
        max-width: 15ch;
    }
    .matrix thead th.matrix-corner {
        left: 0;
        z-index: 3;
        text-align: left;
        padding-left: 16px;
        background: var(--surface);
        border-right: 1px solid var(--line);
        max-width: none;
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
    .matrix tbody td {
        position: relative;
        padding: 13px 8px;
        border-bottom: 1px solid var(--line);
    }
    .matrix tbody tr:last-child th,
    .matrix tbody tr:last-child td {
        border-bottom: 0;
    }
    .matrix tbody th a {
        color: var(--text);
        text-decoration: underline;
        text-decoration-color: var(--line);
        text-underline-offset: 3px;
    }
    .matrix tbody th a:hover {
        text-decoration-color: var(--line-strong);
    }
    .matrix .ours-row th,
    .matrix .ours-row td {
        background: var(--surface-2);
        font-weight: 700;
    }

    // Dashed circle for "Not documented" in the 4-state legend
    .m.d {
        background: transparent;
        border: 1.5px dashed var(--muted);
    }

    .scroll-hint {
        display: none;
        margin: 10px 0 0;
        font-size: 13px;
        color: var(--muted);
    }
    .matrix-foot {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 10px clamp(18px, 3vw, 40px);
        margin-top: 16px;
    }
    .legend {
        flex-wrap: wrap;
        gap: 8px 18px;
    }
    .legend-note {
        margin: 0;
        flex: 1 1 380px;
        max-width: 74ch;
        font-size: 13.5px;
        line-height: 1.5;
        color: var(--muted);
    }
    .legend-note strong {
        color: var(--text);
    }
    .legend-note a {
        margin-left: 4px;
        font-weight: 600;
        color: var(--text);
        text-decoration: underline;
        text-underline-offset: 3px;
    }

    .jump {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 10px;
        margin-top: 22px;
    }
    .jump a {
        padding: 6px 14px;
        border: 1px solid var(--line);
        border-radius: 999px;
        font-size: 14px;
        font-weight: 600;
        color: var(--muted);
        text-decoration: none;
    }
    .jump a:hover {
        color: var(--text);
        border-color: var(--line-strong);
    }
    #access,
    #features,
    #providers,
    #choose {
        scroll-margin-top: 64px;
    }

    /* ---------- the feature table ---------- */
    .matrix.features {
        min-width: 1080px;
        table-layout: fixed;
    }
    .features-table {
        position: relative;
    }
    // The visible header: sticks under the navbar, scrolled by script.
    .features-head {
        position: sticky;
        top: var(--navbar-height, 3.6rem);
        z-index: 4;
        overflow: hidden;
        border: 1px solid var(--line);
        border-bottom: 0;
        border-radius: 12px 12px 0 0;
        background: var(--surface);
    }
    .features-body {
        border-top: 0;
        border-radius: 0 0 12px 12px;
    }
    // The table's own header stays for screen readers but takes no space.
    .features-body .real-head th {
        height: 0;
        padding-top: 0;
        padding-bottom: 0;
        border: 0;
        line-height: 0;
        font-size: 0;
        overflow: hidden;
    }
    .matrix.features col {
        width: 17%;
    }
    .matrix.features col.col-feature {
        width: 15%;
    }
    .matrix.features thead th {
        text-align: left;
        padding-left: 14px;
    }
    .matrix.features thead th span {
        max-width: none;
        margin: 0;
    }
    .matrix.features tbody th {
        white-space: normal;
        font-size: 14px;
        vertical-align: top;
    }
    .matrix.features tbody td {
        padding: 12px 14px;
        text-align: left;
        vertical-align: top;
    }
    .matrix.features .cell {
        display: flex;
        gap: 9px;
        align-items: flex-start;
    }
    .matrix.features .cell .m {
        flex: none;
        margin-top: 3px;
        cursor: default;
    }
    .matrix.features .note {
        font-size: 13.5px;
        line-height: 1.45;
        color: var(--muted);
    }
    // Shaded on the column, so the full-width label rows are shaded too.
    .matrix.features col.ours-col,
    .matrix.features th.ours-col {
        background: var(--surface-2);
    }
    .matrix.features td.ours-col .note {
        color: var(--text);
    }
    .matrix.features .note a {
        font-weight: 600;
        color: var(--text);
        text-decoration: underline;
        text-underline-offset: 3px;
    }
    .matrix.features thead th.ours-col {
        color: var(--text);
    }
    .matrix.features tbody + tbody .group-row th {
        border-top: 1px solid var(--line);
    }
    .matrix.features .group-row th {
        position: static;
        padding: 18px 16px 8px;
        background: var(--surface);
        border-right: 0;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--muted);
    }
    .matrix.features tbody:last-child tr:last-child th,
    .matrix.features tbody:last-child tr:last-child td {
        border-bottom: 0;
    }
    .matrix.features tbody tr:last-child th,
    .matrix.features tbody tr:last-child td {
        border-bottom: 1px solid var(--line);
    }

    /* ---------- the feature accordions, on a phone ---------- */
    .features-stack {
        display: none;
        // Lets the accordions animate to their natural height.
        interpolate-size: allow-keywords;
    }
    // The name, five marks, and the chevron share these columns, so each
    // mark sits under its provider in the key.
    .stack-key,
    .feat summary {
        display: grid;
        grid-template-columns: minmax(0, 1fr) repeat(5, 28px) 22px;
        align-items: center;
        column-gap: 2px;
    }
    .stack-key {
        position: sticky;
        top: var(--navbar-height, 3.6rem);
        z-index: 2;
        padding: 10px 0 8px;
        border-bottom: 1px solid var(--line-strong);
        background: var(--surface);
        align-items: end;
    }
    .stack-key-corner,
    .stack-key-name {
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.07em;
        text-transform: uppercase;
        color: var(--muted);
        white-space: nowrap;
    }
    .stack-key-name {
        justify-self: center;
        writing-mode: vertical-rl;
        transform: rotate(180deg);
    }
    .stack-key-name.ours {
        color: var(--text);
    }
    .stack-group h3 {
        margin: 0;
        padding: 22px 0 8px;
        border-bottom: 1px solid var(--line);
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--muted);
    }
    .feat {
        border-bottom: 1px solid var(--line);
    }
    .feat summary {
        padding: 13px 0;
        cursor: pointer;
        list-style: none;
    }
    .feat summary::-webkit-details-marker {
        display: none;
    }
    .feat summary .m {
        justify-self: center;
        cursor: inherit;
    }
    .feat-name {
        overflow: hidden;
        padding-right: 8px;
        font-size: 14.5px;
        font-weight: 600;
        white-space: nowrap;
        text-overflow: ellipsis;
    }
    // One line when closed; the whole name once open.
    .feat[open] .feat-name {
        white-space: normal;
    }
    .feat-chev {
        justify-self: end;
        width: 7px;
        height: 7px;
        margin-right: 4px;
        border-right: 1.5px solid var(--muted);
        border-bottom: 1.5px solid var(--muted);
        transform: translateY(-2px) rotate(45deg);
        transition: transform 0.25s ease;
    }
    .feat[open] .feat-chev {
        transform: translateY(2px) rotate(-135deg);
    }
    .feat::details-content {
        block-size: 0;
        overflow: clip;
        transition:
            block-size 0.25s ease,
            content-visibility 0.25s allow-discrete;
    }
    .feat[open]::details-content {
        block-size: auto;
    }
    .feat ul {
        margin: 0;
        padding: 0 0 14px;
        list-style: none;
    }
    .feat li {
        display: grid;
        grid-template-columns: 12px minmax(0, 1fr);
        gap: 10px;
        padding: 9px 10px;
        border-radius: 8px;
    }
    .feat li.ours {
        background: var(--surface-2);
    }
    .feat li .m {
        margin-top: 4px;
        cursor: default;
    }
    .feat li b {
        display: block;
        font-size: 13.5px;
        font-weight: 600;
    }
    .feat li .note {
        font-size: 13.5px;
        line-height: 1.45;
        color: var(--muted);
    }
    .feat li.ours .note {
        color: var(--text);
    }
    .feat li .note a {
        font-weight: 600;
        color: var(--text);
        text-decoration: underline;
        text-underline-offset: 3px;
    }

    .prov-head {
        margin-top: 0;
    }
    .cmp {
        border-top: 1px solid var(--line);
    }
    .prov {
        display: grid;
        grid-template-columns: 210px 260px minmax(0, 1fr);
        gap: clamp(18px, 3vw, 40px);
        padding: 26px 0;
        border-bottom: 1px solid var(--line);
        align-items: start;
        scroll-margin-top: 84px;
    }
    .prov-id b {
        display: block;
        font-size: 18px;
        letter-spacing: -0.025em;
    }
    .prov-id .verdict {
        display: block;
        margin-top: 6px;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--muted);
    }
    .prov-id a {
        display: inline-block;
        margin-top: 10px;
        font-size: 13.5px;
        font-weight: 600;
        color: var(--muted);
        text-decoration: underline;
        text-underline-offset: 3px;
    }
    .prov-id a:hover {
        color: var(--text);
    }
    .prov-meta {
        margin: 0;
    }
    .prov-meta div {
        margin-bottom: 10px;
    }
    .prov-meta div:last-child {
        margin-bottom: 0;
    }
    .prov-meta dt {
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--muted);
    }
    .prov-meta dd {
        margin: 3px 0 0;
        font-size: 14.5px;
        line-height: 1.45;
    }
    .prov-rights p {
        margin: 0;
        max-width: 62ch;
        font-size: 15.5px;
        line-height: 1.55;
        color: var(--muted);
    }
    .cmp-note {
        margin: 22px 0 0;
        max-width: 80ch;
        font-size: 14px;
        line-height: 1.55;
        color: var(--muted);
    }
    .cmp-note .cmp-date {
        display: block;
        margin-top: 8px;
        font-weight: 600;
        color: var(--text);
    }

    .compare-ai-head {
        margin-bottom: 0;
    }
    .compare-ai-head p a {
        font-weight: 600;
        color: var(--text);
        text-decoration: underline;
        text-underline-offset: 3px;
    }

    .picks {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: clamp(24px, 4vw, 56px);
        border-top: 1px solid var(--line);
        padding-top: 28px;
    }
    .picks h3 {
        margin: 0 0 12px;
        font-size: 19px;
        letter-spacing: -0.025em;
    }
    .picks ul {
        margin: 0;
        padding: 0;
        list-style: none;
    }
    .picks li {
        position: relative;
        padding: 0 0 0 20px;
        margin-top: 9px;
        font-size: 15.5px;
        line-height: 1.5;
        color: var(--muted);
    }
    .picks li::before {
        content: '';
        position: absolute;
        left: 0;
        top: 10px;
        width: 6px;
        height: 6px;
        border-radius: 999px;
        background: var(--line-strong);
    }

    .wins {
        margin-top: clamp(34px, 4vw, 54px);
        border-top: 1px solid var(--line);
        padding-top: 28px;
    }
    .wins h3 {
        margin: 0 0 6px;
        font-size: 19px;
        letter-spacing: -0.025em;
    }
    .wins ul {
        margin: 0;
        padding: 0;
        list-style: none;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0 clamp(24px, 4vw, 56px);
    }
    .wins li {
        display: flex;
        justify-content: space-between;
        gap: 18px;
        padding: 11px 0;
        border-bottom: 1px solid var(--line);
        font-size: 15px;
    }
    .wins b {
        font-weight: 600;
        color: var(--muted);
    }
    .wins span {
        text-align: right;
        font-weight: 600;
    }

    .compare-cta h2 {
        font-size: clamp(30px, 4vw, 48px);
        letter-spacing: -0.04em;
    }

    @media (max-width: 860px) {
        .prov {
            grid-template-columns: 1fr;
            gap: 12px;
            padding: 22px 0;
        }
        .prov-id a {
            margin-top: 6px;
        }
        .picks {
            grid-template-columns: 1fr;
            gap: 26px;
        }
        .wins ul {
            grid-template-columns: 1fr;
        }
    }
    @media (max-width: 720px) {
        // On a phone the feature table becomes stacked accordions.
        .features-table,
        .features-hint {
            display: none;
        }
        .features-stack {
            display: block;
        }
        // On a phone a pinned name column takes too much of the width, so
        // the first column scrolls with the rest of the table.
        .matrix tbody th {
            position: static;
            white-space: normal;
            max-width: 126px;
            padding: 11px 12px;
            font-size: 13px;
        }
        .matrix thead th.matrix-corner {
            left: auto;
            padding-left: 12px;
            font-size: 10px;
        }
        .matrix tbody td {
            padding: 11px 6px;
        }
        .scroll-hint {
            display: block;
        }
    }
    @media (max-width: 620px) {
        .matrix-foot {
            gap: 12px;
        }
        .legend-note {
            flex-basis: 100%;
        }
        .prov-rights p {
            font-size: 15px;
        }
    }
    @media (prefers-reduced-motion: reduce) {
        .feat::details-content,
        .feat-chev {
            transition: none;
        }
    }
}
</style>
