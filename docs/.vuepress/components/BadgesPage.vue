<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { RouteLink, withBase } from 'vuepress/client';
import SiteFooter from './SiteFooter.vue';
import { useLabels, useLocalePage } from '../composables/useLocale';
import type { Labels } from '../labels';

// The badge picker: one badge at a time, with the code to add it. The files
// are in public/badges, named free-use-ecosystem-<style>-<colour>.svg:
// black for light backgrounds and white for dark ones. Full and Seal also come
// as <style>-transparent, with no background of their own.

type Style = keyof Labels['badges']['styles'];
type Background = keyof Labels['badges']['backgrounds'];
type Fill = keyof Labels['badges']['fills'];
type Size = [width: number, height: number];

// Other sites embed these, so the addresses are absolute.
const SITE = 'https://bible.helloao.org';
const ALT = 'Part of the Free Use Ecosystem';

const SIZES: Record<Style, Partial<Record<Fill, Size>>> = {
    full: { solid: [289, 64], transparent: [254, 48] },
    footer: { transparent: [181, 24] },
    readme: { solid: [146, 20] },
    seal: { solid: [160, 160], transparent: [160, 160] },
};
const STYLES = Object.keys(SIZES) as Style[];
const FILLS: Fill[] = ['solid', 'transparent'];
const BACKGROUNDS: Background[] = ['light', 'dark', 'both'];

const labels = useLabels();
const localePage = useLocalePage();
const b = computed(() => labels.value.badges);

// The title carries a "\n" where it breaks on narrow screens.
const titleLines = computed(() => b.value.title.split('\n'));

const style = ref<Style>('full');
const background = ref<Background>('light');

const chosenFill = ref<Fill>('solid');

// Footer and README come one way only, so use that without forgetting the
// choice.
const sizes = computed(() => SIZES[style.value]);
const fill = computed<Fill>(() =>
    sizes.value[chosenFill.value]
        ? chosenFill.value
        : FILLS.find((id) => sizes.value[id])!
);
const size = computed(() => sizes.value[fill.value]!);
// Only the styles with both fills name the transparent one.
const name = computed(() =>
    sizes.value.solid && fill.value === 'transparent'
        ? `${style.value}-transparent`
        : style.value
);

const file = (ink: 'black' | 'white') =>
    `/badges/free-use-ecosystem-${name.value}-${ink}.svg`;
const panels = computed(() =>
    background.value === 'both'
        ? (['light', 'dark'] as const)
        : [background.value]
);
const inkFor = (panel: 'light' | 'dark') =>
    panel === 'light' ? 'black' : 'white';

const html = computed(() => {
    const [width, height] = size.value;
    const image = (ink: 'black' | 'white') =>
        `<img src="${SITE}/docs${file(ink)}" alt="${ALT}" width="${width}" height="${height}">`;
    if (background.value !== 'both') {
        return `<a href="${SITE}">\n  ${image(inkFor(background.value))}\n</a>`;
    }
    return [
        `<a href="${SITE}">`,
        '  <picture>',
        `    <source media="(prefers-color-scheme: dark)" srcset="${SITE}/docs${file('white')}">`,
        `    ${image('black')}`,
        '  </picture>',
        '</a>',
    ].join('\n');
});
// Markdown has no way to follow the visitor's theme, but GitHub and npm accept
// HTML inside it.
const markdown = computed(() =>
    background.value === 'both'
        ? html.value
        : `[![${ALT}](${SITE}/docs${file(inkFor(background.value))})](${SITE})`
);

const status = ref<{ kind: 'html' | 'markdown'; ok: boolean }>();
let reset: ReturnType<typeof setTimeout> | undefined;
async function copy(kind: 'html' | 'markdown') {
    clearTimeout(reset);
    let ok = true;
    try {
        await navigator.clipboard.writeText(
            kind === 'html' ? html.value : markdown.value
        );
    } catch {
        ok = false;
    }
    status.value = { kind, ok };
    reset = setTimeout(() => (status.value = undefined), 2500);
}
onBeforeUnmount(() => clearTimeout(reset));
const statusText = computed(() =>
    status.value ? (status.value.ok ? b.value.copied : b.value.copyFailed) : ''
);
const copyLabel = (kind: 'html' | 'markdown') =>
    status.value?.kind === kind
        ? statusText.value
        : kind === 'html'
          ? b.value.copyHtml
          : b.value.copyMarkdown;
</script>

<template>
    <div class="fuba-page fuba-badges">
        <main>
            <section class="hero">
                <div class="shell">
                    <h1>
                        <span v-for="(line, i) in titleLines" :key="i">{{
                            line
                        }}</span>
                    </h1>
                    <p class="sub">{{ b.sub }}</p>
                </div>
            </section>

            <section class="picker" :aria-label="b.pickerLabel">
                <div class="shell">
                    <div class="preview">
                        <div
                            v-for="panel in panels"
                            :key="panel"
                            class="panel"
                            :class="panel"
                        >
                            <img
                                :src="withBase(file(inkFor(panel)))"
                                :alt="ALT"
                                :width="size[0]"
                                :height="size[1]"
                            />
                        </div>
                    </div>
                    <p class="use" aria-live="polite">{{ b.uses[style] }}</p>

                    <div class="controls">
                        <fieldset>
                            <legend>{{ b.style }}</legend>
                            <label v-for="id in STYLES" :key="id">
                                <input
                                    v-model="style"
                                    type="radio"
                                    name="badge-style"
                                    :value="id"
                                /><span>{{ b.styles[id] }}</span>
                            </label>
                        </fieldset>
                        <fieldset>
                            <legend>{{ b.fill }}</legend>
                            <label v-for="id in FILLS" :key="id">
                                <input
                                    type="radio"
                                    name="badge-fill"
                                    :value="id"
                                    :checked="fill === id"
                                    :disabled="!sizes[id]"
                                    @change="chosenFill = id"
                                /><span>{{ b.fills[id] }}</span>
                            </label>
                        </fieldset>
                        <fieldset>
                            <legend>{{ b.background }}</legend>
                            <label v-for="id in BACKGROUNDS" :key="id">
                                <input
                                    v-model="background"
                                    type="radio"
                                    name="badge-background"
                                    :value="id"
                                /><span>{{ b.backgrounds[id] }}</span>
                            </label>
                        </fieldset>
                    </div>

                    <div class="cta">
                        <button
                            type="button"
                            class="btn primary"
                            @click="copy('html')"
                        >
                            {{ copyLabel('html') }}
                        </button>
                        <button
                            type="button"
                            class="btn secondary"
                            @click="copy('markdown')"
                        >
                            {{ copyLabel('markdown') }}
                        </button>
                        <a
                            v-for="panel in panels"
                            :key="panel"
                            class="btn secondary"
                            :href="withBase(file(inkFor(panel)))"
                            download
                            >{{ b.downloadSvg
                            }}<template v-if="panels.length > 1">
                                ({{ b.backgrounds[panel] }})</template
                            ></a
                        >
                    </div>
                    <span class="vh" role="status">{{ statusText }}</span>
                    <pre class="code" tabindex="0"><code>{{ html }}</code></pre>
                </div>
            </section>

            <section class="section alt who">
                <div class="shell">
                    <h2>{{ b.whoTitle }}</h2>
                    <p>{{ b.whoBody }}</p>
                    <p>{{ b.whoNote }}</p>
                    <p class="more">
                        <RouteLink :to="localePage('/open-ecosystem/')"
                            >{{ b.ecosystemLink }}
                            <span aria-hidden="true">&rarr;</span></RouteLink
                        >
                    </p>
                </div>
            </section>
        </main>

        <SiteFooter />
    </div>
</template>

<style lang="scss">
// The shared pieces (tokens, buttons, hero, sections) are in
// styles/pages.scss.
.fuba-page.fuba-badges {
    .hero {
        padding-bottom: clamp(28px, 3.4vw, 44px);
    }
    .hero h1 span + span::before {
        content: ' ';
    }
    .hero .sub {
        max-width: 780px;
    }
    .picker {
        padding-bottom: clamp(56px, 7vw, 88px);
    }
    .picker .shell,
    .who .shell {
        max-width: 860px;
    }

    /* ---------- the badge, on the background it is for ---------- */
    .preview {
        display: flex;
        border: 1px solid var(--line);
        border-radius: 12px;
        overflow: hidden;
    }
    .panel {
        flex: 1;
        min-width: 0;
        height: 224px;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
    }
    // fixed colours: the panel stands for the builder's own page, not this one
    .panel.light {
        background: #fff;
    }
    .panel.dark {
        background: #0d0d0d;
    }
    .panel img {
        display: block;
        max-width: 100%;
        height: auto;
    }
    .use {
        margin: 14px 0 0;
        text-align: center;
        color: var(--muted);
        font-size: 15px;
    }

    /* ---------- the choices ---------- */
    .controls {
        margin-top: 24px;
        border-top: 1px solid var(--line);
    }
    fieldset {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        min-width: 0;
        margin: 0;
        padding: 12px 0;
        border: 0;
        border-bottom: 1px solid var(--line);
    }
    legend {
        float: left;
        width: 150px;
        padding: 0;
        font-size: 14px;
        font-weight: 600;
    }
    fieldset label {
        position: relative;
        cursor: pointer;
    }
    fieldset input {
        position: absolute;
        inset: 0;
        margin: 0;
        opacity: 0;
        cursor: inherit;
    }
    fieldset span {
        display: flex;
        align-items: center;
        min-height: 40px;
        padding: 0 14px;
        border: 1px solid var(--line);
        border-radius: 8px;
        font-size: 14px;
        font-weight: 600;
        color: var(--text-2);
    }
    @media (hover: hover) {
        fieldset label:hover input:enabled:not(:checked) + span {
            border-color: var(--line-strong);
        }
    }
    fieldset input:checked + span {
        background: var(--btn-bg);
        border-color: var(--btn-bg);
        color: var(--btn-fg);
    }
    fieldset input:focus-visible + span {
        outline: 2px solid var(--line-strong);
        outline-offset: 3px;
    }
    fieldset input:disabled {
        cursor: not-allowed;
    }
    fieldset input:disabled + span {
        opacity: 0.4;
    }

    /* ---------- the code ---------- */
    button.btn {
        font-family: inherit;
        cursor: pointer;
    }
    .btn.primary,
    .btn.primary + .btn {
        min-width: 158px;
    }
    .code {
        margin: 20px 0 0;
        padding: 18px 20px;
        border: 1px solid var(--line);
        border-radius: 12px;
        background: #0d0d0d;
        color: #f4f4f4;
        font-size: 13px;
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

    /* ---------- who it is for ---------- */
    .who h2 {
        font-size: clamp(30px, 4vw, 44px);
        letter-spacing: -0.04em;
    }
    .who p {
        margin: 16px 0 0;
        font-size: 18px;
        line-height: 1.6;
        color: var(--text-2);
    }
    .who .more a {
        font-weight: 600;
        color: var(--text);
        text-decoration: underline;
        text-underline-offset: 4px;
    }
    @media (max-width: 620px) {
        .hero h1 {
            font-size: min(9.2vw, 40px);
        }
        .hero h1 span {
            display: block;
        }
        .hero h1 span + span::before {
            content: none;
        }
        .preview {
            flex-direction: column;
        }
        .panel {
            flex: none;
            height: 192px;
        }
        legend {
            width: 100%;
        }
        .cta .btn {
            flex: 1 1 100%;
        }
        .who p {
            font-size: 16.5px;
        }
    }
}
</style>
