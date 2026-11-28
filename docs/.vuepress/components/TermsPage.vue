<script setup lang="ts">
import { computed } from 'vue';
import { withBase } from 'vuepress/client';
import SiteFooter from './SiteFooter.vue';
import VerseQuote from './VerseQuote.vue';
import { labelHtml } from '../composables/formatLabel';
import { useLabels, useLocalePath } from '../composables/useLocale';
import { useVerses } from '../composables/useVerses';

const labels = useLabels();
const localePath = useLocalePath();
const verses = useVerses();
const t = computed(() => labels.value.terms);

const downloadsHref = computed(() =>
    withBase(localePath('/guide/downloads.html'))
);
const referenceHref = computed(() => withBase(localePath('/reference/')));

const serviceBody2 = computed(() =>
    labelHtml(t.value.serviceBody2, {
        downloads: `<a href="${downloadsHref.value}">${labelHtml(t.value.downloadsLink)}</a>`,
    })
);
const noticesBody = computed(() =>
    labelHtml(t.value.noticesBody, {
        reference: `<a href="${referenceHref.value}">${labelHtml(t.value.referenceLink)}</a>`,
    })
);
const separateBody = computed(() =>
    labelHtml(t.value.separateBody, {
        seedBible: '<a href="https://seedbible.org">seedbible.org</a>',
    })
);
const metaBody = computed(() =>
    labelHtml(t.value.metaBody, {
        email: '<a href="mailto:hello@helloao.org">hello@helloao.org</a>',
    })
);
</script>

<template>
    <div class="fuba-page fuba-legal">
        <main>
            <section class="hero legal-hero">
                <div class="shell">
                    <h1>{{ t.title }}</h1>
                    <p class="sub">{{ t.sub }}</p>
                </div>
            </section>

            <section class="section legal">
                <div class="shell">
                    <h2>{{ t.buildTitle }}</h2>
                    <p>{{ t.buildBody1 }}</p>
                    <p>{{ t.buildBody2 }}</p>
                    <p>{{ t.buildBody3 }}</p>

                    <h2>{{ t.noRugPullsTitle }}</h2>
                    <p>{{ t.noRugPullsBody1 }}</p>
                    <p>{{ t.noRugPullsBody2 }}</p>
                    <p>{{ t.noRugPullsBody3 }}</p>

                    <h2>{{ t.noAttackTitle }}</h2>
                    <p>{{ t.noAttackBody1 }}</p>
                    <p>{{ t.noAttackBody2 }}</p>
                    <p>{{ t.noAttackBody3 }}</p>

                    <h2>{{ t.serviceTitle }}</h2>
                    <p>{{ t.serviceBody1 }}</p>
                    <p v-html="serviceBody2"></p>

                    <h2>{{ t.warrantyTitle }}</h2>
                    <p>{{ t.warrantyBody }}</p>

                    <h2>{{ t.noticesTitle }}</h2>
                    <p v-html="noticesBody"></p>

                    <h2>{{ t.separateTitle }}</h2>
                    <p v-html="separateBody"></p>

                    <h2>{{ t.closingTitle }}</h2>
                    <p>{{ t.closingBody }}</p>

                    <VerseQuote :verse="verses.freelyGive" />

                    <p class="legal-meta">
                        <span class="legal-meta-lead" v-html="metaBody"></span>
                        <span class="legal-meta-date">{{ t.metaDate }}</span>
                    </p>
                </div>
            </section>
        </main>

        <SiteFooter />
    </div>
</template>
