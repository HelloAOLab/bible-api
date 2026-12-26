<script setup lang="ts">
import {
    computed,
    nextTick,
    onBeforeUnmount,
    onMounted,
    ref,
    shallowRef,
    watch,
} from 'vue';
import SiteFooter from './SiteFooter.vue';
import { useLabels } from '../composables/useLocale';
import {
    chapterBlocks,
    languageOf,
    pickChapter,
    searchTranslations,
    type Block,
    type Book,
    type ChapterItem,
    type Footnote,
    type Translation,
} from '../explore';

const API = 'https://bible.helloao.org';

const labels = useLabels();
const l = computed(() => labels.value.explore);

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
    const response = await fetch(API + path, { signal });
    if (!response.ok) throw new Error(path, { cause: response.status });
    return response.json();
}

/* ---------- the list of translations ---------- */

const listStatus = ref<'loading' | 'ready' | 'failed'>('loading');
const translations = shallowRef<Translation[]>([]);
const query = ref('');
const groups = computed(() =>
    searchTranslations(translations.value, query.value)
);
const results = computed(() => groups.value.flatMap((g) => g.translations));

const plural = (n: number, one: string, many: string) =>
    `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const count = computed(() => {
    if (listStatus.value === 'loading') return l.value.loading;
    if (listStatus.value === 'failed') return '';
    if (!results.value.length) return l.value.notFound;
    const { translation, translations, language, languages } = l.value;
    return [
        plural(results.value.length, translation, translations),
        plural(groups.value.length, language, languages),
    ].join(', ');
});

const searchBox = ref<HTMLInputElement>();
const list = ref<HTMLElement>();
const rows = () => [
    ...(list.value?.querySelectorAll<HTMLElement>('.row') ?? []),
];

// The list is one tab stop, and the arrow keys move inside it.
const active = ref('BSB');
const tabStop = computed(() =>
    results.value.some((t) => t.id === active.value)
        ? active.value
        : results.value[0]?.id
);
function moveFocus(event: KeyboardEvent) {
    const all = rows();
    const at = all.indexOf(event.target as HTMLElement);
    const to = {
        ArrowDown: at + 1,
        ArrowUp: at - 1,
        Home: 0,
        End: all.length - 1,
    }[event.key];
    if (at < 0 || to === undefined) return;
    event.preventDefault();
    if (to < 0) searchBox.value?.focus();
    else all[Math.min(to, all.length - 1)].focus();
}
function openFirst(event: KeyboardEvent) {
    // Enter also confirms a word in a Chinese or Japanese keyboard.
    if (event.isComposing || !query.value.trim() || !results.value[0]) return;
    open(results.value[0]);
}
function clearSearch() {
    query.value = '';
    searchBox.value?.focus();
}

/** Scrolls the list, but not the page, to the translation that is open. */
function showSelected() {
    const row = list.value?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!row || !list.value) return;
    list.value.scrollTop =
        row.offsetTop - (list.value.clientHeight - row.offsetHeight) / 2;
}
watch(
    query,
    (value) => {
        if (value.trim()) list.value?.scrollTo(0, 0);
        else showSelected();
    },
    { flush: 'post' }
);

async function loadTranslations() {
    listStatus.value = 'loading';
    try {
        const data = await get<{ translations: Translation[] }>(
            '/api/available_translations.json'
        );
        translations.value = data.translations;
        listStatus.value = 'ready';
    } catch {
        listStatus.value = 'failed';
        return;
    }
    selected.value =
        translations.value.find((t) => t.id === active.value) ??
        translations.value[0];
    load();
    await nextTick();
    showSelected();
}
onMounted(loadTranslations);

/* ---------- the chapter ---------- */

const status = ref<'loading' | 'ready' | 'failed' | 'missing' | 'empty'>(
    'loading'
);
const selected = shallowRef<Translation>();
const books = shallowRef<Book[]>([]);
const bookId = ref('JHN');
const chapter = ref(3);
const blocks = shallowRef<Block[]>([]);
const footnotes = shallowRef<Footnote[]>([]);

const book = computed(() => books.value.find((b) => b.id === bookId.value));
const chapters = computed(() => {
    if (!book.value) return [];
    const { firstChapterNumber: first, lastChapterNumber: last } = book.value;
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
});
const path = computed(
    () => `/api/${selected.value?.id}/${bookId.value}/${chapter.value}.json`
);

// Only the latest choice counts, so a new request cancels the one before.
let request: AbortController | undefined;
onBeforeUnmount(() => request?.abort());

async function load() {
    request?.abort();
    const { signal } = (request = new AbortController());
    status.value = 'loading';
    try {
        if (!books.value.length) {
            const data = await get<{ books: Book[] }>(
                `/api/${selected.value!.id}/books.json`,
                signal
            );
            const pick = pickChapter(data.books, {
                book: bookId.value,
                chapter: chapter.value,
            });
            if (!pick) {
                status.value = 'empty';
                return;
            }
            books.value = data.books;
            bookId.value = pick.book;
            chapter.value = pick.chapter;
        }
        const data = await get<{
            chapter: { content: ChapterItem[]; footnotes: Footnote[] };
        }>(path.value, signal);
        blocks.value = chapterBlocks(
            data.chapter.content,
            data.chapter.footnotes
        );
        footnotes.value = data.chapter.footnotes;
        status.value = 'ready';
    } catch (error) {
        if (signal.aborted) return;
        // Some translations leave out chapters in the middle of a book.
        const missing = book.value && (error as Error).cause === 404;
        status.value = missing ? 'missing' : 'failed';
    }
}

function changeBook() {
    chapter.value = book.value!.firstChapterNumber;
    load();
}

const reader = ref<HTMLElement>();
const title = ref<HTMLElement>();
async function open(translation: Translation) {
    selected.value = translation;
    active.value = translation.id;
    books.value = [];
    load();
    await nextTick();
    // On a phone the chapter is below the list, so go to it.
    const { top } = reader.value!.getBoundingClientRect();
    if (top < 0 || top > innerHeight / 2) {
        reader.value!.scrollIntoView();
        title.value!.focus({ preventScroll: true });
    }
}

const announcement = computed(() =>
    status.value === 'loading'
        ? l.value.loading
        : status.value === 'ready'
          ? `${selected.value?.name}, ${book.value?.commonName} ${chapter.value}`
          : ''
);

/** a, b, … z, aa, bb: numbers would look like verse numbers. */
const letter = (note: number) =>
    String.fromCharCode(97 + ((note - 1) % 26)).repeat(Math.ceil(note / 26));
</script>

<template>
    <div class="fuba-page fuba-explore">
        <main>
            <section class="hero">
                <div class="shell">
                    <h1>{{ l.title }}</h1>
                    <p class="sub">{{ l.sub }}</p>
                </div>
            </section>

            <div class="shell explore">
                <section
                    id="find"
                    class="find"
                    :aria-label="l.translationsLabel"
                >
                    <label class="field" for="explore-search">{{
                        l.search
                    }}</label>
                    <input
                        id="explore-search"
                        ref="searchBox"
                        v-model="query"
                        type="search"
                        :placeholder="l.placeholder"
                        autocomplete="off"
                        spellcheck="false"
                        @keydown.enter="openFirst"
                        @keydown.down.prevent="rows()[0]?.focus()"
                    />
                    <p class="count" role="status">{{ count }}</p>
                    <div ref="list" class="list" @keydown="moveFocus">
                        <div
                            v-if="listStatus === 'loading'"
                            class="skeleton"
                            aria-hidden="true"
                        >
                            <i v-for="n in 14" :key="n"></i>
                        </div>
                        <div
                            v-else-if="listStatus === 'failed'"
                            class="state"
                            role="alert"
                        >
                            <p>{{ l.listFailed }}</p>
                            <p>{{ l.failedHint }}</p>
                            <button
                                type="button"
                                class="btn secondary"
                                @click="loadTranslations"
                            >
                                {{ l.tryAgain }}
                            </button>
                        </div>
                        <div v-else-if="!groups.length" class="state">
                            <p>{{ l.notFoundHint }}</p>
                            <button
                                type="button"
                                class="btn secondary"
                                @click="clearSearch"
                            >
                                {{ l.clearSearch }}
                            </button>
                        </div>
                        <div
                            v-for="group in groups"
                            :key="group.language"
                            class="group"
                            role="group"
                            :aria-label="group.name"
                        >
                            <p class="language">
                                {{ group.name }}
                                <bdi v-if="group.nativeName">{{
                                    group.nativeName
                                }}</bdi>
                                <span v-if="group.translations.length > 1">{{
                                    group.translations.length
                                }}</span>
                            </p>
                            <button
                                v-for="t in group.translations"
                                :key="t.id"
                                type="button"
                                class="row"
                                :tabindex="t.id === tabStop ? 0 : -1"
                                :aria-current="t.id === selected?.id"
                                @click="open(t)"
                                @focus="active = t.id"
                            >
                                <span
                                    ><bdi>{{ t.name }}</bdi></span
                                >
                                <code>{{ t.id }}</code>
                                <small v-if="t.englishName !== t.name">{{
                                    t.englishName
                                }}</small>
                            </button>
                        </div>
                    </div>
                </section>

                <section v-if="selected" ref="reader" class="reader">
                    <a class="back" href="#find">{{ l.changeTranslation }}</a>
                    <h2 ref="title" tabindex="-1">
                        <bdi>{{ selected.name }}</bdi>
                    </h2>
                    <p class="meta">
                        <template v-if="selected.englishName !== selected.name"
                            >{{ selected.englishName }}.
                        </template>
                        {{ languageOf(selected) }},
                        {{
                            plural(selected.numberOfBooks, l.oneBook, l.books)
                        }},
                        <span class="id"
                            >{{ l.id }} <code>{{ selected.id }}</code></span
                        >
                        <a :href="selected.website">{{ l.website }}</a>
                        <a :href="selected.licenseUrl">{{ l.license }}</a>
                    </p>
                    <template v-if="book">
                        <div class="pick">
                            <div>
                                <label class="field" for="explore-book">{{
                                    l.book
                                }}</label>
                                <select
                                    id="explore-book"
                                    v-model="bookId"
                                    :dir="selected.textDirection"
                                    @change="changeBook"
                                >
                                    <option
                                        v-for="b in books"
                                        :key="b.id"
                                        :value="b.id"
                                    >
                                        {{ b.commonName }}
                                    </option>
                                </select>
                            </div>
                            <div>
                                <label class="field" for="explore-chapter">{{
                                    l.chapter
                                }}</label>
                                <select
                                    id="explore-chapter"
                                    v-model="chapter"
                                    @change="load"
                                >
                                    <option
                                        v-for="n in chapters"
                                        :key="n"
                                        :value="n"
                                    >
                                        {{ n }}
                                    </option>
                                </select>
                            </div>
                        </div>
                        <p class="api">
                            {{ l.apiLink }}
                            <a :href="API + path">{{ path }}</a>
                        </p>
                    </template>
                    <span class="vh" role="status">{{ announcement }}</span>

                    <div
                        v-if="status === 'loading'"
                        class="text skeleton"
                        aria-hidden="true"
                    >
                        <i v-for="n in 9" :key="n"></i>
                    </div>
                    <p v-else-if="status === 'empty'" class="state">
                        {{ l.noBooks }}
                    </p>
                    <p
                        v-else-if="status === 'missing'"
                        class="state"
                        role="alert"
                    >
                        {{ l.chapterMissing }}
                    </p>
                    <div
                        v-else-if="status === 'failed'"
                        class="state"
                        role="alert"
                    >
                        <p>{{ l.chapterFailed }}</p>
                        <p>{{ l.failedHint }}</p>
                        <button
                            type="button"
                            class="btn secondary"
                            @click="load"
                        >
                            {{ l.tryAgain }}
                        </button>
                    </div>
                    <template v-else>
                        <div
                            class="text"
                            :dir="selected.textDirection"
                            :lang="selected.language"
                        >
                            <template v-for="(block, i) in blocks" :key="i">
                                <h3 v-if="block.type === 'heading'">
                                    {{ block.text }}
                                </h3>
                                <p v-else>
                                    <span
                                        v-for="(line, j) in block.lines"
                                        :key="j"
                                        class="line"
                                        :class="{
                                            poem: line.indent,
                                            descriptive: line.descriptive,
                                        }"
                                        :style="{
                                            '--level': line.indent,
                                        }"
                                        ><template
                                            v-for="(part, k) in line.parts"
                                            :key="k"
                                            ><template v-if="'text' in part">{{
                                                part.text
                                            }}</template
                                            ><span
                                                v-else-if="'verse' in part"
                                                class="number"
                                                >{{ part.verse }}&nbsp;</span
                                            ><a
                                                v-else
                                                class="note"
                                                :href="`#note-${letter(part.note)}`"
                                                :aria-label="`${l.footnote} ${letter(part.note)}`"
                                                >{{ letter(part.note) }}</a
                                            ></template
                                        ></span
                                    >
                                </p>
                            </template>
                        </div>
                        <ol
                            v-if="footnotes.length"
                            class="notes"
                            :dir="selected.textDirection"
                            :lang="selected.language"
                        >
                            <li
                                v-for="(note, i) in footnotes"
                                :id="`note-${letter(i + 1)}`"
                                :key="i"
                            >
                                <b>{{ letter(i + 1) }}</b>
                                <span
                                    ><template v-if="note.reference"
                                        >{{ note.reference.chapter }}:{{
                                            note.reference.verse
                                        }}</template
                                    ></span
                                >
                                <div>{{ note.text }}</div>
                            </li>
                        </ol>
                    </template>
                </section>
            </div>
        </main>

        <SiteFooter />
    </div>
</template>

<style lang="scss">
// The shared pieces (tokens, buttons, hero) are in styles/pages.scss.
.fuba-page.fuba-explore {
    --under-navbar: calc(var(--navbar-height) + 20px);

    .hero {
        padding: clamp(36px, 4.4vw, 56px) 0 clamp(28px, 3.4vw, 44px);
    }
    .hero .sub {
        max-width: 620px;
    }
    .explore {
        display: grid;
        grid-template-columns: 340px minmax(0, 1fr);
        gap: 56px;
        align-items: start;
        padding-bottom: 96px;
    }
    code {
        padding: 0;
        background: none;
        color: inherit;
        font-family: var(--code-font-family);
    }
    button.btn {
        font-family: inherit;
        cursor: pointer;
    }

    /* ---------- fields ---------- */
    .field {
        display: block;
        margin-bottom: 6px;
        font-size: 14px;
        font-weight: 600;
    }
    input,
    select {
        width: 100%;
        min-height: 48px;
        margin: 0;
        padding: 0 14px;
        border: 1px solid var(--line-strong);
        border-radius: 8px;
        background: var(--bg);
        color: inherit;
        font: inherit;
    }
    select {
        padding: 0 10px;
    }
    input::placeholder {
        color: var(--muted);
        opacity: 1;
    }

    /* ---------- the list of translations ---------- */
    .find {
        position: sticky;
        top: var(--under-navbar);
        display: flex;
        flex-direction: column;
        height: calc(100dvh - var(--under-navbar) - 20px);
        max-height: 760px;
        scroll-margin-top: var(--under-navbar);
    }
    .count {
        min-height: 1.55em;
        margin: 8px 0 10px;
        font-size: 14px;
        color: var(--muted);
    }
    .list {
        position: relative;
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        border: 1px solid var(--line);
        border-radius: 12px;
    }
    .group {
        padding-bottom: 4px;
    }
    .group + .group {
        border-top: 1px solid var(--line);
    }
    .language {
        position: sticky;
        top: 0;
        z-index: 1;
        display: flex;
        gap: 8px;
        align-items: baseline;
        margin: 0;
        padding: 10px 16px 2px;
        background: var(--bg);
        font-size: 15px;
        font-weight: 700;
        line-height: 1.35;
    }
    .language bdi,
    .language span {
        font-weight: 400;
        color: var(--muted);
    }
    .language span {
        margin-inline-start: auto;
        font-size: 13px;
    }
    .row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        column-gap: 12px;
        align-items: baseline;
        align-content: center;
        width: 100%;
        min-height: 44px;
        padding: 8px 16px;
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        line-height: 1.35;
        text-align: start;
        cursor: pointer;
        // room for the language above it when the arrow keys scroll the list
        scroll-margin-top: 34px;
    }
    .row:hover {
        background: var(--surface);
    }
    .row code {
        font-size: 12.5px;
        color: var(--muted);
    }
    .row small {
        grid-column: 1 / -1;
        font-size: 13px;
        color: var(--muted);
    }
    .row[aria-current='true'] {
        background: var(--btn-bg);
        color: var(--btn-fg);
    }
    .row[aria-current='true'] :is(code, small) {
        color: inherit;
    }
    // inside the row, because the list cuts off anything around it
    .row:focus-visible {
        outline-offset: -3px;
        border-radius: 6px;
    }
    .row[aria-current='true']:focus-visible {
        outline-color: var(--btn-fg);
    }

    /* ---------- messages ---------- */
    .state {
        padding: 20px 16px;
    }
    .state p {
        margin: 0 0 6px;
    }
    .state p + p {
        color: var(--muted);
        font-size: 15px;
    }
    .state .btn {
        margin-top: 12px;
    }
    .reader .state {
        margin: 22px 0 0;
        padding: 26px 0 0;
        border-top: 1px solid var(--line);
        font-size: 17px;
    }

    /* ---------- the open translation ---------- */
    .reader {
        min-width: 0;
        scroll-margin-top: var(--under-navbar);
    }
    .reader h2 {
        font-size: 32px;
        line-height: 1.15;
        letter-spacing: -0.035em;
        overflow-wrap: break-word;
    }
    // focused by the script after a choice; it is not a control
    .reader h2:focus {
        outline: 0;
    }
    .meta {
        margin: 8px 0 0;
        color: var(--muted);
        font-size: 15px;
    }
    .meta code {
        font-size: 13.5px;
        color: var(--text);
    }
    .meta .id {
        white-space: nowrap;
    }
    .meta a,
    .api a,
    .back {
        color: var(--text);
        font-weight: 600;
        text-decoration: underline;
        text-underline-offset: 3px;
    }
    .meta a {
        margin-inline-start: 10px;
    }
    .back {
        display: none;
        margin-bottom: 14px;
        padding: 6px 0;
        font-size: 14px;
    }
    .pick {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 110px;
        gap: 12px;
        max-width: 420px;
        margin-top: 22px;
    }
    .api {
        margin: 14px 0 0;
        font-size: 14px;
        color: var(--muted);
        overflow-wrap: anywhere;
    }
    .api a {
        font-family: var(--code-font-family);
        font-size: 13px;
    }

    /* ---------- the chapter ---------- */
    .text {
        max-width: 66ch;
        margin-top: 22px;
        padding-top: 26px;
        border-top: 1px solid var(--line);
        font-size: 19px;
        line-height: 1.7;
        font-variant-numeric: normal;
        overflow-wrap: break-word;
    }
    .text[dir='rtl'] {
        font-size: 23px;
        line-height: 1.95;
    }
    .text h3 {
        margin: 1.5em 0 0.5em;
        font-size: 1em;
        line-height: 1.4;
        letter-spacing: -0.01em;
    }
    .text h3:first-child {
        margin-top: 0;
    }
    .text p {
        margin: 0 0 0.9em;
    }
    .line {
        display: block;
    }
    .number {
        margin-inline-end: 0.2em;
        font-size: 0.63em;
        font-weight: 700;
        line-height: 0;
        vertical-align: 0.5em;
        color: var(--muted);
        font-variant-numeric: lining-nums tabular-nums;
    }
    .descriptive {
        margin-bottom: 0.35em;
        font-style: italic;
        color: var(--muted);
    }
    // Arabic and Hebrew have no italics
    [dir='rtl'] .descriptive {
        font-style: normal;
    }
    // Verse numbers stand in the margin of a poem. A line that wraps continues
    // two steps further in, so that it does not look like the next line.
    .poem {
        --margin: 1.7em;
        --step: 1.4em;
        padding-inline-start: calc(
            var(--margin) + var(--step) * (var(--level) + 1)
        );
        text-indent: calc(var(--step) * -2);
    }
    .poem .number {
        display: inline-block;
        width: calc(var(--margin) / 0.63);
        margin-inline: calc(var(--margin) / -0.63) 0;
        text-indent: 0;
    }
    .note {
        margin: -0.6em 0;
        padding: 0.6em 0.2em;
        font-size: 0.68em;
        font-style: normal;
        font-weight: 700;
        line-height: 0;
        vertical-align: 0.45em;
        color: var(--text);
        text-decoration: underline;
        text-underline-offset: 2px;
    }
    .notes {
        max-width: 75ch;
        margin: 28px 0 0;
        padding: 18px 0 0;
        border-top: 1px solid var(--line);
        list-style: none;
        font-size: 15px;
        color: var(--text-2);
        overflow-wrap: break-word;
    }
    .notes li {
        display: grid;
        grid-template-columns: 1.8em 3.6em minmax(0, 1fr);
        margin: 0 -6px;
        padding: 4px 6px;
        border-radius: 6px;
        scroll-margin-top: var(--under-navbar);
    }
    .notes li:target {
        background: var(--surface-2);
    }
    .notes b {
        color: var(--text);
    }
    .notes span {
        color: var(--muted);
    }

    /* ---------- loading ---------- */
    .skeleton i {
        display: block;
        width: 92%;
        height: 0.75em;
        margin-bottom: 1.05em;
        border-radius: 4px;
        background: var(--surface-2);
        animation: fuba-explore-pulse 1.2s ease-in-out infinite alternate;
    }
    .skeleton i:nth-child(3n) {
        width: 64%;
    }
    .list .skeleton {
        padding: 18px 16px;
    }
    @media (prefers-reduced-motion: reduce) {
        .skeleton i {
            animation: none;
        }
    }

    /* ---------- one column ---------- */
    @media (max-width: 860px) {
        .explore {
            grid-template-columns: minmax(0, 1fr);
            gap: 36px;
            padding-bottom: 64px;
        }
        .find {
            position: static;
            height: auto;
            max-height: none;
        }
        .list {
            flex: none;
            height: 336px;
        }
        .back {
            display: inline-block;
        }
        .reader h2 {
            font-size: 27px;
        }
        .text {
            font-size: 18px;
        }
        .text[dir='rtl'] {
            font-size: 22px;
        }
        .poem {
            --margin: 1.5em;
            --step: 1.1em;
        }
    }
}
@keyframes fuba-explore-pulse {
    to {
        opacity: 0.45;
    }
}
</style>
