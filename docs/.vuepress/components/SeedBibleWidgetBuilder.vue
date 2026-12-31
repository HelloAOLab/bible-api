<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { withBase } from 'vuepress/client';
import {
    areVerses,
    BADGES_URL,
    BOOKS,
    buildHtml,
    buildScript,
    DEFAULT_BIBLES,
    defaultCardWords,
    defaultLinkText,
    ENGLISH,
    isExtensionComplete,
    SEED_BIBLE,
    MAX_HEADING_LENGTH,
    MAX_MESSAGE_LENGTH,
    type Colour,
    type EmbedLanguage,
    type HtmlOptions,
    type ScriptOptions,
} from '../seedBibleEmbed';
import {
    LinkProblem,
    lookUpLink,
    parseSeedBibleLink,
    type LinkedContent,
} from '../seedBibleLink';
// Written by ../seed-bible/generate-badges.mjs before each build.
import embedLanguages from '../seed-bible/embed-languages.json';

const LANGUAGES: EmbedLanguage[] = embedLanguages;

// Makes the code for a website's link to Seed Bible, with a preview. Only
// used on seed-bible/integrate/README.md, which, like the rest of the
// Seed Bible section, is only in English.

type Kind = 'html' | 'script';
const chosenKind = ref<Kind | null>(null);
/** The script for a Custom Branding, since only that keeps up with its look. */
const usualKind = ref<Kind>('html');
const kind = computed<Kind>({
    get: () => chosenKind.value ?? usualKind.value,
    set: (value) => (chosenKind.value = value),
});
const isKindInfoOpen = ref(false);
const htmlLayout = ref<HtmlOptions['layout']>('badge');
const scriptLayout = ref<ScriptOptions['layout']>('widget');
const colour = ref<Colour>('black');
const theme = ref<ScriptOptions['theme']>('');
const book = ref('');
const chapter = ref(1);
const verses = ref('');
const translation = ref('');
const lang = ref('en');
/** The script's language, or empty to match the page it's on. */
const scriptLang = ref('');
const animated = ref(false);
const heading = ref('');
const message = ref('');
const linkText = ref('');
const offersExtension = ref(false);
const extensionSet = ref('');
const extensionId = ref('');
const extensionState = ref('');

const HTML_LAYOUTS: [HtmlOptions['layout'], string][] = [
    ['badge', 'Badge'],
    ['card', 'Card'],
    ['icon', 'Icon'],
    ['corner-card', 'Corner card'],
    ['corner-icon', 'Corner icon'],
    ['text', 'Text link'],
];
const SCRIPT_LAYOUTS: [ScriptOptions['layout'], string][] = [
    ['widget', 'Corner card'],
    ['inline', 'Badge in the page'],
    ['icon-widget', 'Corner icon'],
    ['icon-inline', 'Icon in the page'],
];

const chapters = computed(
    () => BOOKS.find(({ id }) => id === book.value)?.chapters ?? 0
);

const pastedLink = ref('');
/** What the pasted link opens, if it's more than a passage. */
const linked = ref<LinkedContent | null>(null);
/** Whether to show its picture and colours. */
const usesLooks = ref(true);
const shown = computed<LinkedContent | null>(() =>
    linked.value && !usesLooks.value
        ? {
              ...linked.value,
              image: null,
              logo: null,
              colours: null,
              branding: linked.value.branding && {
                  ...linked.value.branding,
                  record: null,
              },
          }
        : linked.value
);
const isLookingUp = ref(false);
const linkProblem = ref('');
/** Whether the link works but its title couldn't be found. */
const isMissingWords = ref(false);
const isPassageLink = ref(false);
let lookUps = 0;
let typing: ReturnType<typeof setTimeout> | undefined;
watch(pastedLink, (text) => {
    clearTimeout(typing);
    lookUps++;
    linked.value = null;
    linkProblem.value = '';
    isMissingWords.value = false;
    isPassageLink.value = false;
    isLookingUp.value = text.trim() !== '';
    if (isLookingUp.value) {
        typing = setTimeout(() => readLink(text), 300);
    } else {
        usualKind.value = 'html';
    }
});
onBeforeUnmount(() => clearTimeout(typing));

async function readLink(text: string) {
    const lookUp = ++lookUps;
    const link = parseSeedBibleLink(text);
    if (!link) {
        isLookingUp.value = false;
        linkProblem.value =
            'That link doesn’t open a passage, playlist, reading plan, Custom Branding or friend invitation.';
        return;
    }
    let content: LinkedContent | null = null;
    let problem = '';
    let isMissing = false;
    try {
        content = await lookUpLink(link);
    } catch (error) {
        if (error instanceof LinkProblem) {
            problem = error.message;
        } else if (link.origin !== new URL(SEED_BIBLE).origin) {
            problem =
                'We couldn’t check that link just now. Check your connection and paste it again.';
        } else {
            isMissing = true;
            content = {
                origin: link.origin,
                page: link.page,
                name: null,
                description: null,
                image: null,
                logo: null,
                colours: null,
                branding: link.branding
                    ? {
                          locator: link.branding,
                          record: link.branding,
                          name: null,
                          description: null,
                      }
                    : null,
            };
        }
    }
    // Another link was pasted meanwhile.
    if (lookUp !== lookUps) {
        return;
    }
    isLookingUp.value = false;
    linkProblem.value = problem;
    isMissingWords.value = isMissing;
    if (problem) {
        return;
    }
    linked.value = content;
    usualKind.value = content?.branding ? 'script' : 'html';
    isPassageLink.value = !content;
    book.value = link.passage?.book ?? '';
    chapter.value = link.passage?.chapter ?? 1;
    verses.value = link.passage?.verses ?? '';
    translation.value = link.translation;
    if (LANGUAGES.some(({ id }) => id === link.lang)) {
        lang.value = link.lang!;
    }
}

const linkSummary = computed(() => {
    if (isLookingUp.value) {
        return 'Looking up the link…';
    }
    if (isMissingWords.value) {
        return 'The link works, but we couldn’t look up its title just now. Paste it again, or write your own heading below.';
    }
    if (isPassageLink.value) {
        return 'Found the passage. You can change it below.';
    }
    const { page, name, branding } = linked.value ?? {};
    const inBranding = branding?.name ? `, in ${branding.name}` : '';
    if (page?.kind === 'friend') {
        return `Found an invitation to add ${name} as a friend${inBranding}. Anyone who sees your page can use it to send them a friend request.`;
    }
    if (page) {
        const kind = page.kind === 'playlist' ? 'playlist' : 'reading plan';
        return `Found the ${kind} “${name ?? 'Untitled'}”${inBranding}.`;
    }
    return branding
        ? `Found the Custom Branding “${branding.name}”. You can also choose a passage to open in it.`
        : '';
});

const isCard = computed(() =>
    kind.value === 'html'
        ? htmlLayout.value === 'card' || htmlLayout.value === 'corner-card'
        : scriptLayout.value === 'widget'
);
// The card's colours are inline styles, which can't follow the visitor's
// setting, and neither can a Custom Branding's. The choice is kept for the
// other layouts.
const hasOneColour = computed(
    () =>
        isCard.value ||
        Boolean(shown.value?.colours) ||
        // Drawn with styles, to have the branding's logo and name on it.
        Boolean(shown.value?.logo) ||
        (htmlLayout.value === 'badge' && Boolean(shown.value?.branding?.name))
);
const usedColour = computed<Colour>(() =>
    hasOneColour.value && colour.value === 'both' ? 'black' : colour.value
);

/** What the link has to show, or empty when the layout shows none of it. */
const looksName = computed(() => {
    const { image, logo, colours, branding, name } = linked.value ?? {};
    if (kind.value === 'html' && htmlLayout.value === 'text') {
        return '';
    }
    const picture =
        image && isCard.value && !extension.value
            ? { cover: 'cover', round: 'photo' }[image.style]
            : '';
    const parts = [picture, logo && 'logo', colours && 'colors'].filter(
        Boolean
    );
    const last = parts.pop();
    if (!last) {
        return '';
    }
    const looks = `Use the ${parts.length ? `${parts.join(', ')} and ` : ''}${last}`;
    const owner =
        parts.length || !picture
            ? branding?.name
            : picture === 'photo'
              ? name
              : null;
    return owner ? `${looks} of ${owner}` : looks;
});

const canAnimate = computed(
    () => kind.value === 'script' || htmlLayout.value !== 'text'
);

const passage = computed(() =>
    book.value
        ? { book: book.value, chapter: chapter.value, verses: verses.value }
        : null
);
const translationProblem = computed(() =>
    book.value && /[^\w-]/.test(translation.value.trim())
        ? 'A translation’s ID has only letters, numbers and underscores, like BSB or spa_onbv.'
        : ''
);
const extension = computed(() =>
    offersExtension.value
        ? {
              set: extensionSet.value,
              id: extensionId.value,
              state: extensionState.value,
          }
        : null
);

const language = computed(() =>
    LANGUAGES.find(({ id }) => id === (lang.value || 'en'))
);
const words = computed(() => language.value?.words ?? ENGLISH);
const chosenLanguage = computed(() =>
    kind.value === 'html'
        ? language.value
        : LANGUAGES.find(({ id }) => id === scriptLang.value)
);
const chosenWords = computed(() => chosenLanguage.value?.words ?? ENGLISH);
const isUntranslated = computed(
    () =>
        chosenLanguage.value !== undefined &&
        chosenLanguage.value.id !== 'en' &&
        !chosenLanguage.value.words
);

/** The books' names in each language's own Bible, once they're loaded. */
const bookNames = ref<Record<string, Partial<Record<string, string>>>>({});
watch(lang, async (id) => {
    const bible = DEFAULT_BIBLES[id];
    if (!bible || bookNames.value[id]) {
        return;
    }
    try {
        const response = await fetch(
            `https://bible.helloao.org/api/${bible}/books.json`
        );
        const { books } = (await response.json()) as {
            books: { id: string; name: string; commonName?: string }[];
        };
        bookNames.value[id] = Object.fromEntries(
            books.map((b) => [
                b.id,
                // Some Arabic names use letters meant only for old fonts.
                (b.commonName || b.name).normalize('NFKC').trim(),
            ])
        );
    } catch {
        // The link then leaves the passage's name out.
    }
});
// English words go with English names, and no language is mixed with another.
const bookName = computed(() =>
    words.value === ENGLISH
        ? undefined
        : (bookNames.value[lang.value]?.[book.value] ?? null)
);

const usualCardWords = computed(() =>
    defaultCardWords({
        passage: passage.value,
        linked: shown.value,
        extension: extension.value,
        words: chosenWords.value,
        isScript: kind.value === 'script',
        bookName:
            kind.value === 'html'
                ? bookName.value
                : chosenWords.value === ENGLISH
                  ? undefined
                  : null,
    })
);

const versesProblem = computed(() =>
    book.value && verses.value.trim() && !areVerses(verses.value)
        ? 'Verses should look like 16, 1-4 or 1-4,9.'
        : ''
);
const extensionProblem = computed(() =>
    extension.value && !isExtensionComplete(extension.value)
        ? 'Fill in the set’s URL, starting with https://, and the extension’s ID.'
        : ''
);

const code = computed(() => {
    if (
        isLookingUp.value ||
        linkProblem.value ||
        versesProblem.value ||
        translationProblem.value ||
        extensionProblem.value
    ) {
        return '';
    }
    const target = {
        passage: passage.value,
        translation: translation.value,
        linked: shown.value,
        extension: extension.value,
        animated: canAnimate.value && animated.value,
        heading: heading.value,
        message: message.value,
    };
    return kind.value === 'html'
        ? buildHtml({
              ...target,
              layout: htmlLayout.value,
              colour: usedColour.value,
              lang: lang.value,
              linkText: linkText.value,
              words: words.value,
              bookName: bookName.value,
          })
        : buildScript({
              ...target,
              layout: scriptLayout.value,
              theme: theme.value,
              lang: scriptLang.value,
              words: chosenWords.value,
          });
});

// seedbible.org has no widget.js until the release after Seed Bible 1.22.0, so
// until then the preview falls back to this build of it. Remove it once
// https://seedbible.org/widget.js is there.
const UNRELEASED_WIDGET =
    'https://alpha.seedbible.org/b/claude_vibrant-hopper-o5f9pb/664f5ababfaa0111383a3eb8e3b94d933a1bed12/widget.js';

// Runs in the preview's frame, before the widget. Says why when the widget
// can't be shown, which it otherwise only does in the browser's console.
const PREVIEW_HELPER = `
const say = (text) => {
    const note = document.createElement('p');
    note.textContent = text;
    document.body.append(note);
};
const warn = console.warn;
console.warn = (...args) => {
    warn(...args);
    if (String(args[0]).startsWith('Seed Bible widget:')) say(args[0]);
};
addEventListener('error', ({ target }) => {
    if (target.localName !== 'script') return;
    if (target.src.startsWith('${UNRELEASED_WIDGET}')) {
        say("The preview couldn't load the widget. Check your connection, or whether something in your browser blocks scripts from seedbible.org.");
        return;
    }
    const retry = document.createElement('script');
    for (const { name, value } of target.attributes) retry.setAttribute(name, value);
    retry.src = '${UNRELEASED_WIDGET}' + new URL(target.src).search;
    target.replaceWith(retry);
}, true);
`;

// The code runs in a sandboxed frame, so this site's styles don't change how
// it looks and the script can't reach this page. Set in the browser only: it
// uses this copy of the site's badges, so a preview deployment shows its own.
const preview = ref('');
/** How often the preview was asked to play the animation again. */
const plays = ref(0);
onMounted(() => {
    let previews = 0;
    const badges = new URL(withBase('/badges/'), location.href).href;
    watch(
        [code, usedColour, theme, kind, plays],
        () => {
            const choice =
                kind.value === 'html' ? usedColour.value : theme.value;
            const dark = 'background:#151515;color:#f4f4f4';
            const page =
                choice === 'white' || choice === 'dark'
                    ? `body{${dark}}`
                    : choice === 'black' || choice === 'light'
                      ? 'body{background:#fff;color:#161616}'
                      : `body{background:#fff;color:#161616}@media(prefers-color-scheme:dark){body{${dark}}}`;
            // Each play needs content the frame hasn't had, or it won't reload,
            // and a new address for the image, which otherwise stays at its end.
            previews++;
            const html = code.value
                .replaceAll(BADGES_URL, badges)
                .replaceAll('-animated.svg', `-animated.svg?${previews}`);
            preview.value = `<!doctype html><!-- ${previews} --><meta name="viewport" content="width=device-width"><base target="_blank"><style>body{direction:${kind.value === 'html' && words.value.rightToLeft ? 'rtl' : 'ltr'};margin:24px;font:16px/1.5 system-ui,sans-serif}a{color:inherit}${page}</style><body>${kind.value === 'script' ? `<script>${PREVIEW_HELPER}<\/script>` : ''}${html}`;
        },
        { immediate: true }
    );
});

const status = ref<'idle' | 'copied' | 'failed'>('idle');
let reset: ReturnType<typeof setTimeout> | undefined;
async function copy() {
    clearTimeout(reset);
    try {
        await navigator.clipboard.writeText(code.value);
        status.value = 'copied';
    } catch {
        status.value = 'failed';
    }
    reset = setTimeout(() => (status.value = 'idle'), 2500);
}
// What was copied is no longer what's shown.
watch(code, () => (status.value = 'idle'));
onBeforeUnmount(() => clearTimeout(reset));
</script>

<template>
    <section class="widget-builder" aria-label="Widget builder">
        <label class="link">
            Paste a link from Seed Bible (optional)
            <input
                v-model="pastedLink"
                type="url"
                placeholder="https://seedbible.org/…"
                autocomplete="off"
                aria-describedby="widget-builder-link-hint"
                :aria-invalid="linkProblem !== ''"
            />
        </label>
        <p
            id="widget-builder-link-hint"
            class="hint"
            :class="{ problem: linkProblem !== '' }"
            role="status"
        >
            {{
                linkProblem ||
                linkSummary ||
                'A passage, playlist, reading plan, Custom Branding or friend link. We’ll fill in the rest.'
            }}
        </p>

        <fieldset aria-labelledby="widget-builder-kind">
            <legend class="with-info">
                <span id="widget-builder-kind">Kind of code</span>
                <button
                    type="button"
                    class="info"
                    aria-label="Compare plain HTML and the script"
                    :aria-expanded="isKindInfoOpen"
                    aria-controls="widget-builder-kind-info"
                    @click="isKindInfoOpen = !isKindInfoOpen"
                >
                    <span aria-hidden="true">i</span>
                </button>
            </legend>
            <div
                v-show="isKindInfoOpen"
                id="widget-builder-kind-info"
                class="info-text"
            >
                <strong>Plain HTML</strong>
                <ul>
                    <li>Loads faster.</li>
                    <li>
                        Doesn’t update by itself. If your branding’s name,
                        colors or logo change, you’ll need to copy the code
                        again.
                    </li>
                </ul>
                <strong>Script</strong>
                <ul>
                    <li>
                        Updates by itself when your branding’s name, colors or
                        logo change.
                    </li>
                    <li>
                        Takes a little longer to appear, and some website
                        editors don’t allow scripts.
                    </li>
                </ul>
                <a href="#plain-html-or-script">See the full comparison</a>
            </div>
            <label class="choice">
                <input v-model="kind" type="radio" name="kind" value="html" />
                <span>Plain HTML</span>
            </label>
            <label class="choice">
                <input v-model="kind" type="radio" name="kind" value="script" />
                <span>Script</span>
            </label>
        </fieldset>
        <p class="hint">
            {{
                kind === 'html'
                    ? 'An ordinary link. It runs no script, and search engines can follow it.'
                    : 'Follows the page’s language and the visitor’s dark mode, and remembers when they close the card. Search engines may not see its link.'
            }}
        </p>

        <fieldset v-if="kind === 'html'">
            <legend>Layout</legend>
            <label v-for="[id, name] in HTML_LAYOUTS" :key="id" class="choice">
                <input
                    v-model="htmlLayout"
                    type="radio"
                    name="html-layout"
                    :value="id"
                />
                <span>{{ name }}</span>
            </label>
        </fieldset>
        <fieldset v-else>
            <legend>Layout</legend>
            <label
                v-for="[id, name] in SCRIPT_LAYOUTS"
                :key="id"
                class="choice"
            >
                <input
                    v-model="scriptLayout"
                    type="radio"
                    name="script-layout"
                    :value="id"
                />
                <span>{{ name }}</span>
            </label>
        </fieldset>

        <p v-if="kind === 'html' && htmlLayout === 'corner-card'" class="hint">
            Visitors can close it, but it comes back on the next page, because
            only the script can remember. It suits one page better than a whole
            site.
        </p>

        <div class="fields">
            <label v-if="!linked?.page">
                Book
                <select v-model="book" @change="chapter = 1">
                    <option value="">No passage</option>
                    <option v-for="b in BOOKS" :key="b.id" :value="b.id">
                        {{ b.name }}
                    </option>
                </select>
            </label>
            <label v-if="book">
                Chapter
                <select v-model.number="chapter">
                    <option v-for="n in chapters" :key="n" :value="n">
                        {{ n }}
                    </option>
                </select>
            </label>
            <label v-if="book">
                Verses (optional)
                <input
                    v-model="verses"
                    placeholder="1-4"
                    autocomplete="off"
                    :aria-invalid="versesProblem !== ''"
                />
            </label>
            <label v-if="book">
                Translation (optional)
                <input
                    v-model="translation"
                    placeholder="Each visitor’s own"
                    autocomplete="off"
                    :aria-invalid="translationProblem !== ''"
                />
            </label>
            <label>
                Your page’s language
                <select v-if="kind === 'script'" v-model="scriptLang">
                    <option value="">Match the page</option>
                    <option v-for="l in LANGUAGES" :key="l.id" :value="l.id">
                        {{ l.name }}
                    </option>
                </select>
                <select v-else v-model="lang">
                    <option v-for="l in LANGUAGES" :key="l.id" :value="l.id">
                        {{ l.name }}
                    </option>
                    <option value="">Use each visitor’s own</option>
                </select>
            </label>
            <label v-if="kind === 'html' && htmlLayout !== 'text'">
                Your background
                <select
                    :value="usedColour"
                    @change="
                        colour = ($event.target as HTMLSelectElement)
                            .value as Colour
                    "
                >
                    <option value="black">Light</option>
                    <option value="white">Dark</option>
                    <option v-if="!hasOneColour" value="both">
                        Visitor’s setting
                    </option>
                </select>
            </label>
            <label v-if="kind === 'script'">
                Theme
                <select v-model="theme">
                    <option value="">Visitor’s setting</option>
                    <option value="light">Light</option>
                    <option value="dark">Dark</option>
                </select>
            </label>
            <template v-if="isCard">
                <label>
                    Heading (optional)
                    <input
                        v-model="heading"
                        :maxlength="MAX_HEADING_LENGTH"
                        :placeholder="usualCardWords.heading"
                        autocomplete="off"
                    />
                </label>
                <label>
                    Message (optional)
                    <input
                        v-model="message"
                        :maxlength="MAX_MESSAGE_LENGTH"
                        :placeholder="usualCardWords.message"
                        autocomplete="off"
                    />
                </label>
            </template>
            <label v-if="kind === 'html' && htmlLayout === 'text'">
                Link text (optional)
                <input
                    v-model="linkText"
                    :placeholder="
                        defaultLinkText({
                            passage,
                            linked,
                            extension,
                            words,
                            bookName,
                        })
                    "
                    autocomplete="off"
                />
            </label>
        </div>

        <p v-if="isUntranslated" class="hint">
            Seed Bible opens in {{ chosenLanguage?.name }}, but our words here
            aren’t translated into it yet, so they’re in English.
        </p>

        <label v-if="looksName" class="check">
            <input v-model="usesLooks" type="checkbox" />
            {{ looksName }}
        </label>
        <label v-if="canAnimate" class="check">
            <input v-model="animated" type="checkbox" />
            Animate it: grow from the Seed Bible icon
        </label>
        <label class="check">
            <input v-model="offersExtension" type="checkbox" />
            Offer my Seed Bible extension
        </label>
        <div v-if="offersExtension" class="fields">
            <label>
                Extension set URL
                <input
                    v-model="extensionSet"
                    type="url"
                    placeholder="https://example.org/extensions.json"
                    autocomplete="off"
                />
            </label>
            <label>
                Extension ID
                <input
                    v-model="extensionId"
                    placeholder="example-commentary"
                    autocomplete="off"
                />
            </label>
            <label>
                State to pass it (optional)
                <input v-model="extensionState" autocomplete="off" />
            </label>
        </div>
        <p class="problem" role="status">
            {{ versesProblem || translationProblem || extensionProblem }}
        </p>

        <iframe
            :srcdoc="preview"
            title="Preview"
            sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
        ></iframe>
        <button
            v-if="canAnimate && animated && code"
            type="button"
            class="replay"
            @click="plays++"
        >
            Play the animation again
        </button>
        <pre v-if="code" class="code" tabindex="0"><code>{{ code }}</code></pre>
        <button type="button" class="copy" :disabled="!code" @click="copy">
            {{
                status === 'copied'
                    ? 'Copied'
                    : status === 'failed'
                      ? 'Copy failed'
                      : 'Copy code'
            }}
        </button>
        <span class="status" role="status">{{
            status === 'copied'
                ? 'Code copied to the clipboard.'
                : status === 'failed'
                  ? 'Could not copy. Select the code above and copy it instead.'
                  : ''
        }}</span>
    </section>
</template>

<style lang="scss">
.widget-builder {
    margin: 1.5rem 0 2rem;
    padding: 1.25rem;
    border: 1px solid var(--vp-c-border);
    border-radius: 12px;

    fieldset {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        min-width: 0;
        margin: 0 0 0.75rem;
        padding: 0;
        border: 0;
    }
    legend {
        margin-bottom: 6px;
        padding: 0;
        font-weight: 600;
    }
    .with-info {
        display: flex;
        align-items: center;
    }
    // Bigger than it looks, so it's easy to tap.
    .info {
        display: grid;
        place-items: center;
        width: 44px;
        height: 44px;
        margin: -10px 0;
        padding: 0;
        border: none;
        background: none;
        color: var(--vp-c-text-mute);
        cursor: pointer;
    }
    .info span {
        width: 20px;
        height: 20px;
        border: 1.5px solid currentColor;
        border-radius: 50%;
        font:
            700 13px/17px Georgia,
            serif;
        text-align: center;
    }
    .info:hover,
    .info[aria-expanded='true'] {
        color: var(--vp-c-accent);
    }
    .info-text {
        flex-basis: 100%;
        padding: 14px 16px;
        border: 1px solid var(--vp-c-border);
        border-radius: 8px;
        font-size: 15px;
    }
    .info-text ul {
        margin: 4px 0 12px;
        padding-inline-start: 1.25rem;
    }
    .choice {
        position: relative;
        cursor: pointer;
    }
    .choice input {
        position: absolute;
        inset: 0;
        margin: 0;
        opacity: 0;
        cursor: inherit;
    }
    .choice span {
        display: flex;
        align-items: center;
        min-height: 44px;
        padding: 0 14px;
        border: 1px solid var(--vp-c-border);
        border-radius: 8px;
        font-size: 15px;
        font-weight: 600;
    }
    .choice input:checked + span {
        border-color: var(--vp-c-accent-bg);
        background: var(--vp-c-accent-bg);
        color: var(--vp-c-accent-text);
    }
    .hint {
        margin: 0 0 1rem;
        color: var(--vp-c-text-mute);
        font-size: 15px;
    }

    .fields {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
        gap: 12px;
        margin-bottom: 0.75rem;
    }
    .link {
        display: block;
        margin-bottom: 6px;
    }
    .link,
    .fields label {
        font-size: 15px;
        font-weight: 600;
    }
    .link input,
    .fields input,
    .fields select {
        box-sizing: border-box;
        display: block;
        width: 100%;
        height: 44px;
        margin-top: 4px;
        padding: 0 10px;
        border: 1px solid var(--vp-c-text-subtle);
        border-radius: 8px;
        background: var(--vp-c-bg);
        color: var(--vp-c-text);
        // 16px or iPhones zoom in when it's tapped
        font: 400 16px var(--font-family);
    }
    .check {
        display: flex;
        align-items: center;
        gap: 10px;
        min-height: 44px;
        font-weight: 600;
        cursor: pointer;
    }
    .check input {
        width: 18px;
        height: 18px;
        margin: 0;
        accent-color: var(--vp-c-accent);
    }
    .problem {
        margin: 0 0 0.75rem;
        font-weight: 600;
    }
    .problem:empty {
        display: none;
    }

    iframe {
        display: block;
        width: 100%;
        height: 300px;
        border: 1px solid var(--vp-c-border);
        border-radius: 12px;
    }
    .code {
        margin: 12px 0 0;
        padding: 16px 18px;
        border: 1px solid var(--vp-c-border);
        border-radius: 12px;
        background: #0d0d0d;
        color: #f4f4f4;
        font-size: 14px;
        line-height: 1.6;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
    }
    .code code {
        padding: 0;
        background: none;
        color: inherit;
        font-family: var(--code-font-family);
        font-size: inherit;
    }
    .copy {
        min-width: 10.5rem;
        min-height: 44px;
        margin-top: 12px;
        border: none;
        border-radius: 8px;
        background: var(--vp-c-accent-bg);
        color: var(--vp-c-accent-text);
        font: inherit;
        font-weight: 600;
        cursor: pointer;
    }
    .copy:hover {
        background: var(--vp-c-accent-hover);
    }
    .copy:disabled {
        opacity: 0.5;
        cursor: default;
    }
    .replay {
        display: block;
        min-height: 44px;
        padding: 0;
        border: none;
        background: none;
        color: var(--vp-c-accent);
        font: inherit;
        text-decoration: underline;
        cursor: pointer;
    }
    .status {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
    }

    .choice input:focus-visible + span,
    .info:focus-visible,
    .link input:focus-visible,
    .fields input:focus-visible,
    .fields select:focus-visible,
    .check input:focus-visible,
    .code:focus-visible,
    .replay:focus-visible,
    .copy:focus-visible {
        outline: 2px solid var(--vp-c-accent);
        outline-offset: 2px;
    }
}
</style>
